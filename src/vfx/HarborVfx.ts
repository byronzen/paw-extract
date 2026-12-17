import * as THREE from 'three'
import { firstCameraObstacle } from '../game/cameraMath'
import { ELITE_SPREAD, ELITE_WARNING } from '../game/combat'
import { RARITY_COLORS } from '../game/loot'
import { beaconPosition, CONTAINERS, EXTRACT_PADS, deckHeight } from '../game/map'
import type { RunState, SimEvent, Vec2 } from '../game/types'
import { WEAPONS, type WeaponId } from '../game/weapons'
import {
  clamp01, createArcRibbonGeometry, createBeamGeometry, createBeamHelixGeometry, createEnergyRibbonMaterial,
  createPolarRingGeometry, createSeededRng, createShardGeometry, createSmokePuffTexture,
  createStarGlintTexture, createVfxNoiseAtlas, easeOutCubic, easeOutExpo, smoothstep,
} from './index'
import {
  EffectBatch, effectMaterial, flareColumns, groundDecals, luminousTrails, mistAndGlint,
} from './EffectBatches'

const TAU = Math.PI * 2
const trails = {
  blaster: { length: 1.55, width: 0.39, tip: '#fff79c', size: 0.56 },
  shotgun: { length: 1.18, width: 0.46, tip: '#ffb344', size: 0.67 },
  volt_smg: { length: 1.94, width: 0.30, tip: '#b9ffff', size: 0.49 },
  rail_sniper: { length: 6.7, width: 0.56, tip: '#87ffff', size: 0.93 },
  enemy: { length: 0.76, width: 0.45, tip: '#ff602f', size: 0.46 },
}
const columnHeights = { common: 0.8, rare: 1.35, epic: 2, legendary: 2.8 }
const mark = { opening: 0, mortar: 1, sweep: 2, radar: 3, helicopter: 4, shock: 5, crate: 6 }
const lifetime: Partial<Record<SimEvent['type'], number>> = {
  shot: 0.105, dodge: 0.55, enemy_hit: 0.31, enemy_ko: 0.47, armor_break: 0.44,
  player_hit: 0.32, player_armor_break: 0.41, boss_slam: 0.6, loot_open: 1.42,
}
const signalColors = ['#ff526e', '#ffb32e', '#45f4ee']
const random = createSeededRng(73017)
const scatter = Array.from({ length: 128 }, () => ({
  turn: random(), speed: 0.5 + random(), height: random(), twist: random() * TAU,
}))

interface Burst {
  event: SimEvent
  age: number
  duration: number
  seed: number
}

interface MuzzlePose {
  weapon: WeaponId
  position: THREE.Vector3
  direction: THREE.Vector3
}

function groundMark(time: THREE.IUniform<number>) {
  const plane = new THREE.PlaneGeometry().rotateX(-Math.PI / 2)
  return new EffectBatch(plane, effectMaterial(time, groundDecals), 72, 2)
}

function spriteBatch(time: THREE.IUniform<number>, capacity: number, smoke?: THREE.Texture) {
  const glint = createStarGlintTexture(64)
  const material = effectMaterial(time, mistAndGlint, {
    uSmoke: { value: smoke ?? glint },
    uGlint: { value: glint },
  })
  material.defines.BILLBOARD = 1
  return new EffectBatch(new THREE.PlaneGeometry(), material, capacity, 8)
}

// These sparks live on the moving hand so the dock and raid share their timing and anchor.
export class WeaponGlints {
  private readonly batch = spriteBatch({ value: 0 }, 8)
  readonly mesh = this.batch.mesh

  update(id: WeaponId, progress: number) {
    this.mesh.count = 0
    if (progress < 1) {
      const color = WEAPONS[id].accent
      const flash = 1 - smoothstep(0, 0.42, progress)
      this.batch.place(0, 0.08, 0.13, 0.73, 0.73, 1).add(color, 2.9, 1, flash)
      if (id === 'volt_smg') {
        for (let i = 0; i < 6; i++) {
          const angle = progress * TAU - i * 0.27
          const size = (0.46 - i * 0.058) * Math.sin(Math.PI * progress)
          this.batch.place(0, Math.sin(angle) * 0.35, Math.cos(angle) * 0.35, size, size, 1)
            .add(i % 2 ? color : '#c6ffff', 2.7, 1)
        }
      }
      if (id === 'rail_sniper') {
        const focus = smoothstep(0.43, 0.61, progress) - smoothstep(0.64, 0.92, progress)
        this.batch.place(0.085, 0.19, 0.28, 0.73, 0.38, 1).add(color, 1.85, 1, focus)
        this.batch.place(0.085, 0.19, 0.28, 0.31, 0.57, 1).add('#79ffff', 1.95, 1, focus)
      }
    }
    this.batch.flush()
  }
}

