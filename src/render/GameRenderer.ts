import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { CameraView } from '../game/cameraMath';
import { deckHeight } from '../game/map';
import type { Profile, RunState, SimEvent, Vec2 } from '../game/types';
import { WEAPONS, type WeaponId } from '../game/weapons';
import { HarborVfx } from '../vfx/HarborVfx';
import { createImpactPostPass, resetImpactPostUniforms, setImpactTargetWorldPos } from '../vfx/ImpactPostPass';
import { DockHideout } from './DockHideout';
import { createHarborEnvironment } from './HarborMaterials';
import { HarborWorld } from './HarborWorld';
import { ModelLibrary } from './ModelLibrary';
import { RaidActors, type ActorSnapshot } from './RaidActors';
import { RaidCamera } from './RaidCamera';

const BLOOM_THRESHOLD = 1.08;
const BLOOM_RADIUS = 0.28;
const BLOOM_STRENGTH = 0.30;
const SHOCK_DURATION = 0.12;

type CameraMode = 'title' | 'workshop' | 'raid';

export class GameRenderer {
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.08, 190);
  readonly models = new ModelLibrary();

  private readonly raidCamera = new RaidCamera(this.camera);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly impactPass = createImpactPostPass();
  private readonly pointer = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();
  private readonly cameraCenter = new THREE.Vector3();
  private readonly cameraGoal = new THREE.Vector3();
  private readonly eyeGoal = new THREE.Vector3();
  private readonly effectPoint = new THREE.Vector3();
  private readonly aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
  private readonly groundTarget = new THREE.Vector3();
  private readonly muzzle = { weapon: 'blaster' as WeaponId, position: new THREE.Vector3(), direction: new THREE.Vector3() };

  private world: HarborWorld | undefined;
  private dock: DockHideout | undefined;
  private actors: RaidActors | undefined;
  private vfx: HarborVfx | undefined;
  private cameraMode: CameraMode | undefined;
  private width = 0;
  private height = 0;
  private pixelRatio = 0;
  private shockAge = 1;
  private shockStrength = 0;
  private current = { drawCalls: 0, triangles: 0 };
  private peak = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, alpha: false, antialias: true, powerPreference: 'high-performance',
    });
    this.renderer.setClearColor('#a2e4fa');
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = true;
    // In r187 the soft PCF filter is the current PCFShadowMap implementation.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;

    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, samples: this.msaaSamples(4),
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.renderPass = new RenderPass(new THREE.Scene(), this.camera);
    this.composer.addPass(this.renderPass);
    // Select highlights from the linear HDR scene before ACES-curve output.
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD));
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.impactPass);
  }

  private msaaSamples(max: number): number {
    const context = this.renderer.getContext() as WebGL2RenderingContext;
    if (!context.getExtension('EXT_color_buffer_float')) return 0;
    const modes = context.getInternalformatParameter(context.RENDERBUFFER, context.RGBA16F, context.SAMPLES) as Int32Array | null;
    return Math.max(0, ...Array.from(modes ?? []).filter((samples) => samples <= max));
  }

  get ready(): boolean { return this.actors !== undefined; }
  get drawCalls(): number { return this.current.drawCalls; }
  get triangles(): number { return this.current.triangles; }
  get peakDrawCalls(): number { return this.peak; }
  get cameraView(): CameraView { return this.raidCamera.view; }
  get cameraYaw(): number { return this.raidCamera.yaw; }
  get workshopWeapon(): WeaponId { return this.dock?.workshopWeapon ?? 'blaster'; }
  get workshopSwitchProgress(): number { return this.dock?.workshopSwitchProgress ?? 1; }
  get sprintDustCount(): number { return this.vfx?.sprintDustCount ?? 0; }
  get weaponGrip() {
    return (this.cameraMode === 'raid' ? this.actors?.weaponGrip : this.dock?.weaponGrip) ?? null;
  }

  previewWeapon(weapon: WeaponId, elapsed = 0): void {
    this.dock?.previewWeapon(weapon, elapsed);
  }

  setCameraView(view: CameraView, yaw?: number, pitch?: number, snap = false): void {
    this.raidCamera.setView(view, yaw, pitch, snap);
  }

  rotateCamera(deltaYaw: number, deltaPitch = 0): void {
    this.raidCamera.rotate(deltaYaw, deltaPitch);
  }

  getCameraState() {
    if (this.dock && (this.cameraMode === 'title' || this.cameraMode === 'workshop')) {
      return this.raidCamera.state(this.dock.heroRenderPos, this.cameraCenter, this.dock.heroFacing);
    }
    return this.raidCamera.state();
  }

  async load(): Promise<void> {
    const environment = createHarborEnvironment(this.renderer);
    await this.models.load(environment.texture);
    this.world = new HarborWorld(this.models);
    this.dock = new DockHideout(this.models);
    for (const scene of [this.world.scene, this.dock.scene]) {
      scene.environment = environment.texture;
      scene.environmentIntensity = 0.38;
      // Three applies the scene intensity to materials that inherit its environment map.
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const material = object.material;
        if (material instanceof THREE.MeshStandardMaterial && material.envMap === null && material.envMapIntensity !== 1) {
          material.envMap = environment.texture;
        }
      });
    }
    this.actors = new RaidActors(this.models);
    this.world.scene.add(this.actors.group);
    this.vfx = new HarborVfx(this.world.scene);
  }

  resetRaid(): void {
    this.actors?.reset();
    this.dock?.previewWeapon('blaster', WEAPONS.blaster.switchDuration);
    this.vfx?.reset();
    this.cameraMode = undefined;
    this.raidCamera.reset();
    this.shockStrength = 0;
    this.shockAge = 1;
  }

  advance(state: RunState, events: readonly SimEvent[], dt: number, time: number, mobile: boolean): void {
    if (state.phase === 'title' || state.phase === 'workshop') return;
    this.actors?.update(state, events, dt, time, mobile);
    this.vfx?.advance(state, events, dt);
    this.shockAge += dt;
    for (const event of events) {
      if (event.type === 'boss_slam') this.impact(event, 0.79, 0.74);
      if (event.type === 'armor_break') this.impact(event, 0.49, 0.36);
      if (event.type === 'enemy_hit' && event.critical) this.raidCamera.kick(0.47);
    }
  }

  private impact(at: Vec2, strength: number, ripple: number): void {
    this.raidCamera.kick(strength);
    this.shockAge = 0;
    this.shockStrength = ripple;
    this.effectPoint.set(at.x, deckHeight(at.x, at.z) + 0.38, at.z);
  }

  private resize(mobile: boolean): void {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    const pixelRatio = Math.min(window.devicePixelRatio, mobile ? 1.25 : 1.5);
    if (width === this.width && height === this.height && pixelRatio === this.pixelRatio) return;
    this.width = width;
    this.height = height;
    this.pixelRatio = pixelRatio;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.impactPass.uniforms.uAspect.value = this.camera.aspect;
  }

  draw(state: RunState, profile: Profile, dt: number, time: number, mobile: boolean, previous: ActorSnapshot, alpha: number): void {
    if (!this.world || !this.dock || !this.actors) return;
    this.resize(mobile);
    const mode: CameraMode = state.phase === 'title' || state.phase === 'workshop' ? state.phase : 'raid';
    const switching = mode !== this.cameraMode;
    this.cameraMode = mode;
    if (mode === 'raid') {
      const hero = this.actors.present(state, previous, alpha, dt, time, mobile);
      this.raidCamera.update(state, hero, this.world.cameraContainers, dt, mobile, switching, this.actors.heroFacing);
      const overhead = this.cameraView === 'topdown' && this.camera.position.y - hero.y > 5;
      this.world.update(time, hero.x, hero.z, mobile, overhead);
      this.actors.faceCamera(this.camera, state, this.cameraView === 'tps' ? this.raidCamera.frontFaceCosine : 0, time, dt, alpha);
      this.muzzle.weapon = state.activeWeapon;
      this.actors.getMuzzle(this.muzzle.position, this.muzzle.direction);
      this.vfx?.present(state, time, mobile, this.muzzle);
      this.renderPass.scene = this.world.scene;
    } else {
      if (this.camera.fov !== 40) {
        this.camera.fov = 40;
        this.camera.updateProjectionMatrix();
      }
      this.dock.update(time, profile.codex, dt);
      const workshop = mode === 'workshop';
      this.eyeGoal.copy(workshop ? this.dock.workshopCameraPosition : this.dock.cameraPosition);
      this.cameraGoal.copy(workshop ? this.dock.workshopCameraTarget : this.dock.cameraTarget);
      this.eyeGoal.y += Math.sin(time * 0.32) * 0.06;
      this.poseCamera(dt, switching && dt === 0);
      this.renderPass.scene = this.dock.scene;
    }

    this.impactPass.enabled = false;
    if (mode === 'raid' && this.shockAge < SHOCK_DURATION && setImpactTargetWorldPos(this.impactPass, this.effectPoint, this.camera)) {
      const progress = this.shockAge / SHOCK_DURATION;
      resetImpactPostUniforms(this.impactPass);
      const u = this.impactPass.uniforms;
      u.uTime.value = time;
      u.uShockwaveProgress.value = progress;
      u.uShockwaveStrength.value = (1 - progress) * this.shockStrength * 0.10;
      u.uChroma.value = Math.min(0.0012, (1 - progress) * this.shockStrength * 0.0015);
      this.impactPass.enabled = true;
    }

    this.renderer.info.reset();
    this.composer.render(dt);
    this.current = { drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
    this.peak = Math.max(this.peak, this.current.drawCalls);
  }

  private poseCamera(dt: number, snap: boolean): void {
    const weight = snap ? 1 : 1 - Math.exp(-dt * 10);
    this.camera.position.lerp(this.eyeGoal, weight);
    this.cameraCenter.lerp(this.cameraGoal, weight);
    this.camera.lookAt(this.cameraCenter);
    this.camera.updateMatrixWorld();
  }

  private aimRay(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(2 * (clientX - rect.left) / rect.width - 1, 1 - 2 * (clientY - rect.top) / rect.height);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  aimAt(clientX: number, clientY: number, { player, activeWeapon }: RunState): Vec2 | undefined {
    if (this.cameraMode !== 'raid') return undefined;
    this.aimRay(clientX, clientY);
    this.aimPlane.constant = -(deckHeight(player.x, player.z) + WEAPONS[activeWeapon].muzzleY);
    const point = this.raycaster.ray.intersectPlane(this.aimPlane, this.groundTarget);
    return point ? { x: point.x, z: point.z } : undefined;
  }

  aimForward(state: RunState): Vec2 | undefined {
    if (this.cameraMode !== 'raid' || this.cameraView !== 'tps' || !this.world) return undefined;
    this.raidCamera.syncLook(state, this.world.cameraContainers);
    this.raycaster.setFromCamera(this.pointer.set(0, 0), this.camera);
    return this.raidCamera.aimForward(state, this.raycaster.ray, this.world.cameraContainers);
  }

  hitsWorkbench(clientX: number, clientY: number): boolean {
    if (!this.dock || this.cameraMode !== 'title') return false;
    this.aimRay(clientX, clientY);
    return this.raycaster.intersectObject(this.dock.workbench, true).length > 0;
  }
}
