import * as THREE from 'three';
import {
  cameraBasis, clampPitch, clipCameraArm, DEFAULT_CAMERA_YAW, DEFAULT_TPS_PITCH, firstCameraObstacle,
  type CameraContainer, type CameraView, type SpatialPoint,
} from '../game/cameraMath';
import { enemyRadius } from '../game/combat';
import { blocked, deckHeight } from '../game/map';
import type { RunState, Vec2 } from '../game/types';
import { WEAPONS } from '../game/weapons';

const SWITCH_TIME = 0.26;
const TOP_REACH = Math.hypot(2.35, 8.9);
const SHOULDER_REACH = 4.5;
const HEIGHT = { raider: 1.45, elite: 1.45 * 1.32, boss: 2.55 };
const { lerp, smoothstep, clamp } = THREE.MathUtils;
const point = ({ x, y, z }: SpatialPoint) => ({ x, y, z });
const shoulderReach = (portrait: number) => lerp(SHOULDER_REACH, 4.25, portrait);
const shoulderOffset = (portrait: number) => lerp(0.68, 0.18, portrait);

function faceCosine(facing: number, dx: number, dz: number): number {
  return (Math.sin(facing) * dx + Math.cos(facing) * dz) / Math.max(1e-5, Math.hypot(dx, dz));
}

export class RaidCamera {
  view: CameraView = 'topdown';
  yaw = DEFAULT_CAMERA_YAW;
  private pitch = DEFAULT_TPS_PITCH;
  private progress = 0;
  private zoom = 1;
  private arm = 1;
  private portrait = 0;
  private sprint = 0;
  private heroFacing = 0;
  private lookPending = false;
  private mobile = false;
  private shift = 0;
  private shiftSpeed = 0;
  private readonly hero = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly shoulder = new THREE.Vector3();
  private readonly lead = new THREE.Vector3();
  private readonly desiredLead = new THREE.Vector3();
  private readonly bounds = new THREE.Box3();
  private readonly intersection = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  reset(): void {
    this.setView('topdown', DEFAULT_CAMERA_YAW, DEFAULT_TPS_PITCH, true);
    this.lead.setScalar(0);
    this.portrait = this.sprint = this.heroFacing = 0;
    this.shift = this.shiftSpeed = 0;
  }

  setView(view: CameraView, yaw = this.yaw, pitch = this.pitch, snap = false): void {
    this.view = view;
    this.yaw = yaw;
    this.pitch = clampPitch(pitch);
    this.lookPending = true;
    if (snap) {
      this.progress = view === 'tps' ? 1 : 0;
      this.arm = 1;
    }
  }

  rotate(deltaYaw: number, deltaPitch: number): void {
    this.yaw += deltaYaw;
    if (this.view === 'tps') this.pitch = clampPitch(this.pitch + deltaPitch);
    this.lookPending = true;
  }

  syncLook(state: RunState, containers: readonly CameraContainer[]): void {
    // A drag and the first shot can share a tick. Re-project the last rendered pose without advancing the springs.
    if (this.lookPending) this.update(state, this.hero, containers, 0, this.mobile, false, this.heroFacing);
  }

  get frontFaceCosine(): number {
    const eye = this.camera.position;
    return faceCosine(this.heroFacing, eye.x - this.hero.x, eye.z - this.hero.z);
  }

  state(hero = this.hero, target = this.target, facing = this.heroFacing) {
    const eye = this.camera.position;
    return {
      view: this.view, yaw: this.yaw, pitch: this.pitch, heroRenderPos: point(hero),
      position: point(eye), target: point(target), fov: this.camera.fov,
      frontFaceCosine: faceCosine(facing, eye.x - hero.x, eye.z - hero.z),
      armClipped: this.view === 'tps' && this.arm < 0.9999,
      armLength: this.view === 'tps' ? this.camera.position.distanceTo(this.pivot) : 0,
    };
  }

  kick(strength: number): void {
    this.shiftSpeed = Math.max(this.shiftSpeed, strength * 1.5);
  }