function railBatch(time: THREE.IUniform<number>) {
  const rail = new THREE.PlaneGeometry().rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, 0.5)
  // Style 0 keeps the existing ground warnings and extraction beam in this same draw.
  const material = effectMaterial(time, /* glsl */ `
    #define main drawGuide
    ${luminousTrails}
    #undef main
    void main() {
      float aa = clamp(fwidth(vUv.x), 0.07, 0.32);
      if (vEffect.x < 0.5) {
        drawGuide();
        return;
      }
      float along = vUv.y;
      float edge = abs(vUv.x * 2.0 - 1.0);
      float radius = mix(0.12, 1.0, smoothstep(0.0, 0.83, along));
      radius *= 1.0 - 0.78 * smoothstep(0.86, 1.0, along);
      float glow = 1.0 - smoothstep(0.24 * radius, radius, edge);
      float core = 1.0 - smoothstep(0.29 * radius - aa, 0.29 * radius + aa, edge);
      float fade = smoothstep(0.0, 0.45, along) * (1.0 - smoothstep(0.96, 1.0, along));
      float alpha = fade * mix(0.72 * glow, 1.0, core);
      if (alpha < 0.005) discard;
      vec3 hot = vEffect.x > 1.5 ? vec3(1.1, 3.2, 3.6) : vTint + vec3(1.2, 1.1, 0.95);
      gl_FragColor = vec4(mix(vTint * 0.66, hot, core), alpha);
    }
  `)
  material.vertexShader = /* glsl */ `
    attribute vec4 effectData;
    varying vec2 vUv;
    varying vec3 vTint;
    varying vec4 vEffect;
    void main() {
      vUv = uv;
      vEffect = effectData;
      vTint = instanceColor;
      mat4 rail = modelViewMatrix * instanceMatrix;
      if (effectData.x > 0.5) {
        // Face the eye around the flight axis, keeping both endpoints fixed in TPS.
        vec3 side = cross(-rail[3].xyz, rail[2].xyz);
        rail[0].xyz = side * (length(rail[0].xyz) / max(0.00001, length(side)));
      }
      gl_Position = projectionMatrix * rail * vec4(position, 1.0);
    }
  `
  return new EffectBatch(rail, material, 200, 6)
}

function coinBatch() {
  const coin = new THREE.CylinderGeometry(1, 1, 0.32, 12)
  const metal = new THREE.MeshStandardMaterial({
    roughness: 0.3, metalness: 0.18, emissive: '#b05208', emissiveIntensity: 0.54,
  })
  return new EffectBatch(coin, metal, 84)
}

function lootRibbon(noise: THREE.Texture) {
  const geometry = createBeamHelixGeometry(1, 0.64, 1.65, 0.22, 64).rotateX(-Math.PI / 2)
  const material = createEnergyRibbonMaterial(noise, {
    colorOuter: '#eb7405', colorMid: '#ffba0d', colorHot: '#fffac3', hdrBoost: 2.6,
  })
  material.forceSinglePass = true
  const ribbon = new THREE.Mesh(geometry, material)
  ribbon.renderOrder = 5
  ribbon.visible = false
  return ribbon
}

function pincerSlash(noise: THREE.Texture) {
  const geometry = createArcRibbonGeometry({
    radiusStart: 0.92, radiusEnd: 0.92, width: 0.18, arcAngle: 65 * Math.PI / 180,
    yStart: 0, yArch: 0.22, yEnd: 0.15, bankAngle: 0.67, widthTaper: 0.91,
  })
  const material = createEnergyRibbonMaterial(noise, {
    colorOuter: '#ef1823', colorMid: '#ff6817', colorHot: '#ffea90', hdrBoost: 3.1,
  })
  const slash = new THREE.Mesh(geometry, material)
  slash.renderOrder = 5
  slash.visible = false
  return slash
}

