import * as THREE from 'three';
import { lerpAngle } from '../game/cameraMath';
import { DT, ROLL_DURATION } from '../game/combat';
import { beaconPosition, deckHeight, EXTRACT_PADS } from '../game/map';
import type { Crate, Enemy, LootRarity, RunState, SimEvent, Vec2 } from '../game/types';
import { WEAPONS, WEAPON_IDS, type WeaponId } from '../game/weapons';
import { WeaponGlints } from '../vfx/HarborVfx';
import { ModelLibrary, setHitFlash } from './ModelLibrary';
import { ShibaRig } from './ShibaRig';

const CRATE_TINT: Record<LootRarity, string> = {
  common: '#e2e8f0', rare: '#38bdf8', epic: '#c084fc', legendary: '#fbbf24',
};
const HERO_CENTER = 0.72;
const ACTOR_CAPACITY = 40;
const BAR_CAPACITY = 80;
const ELITE_PAINT = { tint: '#f2644e', glow: '#742912' };

export interface ActorPose extends Vec2 {
  facing: number;
}

export interface ActorSnapshot {
  player: ActorPose;
  enemies: ReadonlyMap<string, ActorPose>;
}

interface EnemyActor {
  root: THREE.Group;
  mesh: THREE.Mesh;
  kind: Enemy['kind'];
  collapse: number;
  slam: number;
}

interface CrateActor {
  root: THREE.Group;
  opening: number;
}

interface Ghost {
  root: THREE.Group;
  pose: THREE.Group;
  body: THREE.Group;
  rig: ShibaRig;
  material: THREE.MeshBasicMaterial;
  age: number;
}

function place(actor: THREE.Object3D, x: number, z: number): void {
  actor.position.set(x, deckHeight(x, z), z);
}

function interpolate(root: THREE.Group, previous: ActorPose, current: ActorPose, alpha: number): void {
  place(root, THREE.MathUtils.lerp(previous.x, current.x, alpha), THREE.MathUtils.lerp(previous.z, current.z, alpha));
  root.rotation.y = lerpAngle(previous.facing, current.facing, alpha);
}

function updateEnemyVisibility({ root, mesh }: EnemyActor, hero: Vec2, mobile: boolean): number {
  const dist = Math.hypot(root.position.x - hero.x, root.position.z - hero.z);
  root.visible = dist <= (mobile ? 25 : 42);
  mesh.castShadow = !mobile || dist < 16;
  return dist;
}

function meshesOf(object: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) meshes.push(child);
  });
  return meshes;
}

function discard(node: THREE.Object3D): void {
  node.removeFromParent();
  for (const mesh of meshesOf(node)) {
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
  }
}

// Each frozen cat GLB has one primitive. Keep the same PBR surface for both shadow ranges.
function createCatBatches(models: ModelLibrary, elite: boolean) {
  const [mesh] = meshesOf(models.instantiate('enemy_cat_raider', elite ? ELITE_PAINT : undefined));
  const create = (castShadow: boolean) => {
    const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, ACTOR_CAPACITY);
    batch.castShadow = castShadow;
    batch.receiveShadow = true;
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batch.frustumCulled = false;
    batch.count = 0;
    return batch;
  };
  return { near: create(true), far: create(false) };
}

function barMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uNavy: { value: new THREE.Color('#0d1e33') } },
    vertexShader: /* glsl */ `
      #include <color_pars_vertex>
      varying vec2 vUv;
      varying float vAspect;
      void main() {
        // Only the fill batch has instanceColor, passed through Three's USE_INSTANCING_COLOR path.
        #include <color_vertex>
        vUv = uv;
        vAspect = length(instanceMatrix[0].xyz) / max(0.0001, length(instanceMatrix[1].xyz));
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #include <color_pars_fragment>
      uniform vec3 uNavy;
      varying vec2 vUv;
      varying float vAspect;
      void main() {
        vec2 halfSize = vec2(vAspect, 1.0);
        float radius = min(vAspect, 1.0);
        vec2 p = abs(vUv * 2.0 - 1.0) * halfSize;
        float edge = length(max(p - halfSize + radius, 0.0)) - radius;
        float aa = max(0.001, fwidth(edge));
        float alpha = 1.0 - smoothstep(-0.7 * aa, 0.3 * aa, edge);
        #ifdef USE_COLOR
          float light = mix(0.64, 1.12, smoothstep(0.0, 0.88, vUv.y));
          float gloss = smoothstep(0.51, 0.7, vUv.y) * (1.0 - smoothstep(0.7, 1.0, vUv.y));
          vec3 color = mix(vColor.rgb * light, vec3(1.0), 0.24 * gloss);
        #else
          float rim = smoothstep(-0.13 - 0.5 * aa, -0.13 + 0.5 * aa, edge);
          vec3 color = mix(uNavy, vec3(0.18, 0.31, 0.44), rim * (0.32 + 0.32 * vUv.y));
          alpha *= 0.89;
        #endif
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export class EquippedWeapon {
  readonly root = new THREE.Group();
  private readonly glints = new WeaponGlints();
  private readonly slots = new Map<WeaponId, THREE.Group>();
  private active: WeaponId = 'blaster';

  constructor(models: ModelLibrary) {
    for (const id of WEAPON_IDS) {
      const spec = WEAPONS[id];
      const model = models.instantiate(spec.modelId);
      this.slots.set(id, model);
      model.visible = id === this.active;
      this.root.add(model);
    }
    this.root.add(this.glints.mesh);
  }

  apply(id: WeaponId, progress: number): void {
    if (this.active !== id) {
      this.slots.get(this.active)!.visible = false;
      this.slots.get(id)!.visible = true;
      this.active = id;
    }
    this.glints.update(id, progress);
  }
}

export class RaidActors {
  readonly group = new THREE.Group();

  private readonly heroRoot = new THREE.Group();
  private readonly heroPose = new THREE.Group();
  private readonly heroBounds = new THREE.Box3();
  private readonly hero: THREE.Group;
  private readonly weapon: EquippedWeapon;
  private readonly rig: ShibaRig;
  private readonly enemies = new Map<string, EnemyActor>();
  private readonly mobileCats: Record<'raider' | 'elite', ReturnType<typeof createCatBatches>>;
  private readonly catBatches: THREE.InstancedMesh[];
  private readonly crates = new Map<string, CrateActor>();
  private readonly ghosts: Ghost[];
  private readonly shieldBack: THREE.InstancedMesh;
  private readonly shieldFill: THREE.InstancedMesh;
  private readonly contacts: THREE.InstancedMesh;
  private readonly barPose = new THREE.Object3D();
  private readonly barTeamColor = new THREE.Color();
  private readonly towerHeads: THREE.InstancedMesh;
  private readonly towerPositions = EXTRACT_PADS.map(beaconPosition);
  private readonly latestBars: Enemy[] = [];
  private shotAge = 1;
  private switchInterrupted = false;
  private lowReady = 0;
  private stride = 0;
  private gait = 0;
  private firstPose = true;
  private ghostClock = 0;
  private nextGhost = 0;

  constructor(private readonly models: ModelLibrary) {
    this.hero = this.models.instantiate('shiba_operator');
    this.weapon = new EquippedWeapon(this.models);
    this.hero.position.y = -HERO_CENTER;
    this.heroPose.add(this.hero, this.weapon.root);
    this.rig = new ShibaRig(this.hero, this.weapon.root, HERO_CENTER);
    this.heroRoot.add(this.heroPose);
    this.group.add(this.heroRoot);
    this.mobileCats = { raider: createCatBatches(models, false), elite: createCatBatches(models, true) };
    this.catBatches = Object.values(this.mobileCats).flatMap(({ near, far }) => [near, far]);
    this.group.add(...this.catBatches);

    this.ghosts = Array.from({ length: 3 }, () => {
      const root = new THREE.Group();
      const pose = new THREE.Group();
      const body = this.models.instantiate('shiba_operator', { castShadow: false, receiveShadow: false });
      const ghostMaterial = new THREE.MeshBasicMaterial({
        color: '#31d9fa', transparent: true, opacity: 0.4, depthWrite: false,
      });
      for (const mesh of meshesOf(body)) {
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
        mesh.material = ghostMaterial;
      }
      body.position.y = -HERO_CENTER;
      pose.add(body);
      root.add(pose);
      root.visible = false;
      this.group.add(root);
      const rig = new ShibaRig(body, new THREE.Group(), HERO_CENTER);
      return { root, pose, body, rig, material: ghostMaterial, age: 1 };
    });

    for (const position of this.towerPositions) {
      const tower = this.models.instantiate('extract_beacon');
      place(tower, position.x, position.z);
      this.group.add(tower);
    }
    this.towerHeads = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.77, 0.075, 0.12),
      new THREE.MeshStandardMaterial({ color: '#4dfbc6', emissive: '#22d794', emissiveIntensity: 1.22 }),
      this.towerPositions.length,
    );
    this.towerHeads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.towerHeads.frustumCulled = false;
    this.group.add(this.towerHeads);

    const plane = new THREE.PlaneGeometry(1, 1);
    this.shieldBack = new THREE.InstancedMesh(plane, barMaterial(), BAR_CAPACITY);
    this.shieldFill = new THREE.InstancedMesh(plane, barMaterial(), BAR_CAPACITY);
    this.shieldFill.setColorAt(0, this.barTeamColor);
    this.shieldFill.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.shieldBack.renderOrder = 9;
    this.shieldFill.renderOrder = 10;
    this.contacts = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec2 vGround;
          void main() {
            vGround = uv * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vGround;
          void main() {
            float r2 = dot(vGround, vGround);
            float core = 1.0 - smoothstep(0.02, 0.48, r2);
            float soft = 1.0 - smoothstep(0.0, 1.0, r2);
            gl_FragColor = vec4(0.018, 0.024, 0.035, 0.18 * core + 0.20 * soft);
          }`,
      }),
      ACTOR_CAPACITY,
    );
    this.contacts.renderOrder = -1;
    for (const batch of [this.shieldBack, this.shieldFill, this.contacts]) {
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.frustumCulled = false;
      batch.count = 0;
      this.group.add(batch);
    }
  }

  reset(): void {
    for (const actor of this.enemies.values()) {
      actor.root.visible = false;
      actor.collapse = actor.slam = 0;
    }
    for (const batch of this.catBatches) batch.count = 0;
    for (const actor of this.crates.values()) {
      actor.root.visible = false;
      actor.opening = 0;
    }
    this.latestBars.length = this.contacts.count = this.shieldBack.count = this.shieldFill.count = 0;
    this.heroRoot.visible = true;
    this.firstPose = true;
    this.shotAge = 1;
    this.switchInterrupted = false;
    this.lowReady = this.stride = this.gait = this.ghostClock = this.nextGhost = 0;
    for (const ghost of this.ghosts) {
      ghost.age = 1;
      ghost.root.visible = false;
    }
  }

  update(state: RunState, events: readonly SimEvent[], dt: number, time: number, mobile: boolean): void {
    let dodge: ActorPose | undefined;
    this.shotAge += dt;
    for (const event of events) {
      if (event.type === 'weapon_switch') {
        this.shotAge = 1;
        this.switchInterrupted = false;
      }
      if (event.type === 'shot' && event.owner === 'player') {
        this.shotAge = 0;
        if (state.weaponSwitch) this.switchInterrupted = true;
      }
      if (event.type === 'dodge') {
        this.ghostClock = 0;
        dodge = event;
      }
      if (event.type === 'enemy_ko') {
        const actor = this.enemies.get(event.enemyId);
        if (actor) {
          place(actor.root, event.x, event.z);
          actor.collapse = 0.24;
        }
      }
      if (event.type === 'boss_slam') {
        const actor = this.enemies.get(event.telegraph.enemyId);
        if (actor) actor.slam = 0.29;
      }
      if (event.type === 'loot_open') {
        const actor = this.crates.get(event.crateId);
        if (actor) actor.opening = 0.001;
      }
    }
    setHitFlash(this.hero, Math.min(1, state.player.hitFlash * 7));
    this.updateGhosts(state, dt, time, mobile, dodge);
    this.updateEnemies(state, dt);
    this.updateCrates(state, dt, time);
    this.updateTowerHeads(time);
  }

  private updateTowerHeads(time: number): void {
    const pose = this.barPose;
    pose.scale.setScalar(1);
    for (const [index, { x, z }] of this.towerPositions.entries()) {
      pose.position.set(x, deckHeight(x, z) + 3.235, z);
      pose.rotation.set(0, time * 2.35 + index * 0.8, 0);
      pose.updateMatrix();
      this.towerHeads.setMatrixAt(index, pose.matrix);
    }
    this.towerHeads.instanceMatrix.needsUpdate = true;
  }

  get heroFacing(): number { return this.heroRoot.rotation.y; }
  get weaponGrip() { return this.rig.getWeaponGrip(this.heroRoot); }

  getMuzzle(position: THREE.Vector3, direction: THREE.Vector3): void {
    this.rig.getMuzzle(position, direction);
  }

  present(state: RunState, previous: ActorSnapshot, alpha: number, dt: number, time: number, mobile: boolean): THREE.Vector3 {
    const { player } = state;
    this.contacts.count = this.latestBars.length = 0;
    interpolate(this.heroRoot, previous.player, player, alpha);
    if (player.combatAimLock > 0) this.heroRoot.rotation.y = player.facing;
    const speed = player.roll > 0 || player.hp <= 0 ? 0 : Math.min(1, Math.hypot(player.vx, player.vz) / 4.5);
    this.stride = this.firstPose ? speed : THREE.MathUtils.lerp(this.stride, speed, 1 - Math.exp(-14 * dt));
    const sprintAnim = player.roll > 0 ? 0 : this.stride * player.sprintBlend;
    this.gait += (this.firstPose ? time : dt) * (6 + this.stride * 10 + sprintAnim * 9.5);
    this.firstPose = false;
    this.contact(this.heroRoot, 1.55, 1.36);
    for (const [index, ghost] of this.ghosts.entries()) {
      ghost.root.visible = player.roll > 0 && ghost.age < 0.24 && (!mobile || index < 2);
      if (ghost.root.visible) ghost.material.opacity = 0.35 * (1 - ghost.age / 0.24);
    }

    const hero = this.heroRoot.position;
    for (const actor of this.enemies.values()) {
      if (actor.collapse > 0) updateEnemyVisibility(actor, hero, mobile);
    }
    for (const batch of this.catBatches) batch.count = 0;
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      const actor = this.enemies.get(enemy.id);
      if (!actor) continue;
      const { root } = actor;
      interpolate(root, previous.enemies.get(enemy.id) ?? enemy, enemy, alpha);
      const dist = updateEnemyVisibility(actor, hero, mobile);
      if (!root.visible) continue;
      const boss = enemy.kind === 'boss';
      const walk = Math.min(1, Math.hypot(enemy.vx, enemy.vz) / 3.4);
      const step = time * (boss ? 6 : 10.4) + (enemy.home.x - enemy.home.z) * 0.6;
      const size = enemy.kind === 'elite' ? 1.32 : 1;
      const telegraph = state.telegraph?.enemyId === enemy.id ? state.telegraph : null;
      const charge = telegraph ? 1 - telegraph.remaining / telegraph.duration : 0;
      const compression = actor.slam / 0.29;
      root.position.y += walk * (boss ? 0.037 : 0.105) * Math.abs(Math.sin(step));
      root.rotation.set(0.054 * walk - charge * 0.092, root.rotation.y, Math.sin(step) * walk * 0.068, 'YXZ');
      root.scale.set(size * (1 + compression * 0.12), size * (1 + charge * 0.15 - compression * 0.21), size);
      // A flashing cat briefly leaves the shared batch so its hit uniform stays independent.
      actor.mesh.visible = true;
      if (mobile && enemy.kind !== 'boss' && enemy.hitFlash <= 0) {
        const cats = this.mobileCats[enemy.kind];
        const batch = actor.mesh.castShadow ? cats.near : cats.far;
        actor.mesh.updateWorldMatrix(true, false);
        batch.setMatrixAt(batch.count++, actor.mesh.matrixWorld);
        actor.mesh.visible = false;
      }
      this.contact(root, boss ? 4.1 : 1.42 * size, boss ? 3.5 : 1.13 * size);
      if (!boss && dist < 15 && (enemy.kind === 'elite' || enemy.alerted > 0 || enemy.hitFlash > 0 ||
        enemy.hp < enemy.maxHp || enemy.shield < enemy.maxShield)) this.latestBars.push(enemy);
    }
    for (const batch of this.catBatches) {
      batch.visible = batch.count > 0;
      if (batch.visible) batch.instanceMatrix.needsUpdate = true;
    }
    this.contacts.instanceMatrix.needsUpdate = true;
    return hero;
  }

  private contact(root: THREE.Group, width: number, depth: number): void {
    if (this.contacts.count >= this.contacts.instanceMatrix.count) return;
    const { x, z } = root.position;
    const pose = this.barPose;
    pose.position.set(x, deckHeight(x, z) + 0.018, z);
    pose.rotation.set(0, root.rotation.y, 0);
    pose.scale.set(width, 1, depth);
    pose.updateMatrix();
    this.contacts.setMatrixAt(this.contacts.count++, pose.matrix);
  }

  private poseHero(pose: THREE.Group, roll: number, alive: boolean, time: number, sprintAnim: number): number {
    const rolling = roll > 0;
    const progress = rolling ? 1 - roll / ROLL_DURATION : 0;
    const curl = rolling ? Math.sin(progress * Math.PI) : 0;
    const turn = progress * Math.PI * 2;
    const swing = Math.sin(this.gait);
    const hop = swing * swing * (0.055 * this.stride + 0.048 * sprintAnim);
    const idle = Math.sin(time * 3.2) * 0.012;
    const spring = -Math.cos(this.gait * 2) * 0.035 * sprintAnim;
    pose.position.y = HERO_CENTER + hop;
    // Roll over the right shoulder without swinging the barrel away from the aim direction.
    pose.rotation.x = alive ? (rolling ? 0.075 * Math.sin(turn) : 0.045 * this.stride + 0.145 * sprintAnim) : -1.21;
    pose.rotation.z = alive ? (rolling ? turn : swing * (0.038 * this.stride + 0.052 * sprintAnim)) : 0.22;
    pose.scale.set(1 - curl * 0.12 - spring / 2, 1 + idle - curl * 0.16 + spring, 1 - curl * 0.07 - spring / 2);
    return curl;
  }

  private groundHero(root: THREE.Group, pose: THREE.Group, body: THREE.Group, curl: number): void {
    // Skinned bounds need the current bones and inverse bind matrix before the first draw.
    pose.updateWorldMatrix(true, false);
    body.updateMatrixWorld(true);
    this.heroBounds.setFromObject(body, true);
    pose.position.y += root.position.y - this.heroBounds.min.y + curl * 0.115;
  }

  private poseWeapon(weapon: WeaponId, time: number, switchProgress: number, sprint: number, lowReady: number, roll: number): void {
    const progress = 1 - roll / ROLL_DURATION;
    const { smoothstep } = THREE.MathUtils;
    const rollTuck = smoothstep(progress, 0, 0.19) * (1 - smoothstep(progress, 0.42, 0.75));
    this.rig.pose({ weapon, time, switchProgress, recoil: Math.exp(-18 * this.shotAge), shotAge: this.shotAge,
      gait: this.gait, stride: this.stride, sprint, lowReady, rollTuck });
  }

  private updateGhosts({ player, activeWeapon }: RunState, dt: number, time: number, mobile: boolean, dodge?: ActorPose): void {
    // Sample the trail on simulation ticks, including ticks between two rendered frames.
    if (player.roll > 0 && this.ghostClock <= 0 && dt > 0) {
      const ghost = this.ghosts[this.nextGhost++ % (mobile ? 2 : 3)];
      const origin = dodge ?? player;
      place(ghost.root, origin.x, origin.z);
      ghost.root.rotation.y = origin.facing;
      this.poseWeapon(activeWeapon, time, 1, 0, 0, player.roll);
      ghost.rig.copyPose(this.rig);
      const curl = this.poseHero(ghost.pose, player.roll, true, time, 0);
      this.groundHero(ghost.root, ghost.pose, ghost.body, curl);
      ghost.age = 0;
      this.ghostClock = 0.07;
    }
    this.ghostClock -= dt;
    for (const ghost of this.ghosts) ghost.age = player.roll > 0 ? ghost.age + dt : 1;
  }

  private updateEnemies(state: RunState, dt: number): void {
    const visible = new Set<string>();
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      visible.add(enemy.id);
      let actor = this.enemies.get(enemy.id);
      if (actor && actor.kind !== enemy.kind) {
        discard(actor.root);
        actor = undefined;
      }
      if (!actor) {
        const root = enemy.kind === 'boss' ? this.models.instantiate('boss_mecha_crab')
          : this.models.instantiate('enemy_cat_raider', enemy.kind === 'elite' ? ELITE_PAINT : undefined);
        actor = { root, mesh: meshesOf(root)[0], kind: enemy.kind, collapse: 0, slam: 0 };
        this.enemies.set(enemy.id, actor);
        this.group.add(root);
      }
      const root = actor.root;
      root.visible = true;
      actor.slam = Math.max(0, actor.slam - dt);
      setHitFlash(root, Math.min(1, enemy.hitFlash * 8.4));
    }
    for (const [id, actor] of this.enemies) {
      if (visible.has(id)) continue;
      actor.collapse = Math.max(0, actor.collapse - dt);
      if (actor.collapse > 0) {
        const alive = actor.collapse / 0.24;
        actor.mesh.visible = true;
        actor.root.rotation.z = (1 - alive) * 0.25;
        actor.root.scale.setScalar(0.25 + alive * 0.75);
        setHitFlash(actor.root, alive * 0.6);
      } else {
        discard(actor.root);
        this.enemies.delete(id);
      }
    }
  }

  private updateCrates(state: RunState, dt: number, time: number): void {
    for (const [index, crate] of state.crates.entries()) {
      let actor = this.crates.get(crate.id);
      if (!actor && !crate.opened) {
        actor = this.createCrate(crate);
        this.crates.set(crate.id, actor);
      }
      if (!actor) continue;
      const { root } = actor;
      if (crate.opened) {
        actor.opening += dt;
        if (actor.opening >= 0.42) {
          root.visible = false;
        } else {
          root.scale.setScalar(1 + Math.sin(actor.opening * 10) * 0.18 - actor.opening * 1.94);
          root.rotation.y += dt * 3.7;
          root.rotation.z = Math.sin(actor.opening * 9) * 0.30;
          setHitFlash(root, Math.max(0, 0.68 - actor.opening * 1.7));
        }
        continue;
      }
      const channeling = state.channel?.crateId === crate.id;
      root.visible = true;
      root.scale.setScalar(1);
      root.rotation.y = (index % 3 - 1) * 0.21;
      root.rotation.z = channeling ? Math.sin(time * 36) * 0.025 : 0;
      setHitFlash(root, channeling ? 0.20 + Math.sin(time * 22) * 0.14 : 0);
    }
  }

  private createCrate(crate: Crate): CrateActor {
    const root = this.models.instantiate('loot_crate_gold', { tint: CRATE_TINT[crate.rarity] });
    place(root, crate.x, crate.z);
    this.group.add(root);
    return { root, opening: 0 };
  }

  faceCamera(camera: THREE.PerspectiveCamera, { player, activeWeapon, weaponSwitch }: RunState,
             frontFaceCosine: number, time: number, dt: number, alpha: number): void {
    const hero = this.heroRoot.position;
    const alive = player.hp > 0;
    const aiming = player.combatAimLock > 0;
    const roll = player.roll > 0 ? Math.min(ROLL_DURATION, player.roll + (1 - alpha) * DT) : 0;
    const idle = alive && !aiming && !roll && Math.hypot(player.vx, player.vz) < 0.01;
    const greet = idle ? THREE.MathUtils.smoothstep(frontFaceCosine, 0.45, 0.8) * (1 - this.stride) : 0;
    this.lowReady = dt === 0 || aiming || roll ? greet : THREE.MathUtils.lerp(this.lowReady, greet, 1 - Math.exp(-12 * dt));
    const sprint = roll ? 0 : this.stride * player.sprintBlend;
    const canFlourish = alive && !roll && !this.switchInterrupted && weaponSwitch;
    const progress = canFlourish ? Math.max(0, canFlourish.elapsed - (1 - alpha) * DT) / canFlourish.duration : 1;
    const curl = this.poseHero(this.heroPose, roll, alive, time, sprint);
    this.heroPose.scale.y += greet * Math.sin(time * 5.1) * 0.015;
    this.weapon.apply(activeWeapon, progress);
    this.poseWeapon(activeWeapon, time, progress, sprint, this.lowReady, roll);
    if (roll || !alive) this.groundHero(this.heroRoot, this.heroPose, this.hero, curl);
    const headDistance = Math.hypot(camera.position.x - hero.x, camera.position.y - hero.y - 1.3, camera.position.z - hero.z);
    // A fully compressed shoulder camera can be inside the head. Avoid flickering on the boundary.
    this.heroRoot.visible = headDistance > (this.heroRoot.visible ? 0.60 : 0.69);
    const pose = this.barPose;
    pose.quaternion.copy(camera.quaternion);
    let count = 0;
    for (const enemy of this.latestBars) {
      const elite = enemy.kind === 'elite';
      const width = elite ? 1.36 : 0.94;
      const { x, y, z } = this.enemies.get(enemy.id)!.root.position;
      const height = y + (elite ? 2.18 : 1.75);
      this.enemyBar(count++, x, height, z, width, 0.15, enemy.hp / enemy.maxHp, '#ff5142');
      if (enemy.shield > 0) {
        this.enemyBar(count++, x, height, z, width, 0.116, enemy.shield / enemy.maxShield, '#2adfff', 0.175);
      }
    }
    for (const batch of [this.shieldBack, this.shieldFill]) {
      batch.count = count;
      batch.instanceMatrix.needsUpdate = true;
    }
    this.shieldFill.instanceColor!.needsUpdate = true;
  }

  private enemyBar(index: number, x: number, y: number, z: number, width: number, height: number,
                   ratio: number, tint: string, offset = 0): void {
    const pose = this.barPose;
    pose.position.set(x, y, z);
    // Separate the rows in the billboard plane so they stay apart even when looking down.
    pose.translateY(offset);
    pose.scale.set(width, height, 1);
    pose.updateMatrix();
    this.shieldBack.setMatrixAt(index, pose.matrix);
    const innerWidth = width - 0.044;
    const fillWidth = innerWidth * THREE.MathUtils.clamp(ratio, 0, 1);
    pose.translateX((fillWidth - innerWidth) * 0.5);
    pose.scale.set(fillWidth, height - 0.044, 1);
    pose.updateMatrix();
    this.shieldFill.setMatrixAt(index, pose.matrix);
    this.shieldFill.setColorAt(index, this.barTeamColor.set(tint));
  }
}