  update(state: RunState, hero: THREE.Vector3, containers: readonly CameraContainer[], dt: number, mobile: boolean,
         snap: boolean, heroFacing = state.player.facing): void {
    this.lookPending = false;
    this.mobile = mobile;
    this.hero.copy(hero);
    this.heroFacing = heroFacing;
    const { forwardX, forwardZ, rightX, rightZ } = cameraBasis(this.yaw);
    const boss = state.enemies.some((enemy) => enemy.kind === 'boss' && enemy.hp > 0
      && Math.hypot(enemy.x - hero.x, enemy.z - hero.z) < 13);
    const zoom = (boss ? 1.12 : 1) * (mobile ? 0.96 : 1);
    this.zoom = snap ? zoom : lerp(this.zoom, zoom, 1 - Math.exp(-5 * dt));
    this.desiredLead.set(state.player.vx * 0.05, 0, state.player.vz * 0.05).clampLength(0, 0.26);
    this.lead.lerp(this.desiredLead, 1 - Math.exp(-4.5 * dt));

    // Critically damped translation. Moving the eye and target together keeps the reticle steady.
    const falloff = Math.exp(-14 * dt);
    const rise = (this.shiftSpeed + 14 * this.shift) * dt;
    this.shift = (this.shift + rise) * falloff;
    this.shiftSpeed = (this.shiftSpeed - 14 * rise) * falloff;
    const x = hero.x + this.lead.x + rightX * this.shift;
    const y = hero.y + this.shift * 0.48;
    const z = hero.z + this.lead.z + rightZ * this.shift;

    const tps = this.view === 'tps';
    this.progress = snap ? Number(tps) : clamp(this.progress + (tps ? dt : -dt) / SWITCH_TIME, 0, 1);
    const blend = smoothstep(this.progress, 0, 1);
    this.pivot.set(hero.x, hero.y + 1.55, hero.z);
    // Turn the current arm first. Clipping along that ray preserves its horizontal bearing.
    const previousPortrait = snap ? 0 : this.portrait;
    const previousReach = shoulderReach(previousPortrait);
    const previousOffset = shoulderOffset(previousPortrait);
    const facingEye = faceCosine(heroFacing, x - hero.x - forwardX * previousReach + rightX * previousOffset,
      z - hero.z - forwardZ * previousReach + rightZ * previousOffset);
    const portrait = tps && state.player.combatAimLock <= 0 ? smoothstep(facingEye, 0.35, 0.8) : 0;
    this.portrait = snap ? portrait : lerp(this.portrait, portrait, 1 - Math.exp(-10 * dt));
    const armReach = shoulderReach(this.portrait);
    const offset = shoulderOffset(this.portrait);
    this.shoulder.set(x - forwardX * armReach + rightX * offset, y + 2.05, z - forwardZ * armReach + rightZ * offset);
    if (blend > 0) {
      const limit = clipCameraArm(this.pivot, this.shoulder, containers);
      // Retract immediately, then ease back out as cover clears.
      this.arm = Math.min(limit, lerp(this.arm, 1, 1 - Math.exp(-12 * dt)));
      this.shoulder.lerpVectors(this.pivot, this.shoulder, this.arm);
    } else this.arm = 1;

    // Finish the horizontal part above the tallest stack before lowering to shoulder height.
    const across = smoothstep(this.progress, 0, 0.62);
    const back = TOP_REACH * this.zoom - 0.85;
    const eye = this.camera.position;
    eye.set(
      lerp(x - forwardX * back, this.shoulder.x, across),
      lerp(y + 13.4 * this.zoom + 0.72, this.shoulder.y, blend),
      lerp(z - forwardZ * back, this.shoulder.z, across),
    );
    // Aim through the hero's depth during the blend to keep the avatar in frame.
    const focus = Math.max(0.1, armReach * this.arm);
    const reach = lerp(TOP_REACH * this.zoom, focus, across);
    this.target.set(
      eye.x + forwardX * reach,
      lerp(y + 0.72, this.shoulder.y - focus * Math.tan(this.pitch) - 0.22 * this.portrait, blend),
      eye.z + forwardZ * reach,
    );
    this.sprint = snap ? state.player.sprintBlend : lerp(this.sprint, state.player.sprintBlend, 1 - Math.exp(-8 * dt));
    if (this.sprint < 0.0001) this.sprint = 0;
    const fov = lerp(40, 52, blend) + this.sprint * 2.2;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  aimForward(state: RunState, ray: THREE.Ray, containers: readonly CameraContainer[]): Vec2 {
    const { player } = state;
    const { forwardX, forwardZ } = cameraBasis(this.yaw);
    const ground = deckHeight(player.x, player.z);
    const far = ray.direction.y < -1e-5 ? Math.min(30, (ground - ray.origin.y) / ray.direction.y) : 30;
    const end = ray.at(far, this.intersection);
    let nearest = (firstCameraObstacle(ray.origin, end, containers) ?? 1) * far;
    let target: Vec2 | undefined;
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0 || (enemy.x - player.x) * forwardX + (enemy.z - player.z) * forwardZ < 0) continue;
      const r = enemyRadius(enemy);
      const base = deckHeight(enemy.x, enemy.z);
      this.bounds.min.set(enemy.x - r, base, enemy.z - r);
      this.bounds.max.set(enemy.x + r, base + HEIGHT[enemy.kind], enemy.z + r);
      if (!ray.intersectBox(this.bounds, this.intersection)) continue;
      const distance = this.intersection.distanceTo(ray.origin);
      if (distance < nearest && !blocked(player, enemy)) {
        target = enemy;
        nearest = distance;
      }
    }
    if (target) return { x: target.x, z: target.z };
    // Converge at muzzle height only after checking all visible enemy silhouettes.
    const muzzleY = WEAPONS[state.activeWeapon].muzzleY;
    const level = ray.direction.y < -1e-5 ? (ground + muzzleY - ray.origin.y) / ray.direction.y : far;
    const hit = ray.at(Math.min(nearest, level), this.intersection);
    // A close wall or a steep transitional ray may hit behind the avatar.
    if ((hit.x - player.x) * forwardX + (hit.z - player.z) * forwardZ > 1) return { x: hit.x, z: hit.z };
    return { x: player.x + forwardX * 16, z: player.z + forwardZ * 16 };
  }
}