export class HarborVfx {
  private readonly time = { value: 0 }
  private readonly noise = createVfxNoiseAtlas(128)
  private readonly decals = groundMark(this.time)
  private readonly sprites = spriteBatch(this.time, 384, createSmokePuffTexture(128))
  private readonly rails = railBatch(this.time)
  private readonly coins = coinBatch()
  private readonly ribbon = lootRibbon(this.noise)
  private readonly slash = pincerSlash(this.noise)
  private readonly columns = new EffectBatch(
    createBeamGeometry(1, 1, 0.68, 16, 1).rotateX(-Math.PI / 2),
    effectMaterial(this.time, flareColumns, { uNoise: { value: this.noise } }), 48, 4,
  )
  private readonly cones = new EffectBatch(
    new THREE.ConeGeometry(1, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5),
    new THREE.MeshBasicMaterial(), 280,
  )
  private readonly shards = new EffectBatch(
    createShardGeometry().rotateX(Math.PI / 2), new THREE.MeshBasicMaterial(), 320,
  )
  private readonly rings = new EffectBatch(
    createPolarRingGeometry(0.86, 1, 64, 1).rotateX(Math.PI),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.68, depthWrite: false }), 48, 1,
  )
  private readonly batches = [
    this.decals, this.sprites, this.rails, this.coins, this.columns, this.cones, this.shards, this.rings,
  ]
  private readonly bursts: Burst[] = []
  private readonly dust: (Vec2 & { age: number; side: number })[] = []
  private footClock = 0
  private footSide = 1

  get sprintDustCount(): number { return this.dust.length }

  constructor(scene: THREE.Scene) {
    for (const batch of this.batches) scene.add(batch.mesh)
    scene.add(this.ribbon, this.slash)
  }

  reset(): void {
    this.bursts.length = 0
    this.dust.length = this.footClock = 0
    this.footSide = 1
    this.ribbon.visible = false
    this.slash.visible = false
    for (const batch of this.batches) {
      batch.mesh.count = 0
      batch.mesh.visible = false
    }
  }

  advance(state: RunState, events: readonly SimEvent[], dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i]
      burst.age += dt
      if (burst.age >= burst.duration) this.bursts.splice(i, 1)
    }
    for (const event of events) {
      const duration = lifetime[event.type]
      if (duration) this.bursts.push({ event, duration, age: 0, seed: state.tick % scatter.length })
    }
    this.updateSprintDust(state, dt)
  }

  present(state: RunState, time: number, mobile: boolean, muzzle: MuzzlePose): void {
    this.time.value = time
    this.ribbon.visible = false
    this.slash.visible = false
    for (const batch of this.batches) batch.mesh.count = 0
    this.renderCrates(state)
    this.renderProjectiles(state, muzzle)
    this.renderWarning(state, mobile)
    this.renderSprintDust()
    this.renderExtraction(state, mobile)
    for (const burst of this.bursts) this.renderBurst(burst, state, mobile, muzzle)
    for (const batch of this.batches) batch.flush()
  }

  private glint(x: number, y: number, z: number, size: number, tint: string, alpha = 1) {
    this.sprites.place(x, y, z, size, size, 1).add(tint, 1.55, 1, alpha)
  }

  private updateSprintDust({ player, phase }: RunState, dt: number) {
    for (let i = this.dust.length - 1; i >= 0; --i) {
      const puff = this.dust[i]
      puff.age += dt
      if (puff.age >= 0.36) this.dust.splice(i, 1)
    }
    const speed = Math.hypot(player.vx, player.vz)
    if (phase === 'raid' && player.sprinting && speed > 0.1) {
      this.footClock -= dt
      if (dt > 0 && this.footClock <= 1e-8) {
        this.footClock += 0.15
        this.footSide *= -1
        const side = this.footSide
        this.dust.push({
          x: player.x + (side * 0.16 * player.vz - 0.32 * player.vx) / speed,
          z: player.z - (side * 0.16 * player.vx + 0.32 * player.vz) / speed,
          age: 0, side,
        })
      }
    } else this.footClock = 0
  }

  private renderSprintDust() {
    for (const { x, z, age, side } of this.dust) {
      const t = age / 0.36
      const size = 0.33 + 0.45 * easeOutCubic(t)
      const y = deckHeight(x, z) + 0.13 + age * 0.63
      this.sprites.place(x, y, z, size, size * 0.8, 1, 0, 0, side * (0.8 + age))
        .add('#ffda94', 1.4, 0, 0.7 * (1 - t))
      this.sprites.place(x + side * 0.17, y + 0.05, z, size * 0.55, size * 0.5, 1)
        .add('#fff5ce', 1.65, 0, 0.54 * (1 - t))
    }
  }

  private renderCrates({ crates, channel, player }: RunState) {
    const time = this.time.value
    for (const crate of crates) {
      if (crate.opened || Math.abs(crate.x - player.x) > 24 || Math.abs(crate.z - player.z) > 20) continue
      const { x, z, rarity } = crate
      const y = deckHeight(x, z)
      const color = RARITY_COLORS[rarity]
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.2 + x)
      const height = columnHeights[rarity]
      this.columns.place(x, y + 0.97, z, 0.145, height + 0.15 * pulse, 0.145)
        .add(color, 2.15, 0, 0.64)
      this.glint(x, y + 1.15 + 0.11 * pulse, z, 0.63, color, 0.82)
      if (channel?.crateId === crate.id) {
        const progress = clamp01(channel.elapsed / channel.duration)
        this.decals.place(x, y + 0.065, z, 2.5, 1, 2.5).add('#ffde4f', 2.2, mark.opening, 1, progress)
        this.glint(x + 1.08 * Math.sin(TAU * progress), y + 0.13,
          z - 1.08 * Math.cos(TAU * progress), 0.8, '#fff4a8')
      } else {
        this.decals.place(x, y + 0.045, z, 1.86, 1, 1.86, time * 0.34)
          .add(color, 1.75, mark.crate, 0.65 + 0.2 * pulse)
      }
    }
  }

  private renderProjectiles(state: RunState, muzzle: MuzzlePose) {
    for (const shot of state.projectiles) {
      const { x, z, vx, vz, chip } = shot
      const enemy = shot.owner === 'enemy'
      const yaw = Math.atan2(vx, vz)
      const weapon = shot.weapon ?? 'blaster'
      const spec = WEAPONS[weapon]
      const y = deckHeight(x, z) + (enemy ? 0.87 : spec.muzzleY)
      const trail = trails[enemy ? 'enemy' : weapon]
      const age = spec.life - shot.life
      const traveled = age * Math.hypot(vx, vz)
      const length = enemy ? trail.length : Math.min(trail.length, Math.max(0.1, traveled))
      const dx = Math.sin(yaw)
      const dz = Math.cos(yaw)
      const frost = !enemy && (chip === 'frost' || state.chips.includes('frost'))
      const color = enemy ? '#ff3036' : spec.accent
      const tip = frost ? '#98fdff' : trail.tip
      const coldCore = frost || weapon === 'rail_sniper'
      // The first stretch meets the posed barrel and then follows the simulated rail.
      const join = !enemy && weapon === muzzle.weapon
        ? (1 - smoothstep(0.035, 0.105, age)) * (1 - smoothstep(trail.length, trail.length + 0.55, traveled)) : 0
      const startX = THREE.MathUtils.lerp(x - dx * length, muzzle.position.x, join)
      const startY = THREE.MathUtils.lerp(y, muzzle.position.y, join)
      const startZ = THREE.MathUtils.lerp(z - dz * length, muzzle.position.z, join)
      const along = Math.hypot(x - startX, z - startZ)
      const railLength = Math.hypot(along, y - startY)
      const railYaw = Math.atan2(x - startX, z - startZ)
      const railPitch = -Math.atan2(y - startY, along)
      this.rails.place(startX, startY, startZ, trail.width, 1, railLength, railYaw, railPitch)
        .add(color, 2.25, coldCore ? 2 : 1)
      const radius = trail.width * 0.29
      this.cones.place(x - dx * 0.15, y, z - dz * 0.15, radius, radius, 0.29, yaw)
        .add(tip, 2.8)
      this.glint(x, y, z, trail.size, tip, 0.86)
      if (shot.weapon === 'rail_sniper') {
        this.glint(x - dx * length * 0.62, y, z - dz * length * 0.62, 0.56, '#98ffff', 0.82)
      }
      if (shot.weapon === 'volt_smg') {
        const spark = Math.sin(this.time.value * 56 + shot.id) * 0.16
        this.shards.place(x - dx * length * 0.6, y, z - dz * length * 0.6, 0.09, 0.12, 0.46,
          yaw + spark * 3.5, spark * 2.5).add('#79f9ff', 3)
      }
      if (frost) {
        for (let i = 1; i <= 4; i++) {
          const lag = i * 0.39
          const drift = Math.cos(shot.id + i + this.time.value * 16) * 0.14
          this.shards.place(x - dx * lag + dz * drift, y, z - dz * lag - dx * drift,
            0.16, 0.20, 0.27, yaw, i).add('#66efff', 2.4)
        }
      }
    }
  }

  private renderWarning({ telegraph, enemies, player }: RunState, mobile: boolean) {
    for (const enemy of enemies) {
      const { x, z, slow, telegraphLeft, telegraphFacing } = enemy
      const raiderBurst = enemy.kind === 'raider' && enemy.burstLeft === 3
      if (enemy.hp <= 0 || (!slow && !telegraphLeft && !raiderBurst)) continue
      if (Math.hypot(x - player.x, z - player.z) > (mobile ? 25 : 42)) continue
      const y = deckHeight(x, z)
      if (slow > 0) {
        const r = (enemy.kind === 'boss' ? 1.55 : 0.8) * (0.95 + 0.05 * Math.cos(8 * slow))
        this.rings.place(x, y + 0.046, z, r, 1, r).add('#69edff', 1.85)
      }
      if (raiderBurst) {
        const reach = 1.3 + 1.8 * clamp01(1 - enemy.attackCooldown / 0.36)
        const radius = 0.58 + 0.36 * Math.max(0, enemy.attackCooldown)
        this.rings.place(x, y + 0.056, z, radius, 1, radius).add('#ff4837', 1.55)
        this.rails.place(x, y + 0.15, z, 0.124, 1, reach, enemy.facing).add('#ff382f', 2.5, 0, 0.84)
      }
      if (telegraphLeft > 0) {
        const charge = clamp01(1 - telegraphLeft / ELITE_WARNING)
        const radius = 0.88 - 0.24 * charge
        this.rings.place(x, y + 0.056, z, radius, 1, radius).add('#ff4837', 1.55)
        const start = { x, y: y + 0.082, z }
        for (const offset of [-ELITE_SPREAD, 0, ELITE_SPREAD]) {
          const yaw = telegraphFacing + offset
          const end = { x: x + 11 * Math.sin(yaw), y: start.y, z: z + 11 * Math.cos(yaw) }
          const reach = 11 * (firstCameraObstacle(start, end, CONTAINERS) ?? 1)
          this.rails.place(x, start.y, z, offset === 0 ? 0.25 : 0.16, 1, reach, yaw)
            .add('#ff241f', 2.3 + charge, 0, 0.74 + 0.25 * charge)
        }
      }
    }
    if (!telegraph) return
    const { x, z, radius, angle, facing, duration, remaining, kind, points } = telegraph
    const progress = clamp01(1 - remaining / duration)
    const size = 2 * radius
    const pulse = 0.9 + 0.1 * Math.cos(this.time.value * 20)
    if (kind === 'sweep') {
      this.decals.place(x, deckHeight(x, z) + 0.072, z, size, 1, size, facing)
        .add('#ff172c', 1.42, mark.sweep, pulse, progress, angle)
    } else {
      for (const point of points) {
        this.decals.place(point.x, deckHeight(point.x, point.z) + 0.072, point.z, size, 1, size)
          .add('#ff1439', 1.5, mark.mortar, pulse, progress)
        if (remaining < 0.34) {
          const y = deckHeight(point.x, point.z) + 0.08 + 22 * remaining
          this.cones.place(point.x, y, point.z, 0.19, 0.19, 1.5, 0, -Math.PI / 2)
            .add('#ff5812', 3.4)
          this.glint(point.x, y, point.z, 0.95, '#ffcc4a')
        }
      }
    }
  }

  private renderExtraction({ extraction }: RunState, mobile: boolean) {
    if (!extraction?.active) return
    const pad = EXTRACT_PADS.find(candidate => candidate.id === extraction.padId)
    if (!pad) return
    const age = 8 - extraction.remaining
    const { x, z, radius } = pad
    const y = deckHeight(x, z)
    const { x: towerX, z: towerZ } = beaconPosition(pad)
    const top = deckHeight(towerX, towerZ) + 3.2
    const angle = -age * TAU * 0.3
    const dx = x + radius * Math.sin(angle) - towerX
    const dz = z + radius * Math.cos(angle) - towerZ
    const pulse = 0.8 + 0.2 * Math.cos(10 * age)
    const danger = extraction.remaining <= 3
    this.decals.place(x, y + 0.076, z, 2 * radius, 1, 2 * radius, Math.PI)
      .add(danger ? '#ff6843' : '#3affa8', 2.5, mark.radar, pulse, age * 0.3)
    this.rails.place(towerX, top, towerZ, 0.14, 1, Math.hypot(dx, dz, 3.1), Math.atan2(dx, dz),
      Math.atan2(3.1, Math.hypot(dx, dz))).add('#64ffda', 3.1, 0, 0.77)
    this.glint(towerX, top, towerZ, 1.9, '#b4ff9e', pulse)
    this.glint(towerX + dx, y + 0.12, towerZ + dz, 0.9, '#b6ffe1', pulse)
    // Start the plume on the pad side of the tower to clear the radar HUD.
    const count = mobile ? 21 : 33
    const smokeX = towerX - 1.1
    const smokeZ = towerZ + 0.5
    for (let i = 0; i < count; i++) {
      const t = (i / count + age * 0.53) % 1
      if (t > age * 0.53) continue
      const phase = i * 2.4 + t * 3.2
      const spread = 0.1 + 0.44 * t
      const size = 0.65 + 1.46 * t
      const tint = signalColors[Math.floor((age * 1.3 - t * 2.45 + 6) % 3)]
      const px = smokeX + Math.cos(phase) * spread + t * t * 1.1
      const pz = smokeZ + Math.sin(phase) * spread
      this.sprites.place(px, top + 4.3 * t, pz, size, size, 1, 0, 0, phase)
        .add(tint, 1.55, 0, 0.76 * (1 - smoothstep(0.48, 1, t)))
    }
    const travel = (age - 4.7) * 3.4
    this.decals.place(x + travel, y + 0.052, z + travel * 0.37 + 1.4, 7.5, 1, 7.5, 1.22)
      .add('#162945', 1, mark.helicopter, 0.46)
  }

  private renderBurst(burst: Burst, state: RunState, mobile: boolean, muzzle: MuzzlePose) {
    const { event, age, duration, seed } = burst
    const t = age / duration
    switch (event.type) {
      case 'shot': {
        const player = event.owner === 'player'
        const weapon = event.weapon ?? 'blaster'
        const spec = WEAPONS[weapon]
        const right = player ? spec.muzzleX : 0
        const reach = player ? spec.muzzleZ : 0.52
        const actorFacing = event.facing - (player ? spec.muzzleYaw : 0)
        const attached = player && weapon === muzzle.weapon
        const x = attached ? muzzle.position.x : event.x + reach * Math.sin(actorFacing) + right * Math.cos(actorFacing)
        const z = attached ? muzzle.position.z : event.z + reach * Math.cos(actorFacing) - right * Math.sin(actorFacing)
        const y = attached ? muzzle.position.y : deckHeight(x, z) + (player ? spec.muzzleY : 0.87)
        const facing = attached ? Math.atan2(muzzle.direction.x, muzzle.direction.z) : event.facing
        const pitch = attached ? -Math.asin(THREE.MathUtils.clamp(muzzle.direction.y, -1, 1)) : 0
        const size = (player ? 1 : 0.71) * (1 - t * t)
        const tint = player ? spec.accent : '#ff5037'
        if (weapon === 'shotgun') {
          this.cones.place(x, y, z, 0.39 * size, 0.32 * size, 1.21 * size, facing, pitch).add(tint, 4.1)
          for (const spread of [-0.66, -0.29, 0, 0.29, 0.66]) {
            this.cones.place(x, y, z, 0.15 * size, 0.16 * size, (1.48 - Math.abs(spread)) * size, facing + spread, pitch)
              .add('#ffab30', 3.9)
          }
          this.glint(x, y, z, 1.45 * size, '#ffe892')
        } else if (weapon === 'volt_smg') {
          this.cones.place(x, y, z, 0.13 * size, 0.14 * size, 0.78 * size, facing, pitch).add(tint, 3.2)
          const sin = Math.sin(facing)
          const cos = Math.cos(facing)
          for (const side of [-1, 1]) {
            this.shards.place(x + cos * side * 0.16, y + t * 0.24, z - sin * side * 0.16,
              0.12 * size, 0.16 * size, 0.58 * size, facing + side * 0.73, pitch - t).add('#55f5ff', 3.1)
          }
          this.glint(x, y, z, 0.83 * size, '#b4ffff')
        } else if (weapon === 'rail_sniper') {
          this.cones.place(x, y, z, 0.25 * size, 0.25 * size, 1.76 * size, facing, pitch).add(tint, 3.8)
          this.sprites.place(x, y, z, 2.22 * size, 0.76 * size, 1).add('#70ffff', 3, 1)
          this.glint(x, y, z, 1.62 * size, '#fff5a1')
        } else {
          this.cones.place(x, y, z, 0.24 * size, 0.24 * size, 0.92 * size, facing, pitch).add(tint, 3.8)
          for (const spread of [-0.59, 0.59]) {
            this.cones.place(x, y, z, 0.095 * size, 0.13 * size, 0.52 * size, facing + spread, pitch)
              .add('#ffef9c', 3.6)
          }
          this.glint(x, y, z, 0.95 * size, '#ffe59a')
        }
        break
      }
      case 'dodge': {
        for (let i = 0; i < 13; i++) {
          const delay = i / 13
          const puffAge = age - delay * 0.29
          if (puffAge < 0 || puffAge > 0.26) continue
          const side = (i % 2 ? 1 : -1) * (0.13 + puffAge * 1.45)
          const p = delay / Math.max(1 / 60, Math.min(1, age / 0.32))
          const x = event.x + (state.player.x - event.x) * p + side * Math.cos(event.facing)
          const z = event.z + (state.player.z - event.z) * p - side * Math.sin(event.facing)
          const size = 0.5 + puffAge * 1.3
          this.sprites.place(x, deckHeight(x, z) + 0.16 + puffAge, z, size, size, 1, 0, 0, i)
            .add('#fff0c6', 1.36, 0, 0.76 * (1 - puffAge / 0.26))
        }
        break
      }
      case 'loot_open':
        this.lootBurst(event, burst, mobile)
        break
      case 'boss_slam': {
        const attack = event.telegraph
        if (attack.kind === 'sweep' && t < 0.58) {
          // The kit arc starts on +X. Align its midpoint with the actual claw heading.
          const reach = attack.radius * (0.45 + 0.55 * easeOutCubic(t / 0.48))
          this.slash.visible = true
          this.slash.rotation.y = attack.facing + attack.angle / 2 - Math.PI / 2
          this.slash.position.set(attack.x, deckHeight(attack.x, attack.z) + 0.52, attack.z)
          this.slash.scale.set(reach, 1.45, reach)
          this.slash.material.uniforms.uTime.value = age
          this.slash.material.uniforms.uOpacity.value = 1 - smoothstep(0.18, 0.58, t)
          this.slash.material.uniforms.uDissolve.value = 0.62 * t
        }
        const targets = attack.kind === 'mortar' ? attack.points : [attack]
        for (const target of targets) {
          const r = attack.radius * easeOutCubic(t) + 0.5
          this.decals.place(target.x, deckHeight(target.x, target.z) + 0.09, target.z, r * 2, 1, r * 2)
            .add('#ff9d22', 3.8, mark.shock, 1 - t)
          this.impact(target, t, seed, '#ff7c1c', 0, 2.4, true)
        }
        break
      }
      case 'enemy_hit':
        this.impact(event, t, seed, '#ffc323', event.facing, event.critical ? 1.5 : 1, false)
        break
      case 'player_hit':
        this.impact(event, t, seed, '#ff5738', 0, 0.87, true, { size: 0.55, alpha: 0.65 })
        break
      case 'armor_break':
        this.impact(event, t, seed, '#4de8ff', 0, 1.44, true)
        break
      case 'player_armor_break':
        this.impact(event, t, seed, '#49f3ff', 0, 1.30, true, { size: 0.92, alpha: 0.87 }, 0.60)
        break
      case 'enemy_ko':
        this.impact(event, t, seed, '#ffa240', 0, event.kind === 'boss' ? 3.1 : 1.36, true)
        break
    }
  }

  private impact(origin: Vec2, t: number, seed: number, tint: string, facing: number,
                 scale: number, radial: boolean, flash?: { size: number; alpha: number }, heightAboveDeck = 0.87) {
    const height = deckHeight(origin.x, origin.z) + heightAboveDeck
    const spread = easeOutCubic(t)
    const size = (1 - t) * scale
    this.glint(origin.x, height, origin.z, (flash?.size ?? 0.85) * size, tint, flash?.alpha)
    for (let i = 0; i < (radial ? 18 : 10); i++) {
      const shard = scatter[(seed + i) % scatter.length]
      const yaw = facing + (shard.turn - 0.5) * (radial ? TAU : 2.55)
      const r = 0.18 + spread * scale * shard.speed
      const x = origin.x + r * Math.sin(yaw)
      const z = origin.z + r * Math.cos(yaw)
      const y = height + spread * shard.height * scale - t * t * 1.13
      if (y < 0.04) continue
      this.shards.place(x, y, z, 0.29 * size, 0.56 * size, 0.72 * size, yaw,
        0.8 * t - shard.height, shard.twist + t * 4)
        .add(i % 3 === 0 ? '#fffacf' : tint, 2.45)
    }
  }

  private lootBurst(event: Extract<SimEvent, { type: 'loot_open' }>, burst: Burst, mobile: boolean) {
    const { age, duration, seed } = burst
    const { x, z, item } = event
    const jackpot = item.rarity === 'legendary'
    const tint = RARITY_COLORS[item.rarity]
    const y = deckHeight(x, z)
    const rise = 0.16 + 0.84 * easeOutExpo(age / 0.19)
    const fade = 1 - smoothstep(0.52, duration, age)
    const height = (jackpot ? 7.4 : 3.8) * rise
    const width = (jackpot ? 0.75 : 0.4) * fade
    this.columns.place(x, y + 0.21, z, width, height, width, age * 3).add(tint, 4.2, 0, fade)
    this.columns.place(x, y + 0.22, z, width * 0.31, height * 1.14, width * 0.31)
      .add('#fff9d2', 3.5, 0, fade)
    this.glint(x, y + 0.82, z, (jackpot ? 1.65 : 1.15) * fade, '#fff4c1')
    if (jackpot) {
      this.ribbon.visible = true
      this.ribbon.position.set(x, y + 0.15, z)
      this.ribbon.rotation.y = age * 6
      this.ribbon.scale.set(fade, height * 0.72, fade)
      this.ribbon.material.uniforms.uTime.value = age
      this.ribbon.material.uniforms.uOpacity.value = fade
      this.ribbon.material.uniforms.uDissolve.value = 0.48 * (1 - fade)
    }
    if (age < 0.48) {
      const radius = 0.56 + 2.55 * easeOutCubic(age / 0.48)
      this.decals.place(x, y + 0.058, z, radius * 2, 1, radius * 2)
        .add(tint, 3.9, mark.shock, 1 - age / 0.48)
    }
    const count = jackpot ? (mobile ? 24 : 38) : 12
    for (let i = 0; i < count; i++) {
      const coin = scatter[(seed + i) % scatter.length]
      const flight = age - i * 0.006
      if (flight < 0) continue
      const theta = coin.turn * TAU
      const r = 0.35 + flight * coin.speed * 2.3
      const cx = x + r * Math.cos(theta)
      const cz = z + r * Math.sin(theta)
      const cy = y + 0.96 + flight * (4.1 + 5.2 * coin.height - 9.9 * flight)
      if (cy < y + 0.13) continue
      const size = (jackpot ? 0.14 : 0.095) * (0.85 + 0.4 * coin.speed)
      this.coins.place(cx, cy, cz, size, size, size, theta, coin.twist + 9.2 * flight, 4 * flight)
        .add('#ffb51c', 1.6)
      if (i % 3 === 0) this.glint(cx, cy + 0.09, cz, 0.62, '#fff8b2', 0.88)
    }
  }
}
