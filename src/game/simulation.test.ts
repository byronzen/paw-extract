import { describe, expect, it } from 'vitest'
import { cameraRelativeMove, clampPitch, clipCameraArm, firstCameraObstacle, lerpAngle } from './cameraMath'
import { BLASTER_MUZZLE, DT, ELITE_SPREAD, ELITE_WARNING, enemyRadius, lastStandFloor, mitigateDamage } from './combat'
import { BIG_GOLD, rollLoot } from './loot'
import { beaconPosition, blocked, CONTAINERS, CRATES, distance, ENEMY_LIMIT, EXTRACT_PADS, SPAWNS, START } from './map'
import { mulberry32 } from './rng'
import { Simulation } from './simulation'
import { calculateWeaponStats, GOLDEN_WEAPON_POOL, WEAPON_IDS, WEAPONS } from './weapons'
import type { WeaponId } from './weapons'
import type { EnemyKind, Profile, SimInput, TacticalChipId } from './types'
import {
  calculateStats, createProfile, deserializeProfile, serializeProfile, TRACKS, upgradeCost,
} from './upgrades'

const seedGenerator = mulberry32(20261214)
const seeds = Array.from({ length: 6 }, () => Math.floor(seedGenerator() * 2 ** 32))

function raid(seed: number, profile: Profile = createProfile()) {
  const sim = new Simulation(profile)
  sim.startRaid(seed)
  return sim
}

function advance(sim: Simulation, frames: number, input: SimInput = {}) {
  for (let i = 0; i < frames; i++) sim.step(input)
}

function duel(seed: number, kind: EnemyKind) {
  const profile = createProfile()
  if (kind === 'boss') profile.upgrades.armor = 5
  const sim = raid(seed, profile)
  const target = sim.state.enemies.find(enemy => enemy.kind === kind)!
  sim.state.enemies = [target]
  if (kind === 'boss') {
    sim.state.player.x = target.x
    sim.state.player.z = target.z + 6.5
  } else {
    target.x = sim.state.player.x - BLASTER_MUZZLE.x
    target.z = sim.state.player.z - 3.5
  }
  return { sim, target }
}

describe.each(seeds)('seed %i', seed => {
  it('kills a passive player with actual bursts and records the nearest beacon', () => {
    const sim = raid(seed)
    advance(sim, 60 * 45)
    const events = sim.drainEvents()
    const nearest = Math.min(...EXTRACT_PADS.map(pad => distance(START, beaconPosition(pad))))
    expect(events.filter(e => e.type === 'shot' && e.owner === 'enemy').length).toBeGreaterThan(3)
    expect(events.some(e => e.type === 'player_hit')).toBe(true)
    expect(sim.state.player.hp).toBe(0)
    expect(sim.state.phase).toBe('defeat')
    expect(sim.state.nearMiss).toEqual({
      secondsRemaining: null, distanceToBeacon: nearest, lostValue: 0, securedValue: 0,
    })
  })

  it.each(['raider', 'elite', 'boss'] as EnemyKind[])('hits and eliminates a %s through live fire', kind => {
    const { sim, target } = duel(seed, kind)
    if (kind === 'boss') {
      sim.profile.upgrades.weapon = 5
      sim.state.chips.push('lifesteal', 'twin_fire')
    }
    for (let i = 0; i < 1800 && sim.state.enemies.length; i++) {
      // Clear the two second-stage flankers after the crab falls.
      sim.step({ fire: true, aimX: target.x, aimZ: target.z, autoAim: target.hp === 0 })
    }
    const events = sim.drainEvents()
    expect(events.some(e => e.type === 'enemy_hit' && e.enemyId === target.id)).toBe(true)
    expect(events.some(e => e.type === 'enemy_ko' && e.kind === kind)).toBe(true)
    expect(sim.state.player.hp).toBeGreaterThan(0)
    expect(sim.state.enemies).toHaveLength(0)
    if (kind !== 'raider') {
      expect(events.filter(e => e.type === 'armor_break' && e.enemyId === target.id)).toHaveLength(1)
    }
    if (kind === 'elite') {
      advance(sim, 36)
      expect(sim.state.phase).toBe('chip_select')
      expect(new Set(sim.state.chipChoices).size).toBe(3)
      const selected = sim.state.chipChoices[1]
      expect(sim.chooseChip(selected)).toBe(true)
      expect(sim.state.chips).toEqual([selected])
      expect(sim.state.phase).toBe('raid')
    }
    if (kind === 'boss') {
      expect(events.some(e => e.type === 'boss_slam' && e.telegraph.kind === 'sweep')).toBe(true)
      expect(events.some(e => e.type === 'boss_slam' && e.telegraph.points.length === 3)).toBe(true)
      const crate = sim.state.crates.find(c => c.guardedBy)!
      sim.state.player.x = crate.x
      sim.state.player.z = crate.z
      advance(sim, 72, { interact: true })
      expect(sim.state.safebox).toEqual(BIG_GOLD.mithril_compass)
    }
  })

  it('requires a continuous 72-tick channel and protects the most valuable item', () => {
    const sim = raid(seed)
    advance(sim, 60, { interact: true })
    sim.step()
    expect(sim.state.channel).toBeNull()
    advance(sim, 71, { interact: true })
    expect(sim.state.crates[0].opened).toBe(false)
    expect(sim.state.safebox).toBeNull()
    sim.step({ interact: true })
    expect(sim.state.crates[0].opened).toBe(true)
    const first = sim.state.safebox
    expect(first?.rarity).toBe('common')
    sim.addLoot(BIG_GOLD.harbor_crown)
    sim.addLoot(BIG_GOLD.golden_lucky_cat)
    sim.addLoot(BIG_GOLD.mithril_compass)
    expect(sim.state.backpack).toEqual([first, BIG_GOLD.golden_lucky_cat, BIG_GOLD.harbor_crown])
    expect(sim.state.safebox).toEqual(BIG_GOLD.mithril_compass)
  })

  it('offers 3 distinct chips for opening a high-tier safe and pauses simulation', () => {
    const sim = raid(seed)
    const crate = sim.state.crates.find(c => c.id === 'vault-gold')!
    sim.state.player.x = crate.x
    sim.state.player.z = crate.z
    advance(sim, 72, { interact: true })
    expect(sim.state.safebox?.bigGoldId).toBeDefined()
    advance(sim, 36)
    expect(sim.state.phase).toBe('chip_select')
    expect(new Set(sim.state.chipChoices).size).toBe(3)
    const frozen = structuredClone(sim.state)
    advance(sim, 120, { moveX: 1, fire: true })
    expect(sim.state).toEqual(frozen)
  })

  it('pays the safe item once and reports exact lost value and seconds on defeat', () => {
    const sim = raid(seed)
    const { player } = sim.state
    const pad = EXTRACT_PADS[0]
    player.x = pad.x
    player.z = pad.z
    player.hp = 1
    player.shield = 0
    sim.addLoot(BIG_GOLD.captain_helm)
    sim.addLoot(BIG_GOLD.harbor_crown)
    sim.addLoot(BIG_GOLD.golden_lucky_cat)
    const before = sim.profile.gold
    sim.step({ interact: true })
    advance(sim, 480)
    expect(sim.state.phase).toBe('defeat')
    expect(sim.state.nearMiss?.secondsRemaining).toBeCloseTo(8 - sim.state.tick / 60, 8)
    expect(sim.state.nearMiss?.lostValue).toBe(5700)
    expect(sim.state.nearMiss?.securedValue).toBe(4000)
    expect(sim.state.backpack).toHaveLength(0)
    expect(sim.profile.gold - before).toBe(4000)
    expect(sim.profile.codex).toEqual(['captain_helm'])
    sim.startRaid(seed)
    expect(sim.state.phase).toBe('raid')
    expect(sim.state.nearMiss).toBeNull()
    expect(sim.state.safebox).toBeNull()
    expect(sim.profile.gold - before).toBe(4000)
  })

  it.each(EXTRACT_PADS)('holds $id for exactly 480 ticks and settles the complete haul', pad => {
    const profile = createProfile()
    profile.upgrades.armor = 5
    const sim = raid(seed, profile)
    sim.state.player.x = pad.x
    sim.state.player.z = pad.z
    sim.addLoot(BIG_GOLD.mithril_compass)
    sim.addLoot(BIG_GOLD.golden_lucky_cat)
    const before = sim.profile.gold
    const initialCount = sim.state.enemies.length
    sim.step({ interact: true })
    expect(sim.state.enemies.length).toBeGreaterThan(initialCount)
    for (let tick = 0; tick < 478; tick++) {
      sim.step({ fire: true, autoAim: true })
      if (sim.state.phase === 'chip_select') expect(sim.chooseChip(sim.state.chipChoices[0])).toBe(true)
    }
    expect(sim.state.phase).toBe('raid')
    expect(sim.state.extraction?.remaining).toBeCloseTo(1 / 60)
    sim.step()
    expect(sim.state.phase).toBe('victory')
    expect(sim.state.result?.multiplier).toBe(1.5)
    expect(sim.profile.gold - before).toBe(7500 * 1.5)
    expect(sim.profile.codex).toEqual(['mithril_compass', 'golden_lucky_cat'])
  })
})

describe('weapon balance and armor', () => {
  it('reduces damage by effective defense with a two-point minimum', () => {
    expect(mitigateDamage(100, 45)).toBeCloseTo(100 / 1.45)
    expect(mitigateDamage(100, 90)).toBeCloseTo(100 / 1.90)
    expect(mitigateDamage(100, 145)).toBeCloseTo(100 / 2.45)
    expect(mitigateDamage(46, 145, 0.25)).toBeCloseTo(46 / (1 + 1.45 * 0.75))
    expect(mitigateDamage(46, 145, 1.1)).toBe(46)
    expect(mitigateDamage(1, 145)).toBe(2)
  })

  it.each([
    ['blaster', 'two_handed', 15.5, 4.8, 0.14, 0.08, 0],
    ['shotgun', 'two_handed', 10, 1.45, 0.13, 0.07, 0],
    ['volt_smg', 'one_handed', 8.8, 9.8, 0.14, 0.08, 0],
    ['rail_sniper', 'two_handed', 46, 1.5, 0.15, 0.07, 0.25],
  ] as const)('keeps a raider alive through a full rank-zero critical volley from %s',
    (id, gripStyle, damage, fireRate, damagePerRank, fireRatePerRank, armorPen) => {
      const spec = calculateWeaponStats(id, 0)
      expect(spec).toMatchObject({ gripStyle, damage, fireRate, damagePerRank, fireRatePerRank, armorPen })
      const { sim, target } = duel(4, 'raider')
      const { player } = sim.state
      sim.state.weapons = [...WEAPON_IDS]
      Object.assign(target, { x: player.x + 1.6, z: player.z - 2.1, stun: 1 })
      sim.step({ switchWeapon: id, fire: true, aimX: target.x, aimZ: target.z })
      expect(sim.state.projectiles).toHaveLength(id === 'shotgun' ? 5 : 1)
      const shot = sim.drainEvents().find(event => event.type === 'shot')!
      expect(shot.facing).toBeCloseTo(player.facing + spec.muzzleYaw, 8)
      const sin = Math.sin(player.facing)
      const cos = Math.cos(player.facing)
      const x = player.x + spec.muzzleZ * sin + spec.muzzleX * cos
      const z = player.z + spec.muzzleZ * cos - spec.muzzleX * sin
      expect((target.x - x) * Math.cos(shot.facing) - (target.z - z) * Math.sin(shot.facing)).toBeCloseTo(0, 8)
      for (const pellet of sim.state.projectiles) {
        expect(pellet.x - pellet.vx * DT).toBeCloseTo(x, 8)
        expect(pellet.z - pellet.vz * DT).toBeCloseTo(z, 8)
        expect(pellet.armorPen).toBe(armorPen)
        pellet.critChance = 1
      }
      advance(sim, 10)
      const hits = sim.drainEvents().filter(event => event.type === 'enemy_hit')
      expect(hits).toHaveLength(spec.pellets)
      const perHit = damage * 1.65 * 100 / (100 + 45 * (1 - armorPen))
      for (const hit of hits) {
        expect(hit.critical).toBe(true)
        expect(hit.damage).toBeCloseTo(perHit, 8)
      }
      expect(target.hp).toBeCloseTo(165 - spec.pellets * perHit, 8)
      expect(target.hp).toBeGreaterThan(0)
    })

  it('checks the launch segment for point-blank contact and cover', () => {
    const { sim, target } = duel(35, 'raider')
    const { player } = sim.state
    sim.state.weapons.push('rail_sniper')
    Object.assign(target, { x: player.x, z: player.z - 0.54, stun: 2 })
    sim.step({ switchWeapon: 'rail_sniper', fire: true })
    expect(sim.state.projectiles[0].hitIds).toEqual([target.id])
    advance(sim, 5)
    expect(sim.drainEvents().filter(event => event.type === 'enemy_hit')).toHaveLength(1)
    const wall = CONTAINERS[1]
    Object.assign(player, { x: wall.x, z: wall.z + wall.depth / 2 + 0.5, fireCooldown: 0 })
    sim.state.projectiles = []
    sim.step({ fire: true })
    expect(sim.state.projectiles).toHaveLength(0)
  })

  it('interrupts the crab telegraph on armor break and stuns it for 39 ticks', () => {
    const { sim, target } = duel(11, 'boss')
    Object.assign(target, { shield: 1, attackCooldown: 0 })
    sim.step({ autoAim: true, fire: true })
    expect(sim.state.telegraph?.enemyId).toBe(target.id)
    for (let i = 0; i < 16 && target.shield; i++) sim.step()
    expect(target.shield).toBe(0)
    expect(target.stun).toBe(0.65)
    expect(sim.state.telegraph).toBeNull()
    const events = sim.drainEvents()
    expect(events.filter(event => event.type === 'armor_break')).toHaveLength(1)
    const hit = events.find(event => event.type === 'enemy_hit')!
    expect(target.hp).toBeCloseTo(1800 - (hit.damage - 1))
    advance(sim, 38)
    expect(target.stun).toBeCloseTo(DT)
    sim.step()
    expect(target.stun).toBe(0)
    expect(sim.drainEvents().some(event => event.type === 'boss_slam')).toBe(false)
  })
})

describe('player armor and last stand', () => {
  function incoming(sim: Simulation, damage: number, count = 1) {
    const { player, projectiles } = sim.state
    for (let i = 0; i < count; i++) {
      projectiles.push({
        id: i + 1, x: player.x, z: player.z, vx: 0, vz: 0, owner: 'enemy', damage, life: 1, hitIds: [],
      })
    }
    sim.step()
  }

  it.each(['raider', 'elite'] as const)('breaks the base shield in one live %s burst', kind => {
    const { sim, target } = duel(4, kind)
    const { player } = sim.state
    expect(player).toMatchObject({ shield: 12, maxShield: 12, hp: 120 })
    target.attackCooldown = 0
    advance(sim, 60)
    const events = sim.drainEvents()
    expect(events.filter(event => event.type === 'shot' && event.owner === 'enemy')).toHaveLength(3)
    expect(events.filter(event => event.type === 'player_armor_break')).toHaveLength(1)
    expect(events).toContainEqual(expect.objectContaining({
      type: 'combat_report', warning: 'player_armor_break', message: '护盾破防 · 速寻掩体翻滚！',
    }))
    expect(player.shield).toBe(0)
    expect(player.hp).toBeCloseTo(kind === 'raider' ? 117 : 120 - 4 - 8 * 0.35)
  })

  it('caps the first overflow and attenuates subsequent hits for 0.22 seconds without guarding shield damage', () => {
    const sim = raid(18)
    sim.state.enemies = []
    const { player } = sim.state
    incoming(sim, 12)
    expect(player).toMatchObject({ shield: 0, hp: 120, hurtGuard: 0 })
    incoming(sim, 999)
    expect(player.hp).toBe(120 - 42)
    expect(player.hurtGuard).toBe(0.22)
    incoming(sim, 999, 2)
    expect(player.hp).toBeCloseTo(120 - 42 - 2 * 42 * 0.35)
    advance(sim, 13)
    expect(player.hurtGuard).toBeGreaterThan(0)
    sim.step()
    expect(player.hurtGuard).toBe(0)
    expect(sim.drainEvents().filter(event => event.type === 'player_armor_break')).toHaveLength(1)
  })

  it.each([0, 5])('keeps exactly 10%% on a lethal hit at armor rank %i, then settles after 81 ticks', armor => {
    const profile = createProfile()
    profile.upgrades.armor = armor
    const sim = raid(14, profile)
    sim.state.enemies = []
    sim.addLoot(BIG_GOLD.captain_helm)
    const { player } = sim.state
    const floorHp = armor === 0 ? 12 : 25
    expect(lastStandFloor(player.maxHp)).toBe(floorHp)
    player.hp = floorHp + 1
    incoming(sim, 999)
    expect(player).toMatchObject({ hp: floorHp, shield: 0, lastStand: 1.35, lastStandCooldown: 12 })
    const events = sim.drainEvents()
    expect(events.filter(event => event.type === 'player_armor_break')).toHaveLength(1)
    expect(events.filter(event => event.type === 'player_last_stand')).toHaveLength(1)
    expect(events).toContainEqual(expect.objectContaining({
      type: 'combat_report', warning: 'player_last_stand', message: '险境保底 · 保留 10% 残血，速翻滚脱战！',
    }))
    player.shield = 1
    advance(sim, 79)
    incoming(sim, 999, 4)
    expect(player.lastStand).toBeCloseTo(DT)
    expect(player.hp).toBe(floorHp)
    expect(player.shield).toBe(1)
    expect(sim.drainEvents()).toHaveLength(0)
    incoming(sim, 999)
    expect(player.lastStand).toBe(0)
    expect(player.hp).toBe(0)
    expect(sim.state.phase).toBe('defeat')
    expect(sim.state.nearMiss?.securedValue).toBe(4000)
    expect(sim.state.safebox).toEqual(BIG_GOLD.captain_helm)
  })

  it('locks the floor once under same-frame focus fire and rearms only after recovery and cooldown', () => {
    const sim = raid(18)
    sim.state.enemies = []
    const { player } = sim.state
    incoming(sim, 999, 12)
    expect(player).toMatchObject({ hp: 12, lastStand: 1.35, lastStandReady: false })
    expect(sim.drainEvents().filter(event => event.type === 'player_last_stand')).toHaveLength(1)
    player.hp = 37
    advance(sim, 719)
    expect(player.lastStandCooldown).toBeCloseTo(DT)
    expect(player.lastStandReady).toBe(false)
    player.hp = 36
    sim.step()
    expect(player.lastStandCooldown).toBe(0)
    expect(player.lastStandReady).toBe(false)
    player.hp = 37
    sim.step()
    expect(player.lastStandReady).toBe(true)
    incoming(sim, 25)
    expect(player).toMatchObject({ hp: 12, lastStand: 1.35, lastStandCooldown: 12 })
  })
})

describe('chip effects', () => {
  function equipped(chip: TacticalChipId) {
    const setup = duel(0, 'raider')
    setup.sim.state.chips.push(chip)
    return setup
  }

  it('accelerates a piercer 20% and hits only two distinct targets', () => {
    const { sim, target } = equipped('pierce')
    sim.state.enemies.push(
      { ...target, id: 'second', z: target.z - 1.2 },
      { ...target, id: 'third', z: target.z - 2.4 },
    )
    sim.step({ fire: true })
    const { vx, vz } = sim.state.projectiles[0]
    expect(Math.hypot(vx, vz)).toBeCloseTo(28 * 1.2)
    advance(sim, 15)
    const hit = sim.drainEvents().filter(event => event.type === 'enemy_hit')
    expect(hit.map(event => event.enemyId)).toEqual([target.id, 'second'])
  })

  it('chills a moving raider by 38% for 2.2 seconds', () => {
    const { sim, target } = equipped('frost')
    sim.step({ fire: true })
    for (let frame = 0; frame < 16 && !target.slow; frame++) sim.step()
    expect(target.slow).toBe(2.2)
    advance(sim, 36)
    expect(Math.hypot(target.vx, target.vz)).toBeCloseTo(1.1 * 0.62, 2)
    advance(sim, 96)
    expect(target.slow).toBeCloseTo(0)
  })

  it('curves only toward a nearby target', () => {
    const { sim, target } = equipped('homing')
    target.x += 1.1
    target.z -= 3
    sim.state.player.facing = Math.PI - WEAPONS.blaster.muzzleYaw
    sim.step({ fire: true })
    expect(sim.state.projectiles[0].vx).toBeCloseTo(0)
    advance(sim, 3)
    expect(sim.state.projectiles[0].vx).toBeGreaterThan(0)
    advance(sim, 12)
    expect(target.hp).toBeLessThan(target.maxHp)
  })

  it('heals 5 on hit and adds 18 on knockout', () => {
    const { sim, target } = equipped('lifesteal')
    sim.state.player.hp = 40
    sim.step({ fire: true, autoAim: true })
    advance(sim, 12)
    expect(sim.state.player.hp).toBe(45)
    target.hp = 1
    sim.step({ fire: true, autoAim: true })
    advance(sim, 11)
    expect(target.hp).toBe(0)
    expect(sim.state.player.hp).toBe(68)
  })

  it('launches parallel twin rounds at 122% base fire rate', () => {
    const { sim } = equipped('twin_fire')
    sim.step({ fire: true })
    const [a, b] = sim.state.projectiles
    expect(a.x).not.toBe(b.x)
    expect(a.vx).toBeCloseTo(b.vx)
    expect(a.vz).toBeCloseTo(b.vz)
    expect(sim.state.player.fireCooldown).toBeCloseTo(1 / (4.8 * 1.22))
    advance(sim, 11, { fire: true })
    expect(sim.drainEvents().filter(e => e.type === 'shot' && e.owner === 'player')).toHaveLength(4)
  })
})

describe('raid invariants', () => {
  it('selects the nearer east gold safe and waits for a fresh press before extracting in the overlap', () => {
    const sim = raid(25)
    sim.state.enemies = []
    Object.assign(sim.state.player, { x: 22.9, z: 10.1 })
    expect(sim.getInteraction()?.id).toBe('dock-east-gold')
    advance(sim, 80, { interact: true })
    expect(sim.state.safebox?.bigGoldId).toBeDefined()
    expect(sim.state.extraction).toBeNull()
    expect(sim.drainEvents().filter(event => event.type === 'loot_open')).toHaveLength(1)
    sim.step()
    expect(sim.getInteraction()?.id).toBe('extract_east')
    sim.step({ interact: true })
    expect(sim.state.extraction?.padId).toBe('extract_east')
    expect(sim.drainEvents().filter(event => event.type === 'extract_start')).toHaveLength(1)
  })

  it('does not start a crate channel while the initial east extraction press stays held', () => {
    const sim = raid(25)
    Object.assign(sim.state.player, { x: 26, z: 7 })
    sim.step({ interact: true })
    expect(sim.state.extraction?.padId).toBe('extract_east')
    sim.state.enemies = []
    Object.assign(sim.state.player, { x: 22.9, z: 10.1 })
    advance(sim, 80, { interact: true })
    expect(sim.state.channel).toBeNull()
    expect(sim.drainEvents().some(event => event.type === 'crate_channel')).toBe(false)
    sim.step()
    advance(sim, 72, { interact: true })
    expect(sim.state.safebox?.bigGoldId).toBeDefined()
    expect(sim.state.extraction?.active).toBe(true)
  })

  it('limits active reinforcements across repeated calls at a missed pad', () => {
    const sim = raid(12)
    const pad = EXTRACT_PADS[0]
    const initial = sim.state.enemies.length
    for (let call = 0; call < 4; call++) {
      Object.assign(sim.state.player, { x: pad.x, z: pad.z })
      sim.step({ interact: true })
      expect(sim.state.extraction?.active).toBe(true)
      expect(sim.state.enemies.length).toBeLessThanOrEqual(initial + 4)
      Object.assign(sim.state.player, { x: -32, z: 29 })
      advance(sim, 479)
      expect(sim.state.phase).toBe('raid')
      expect(sim.state.extraction).toBeNull()
    }
  })

  it('expires an out-of-circle countdown and requires another full hold', () => {
    const sim = raid(12)
    const pad = EXTRACT_PADS[0]
    sim.state.player.x = pad.x
    sim.state.player.z = pad.z
    sim.step({ interact: true })
    sim.state.enemies = []
    sim.state.player.x += pad.radius + 0.1
    advance(sim, 479)
    expect(sim.state.phase).toBe('raid')
    expect(sim.state.extraction).toBeNull()
    sim.state.player.x -= 0.2
    sim.step()
    expect(sim.state.phase).toBe('raid')
    expect(sim.getInteraction()?.type).toBe('extract')
    sim.step({ interact: true })
    sim.state.enemies = []
    advance(sim, 478)
    expect(sim.state.phase).toBe('raid')
    sim.step()
    expect(sim.state.phase).toBe('victory')
  })

  it('blocks the crab safe before a kill and dodges a live sweep during a roll', () => {
    const { sim, target } = duel(74, 'boss')
    const crate = sim.state.crates.find(c => c.guardedBy)!
    sim.state.player.x = crate.x
    sim.state.player.z = crate.z
    expect(sim.getInteraction()?.locked).toBe(true)
    advance(sim, 72, { interact: true })
    expect(crate.opened).toBe(false)
    expect(sim.state.telegraph?.angle).toBeCloseTo(65 * Math.PI / 180)
    expect(target.hp).toBe(target.maxHp)
    const attack = sim.state.telegraph!
    const shield = sim.state.player.shield
    advance(sim, Math.ceil(attack.remaining * 60 - 1e-8) - 1)
    sim.step({ roll: true })
    expect(sim.state.player.shield).toBe(shield)
    expect(sim.state.player.roll).toBe(0.32)
    advance(sim, 20)
    expect(sim.state.player.roll).toBe(0)
  })

  it('slides against container faces and blocks sight across them', () => {
    const sim = raid(1)
    const box = CONTAINERS[1]
    const p = sim.state.player
    p.x = box.x
    p.z = box.z + box.depth / 2 + 0.5
    advance(sim, 20, { moveX: 1, moveZ: -1 })
    expect(p.x).toBeGreaterThan(box.x + 0.9)
    expect(p.z).toBeCloseTo(box.z + box.depth / 2 + 0.48)
    expect(blocked(p, { x: p.x, z: box.z - 3 })).toBe(true)
  })

  it('keeps the seven most valuable pieces on overflow and preserves rarity price bands', () => {
    const sim = raid(77)
    const rng = mulberry32(99)
    const bands = { common: [150, 300], rare: [450, 750], epic: [950, 1400], legendary: [2500, 5000] }
    const items = CRATES.map(c => rollLoot(c, rng))
    for (const item of items) {
      const [min, max] = bands[item.rarity]
      expect(item.value).toBeGreaterThanOrEqual(min)
      expect(item.value).toBeLessThanOrEqual(max)
      sim.addLoot(item)
    }
    const top = items.map(i => i.value).sort((a, b) => b - a).slice(0, 7)
    expect(sim.state.safebox?.value).toBe(top[0])
    expect(sim.state.backpack.map(i => i.value).sort((a, b) => b - a)).toEqual(top.slice(1))
  })

  it('replays identical inputs and events on an identical seed', () => {
    const a = raid(14)
    const b = raid(14)
    for (let i = 0; i < 320; i++) {
      const input = { moveX: Math.cos(i / 60), fire: true, autoAim: true, roll: i === 190 }
      a.step(input)
      b.step(input)
    }
    expect(a.state).toEqual(b.state)
    expect(a.drainEvents()).toEqual(b.drainEvents())
  })
})

describe('workshop', () => {
  it('migrates a four-track profile and persists independent levels on all seven tracks', () => {
    const legacy = { gold: 3210, upgrades: { weapon: 2, pack: 3, armor: 1, agility: 5 }, codex: ['harbor_crown'] }
    const saved = deserializeProfile(JSON.stringify(legacy))
    expect(TRACKS).toEqual(['weapon', 'shotgun', 'volt_smg', 'rail_sniper', 'pack', 'armor', 'agility'])
    expect(saved).toEqual({
      ...legacy, upgrades: { ...legacy.upgrades, shotgun: 0, volt_smg: 0, rail_sniper: 0 },
    })
    Object.assign(saved.upgrades, { shotgun: 4, volt_smg: 1, rail_sniper: 3 })
    expect(deserializeProfile(serializeProfile(saved))).toEqual(saved)
    expect(calculateWeaponStats('blaster', 2).damage).toBeCloseTo(calculateStats(saved.upgrades).damage)
    expect(calculateWeaponStats('shotgun', 4).pellets).toBe(6)
    expect(calculateWeaponStats('shotgun', 4).spread).toBeCloseTo(0.28 * 0.84)
    expect(calculateWeaponStats('volt_smg', 1).fireRate).toBeCloseTo(9.8 * 1.08)
    expect(calculateWeaponStats('rail_sniper', 3).critChance).toBeCloseTo(0.37)
  })

  it('charges each rank exactly once and persists all tracks and discoveries', () => {
    const profile = createProfile()
    profile.gold = 100000
    profile.codex.push('captain_helm')
    const sim = new Simulation(profile)
    sim.goToDock('workshop')
    for (const id of TRACKS) {
      for (let rank = 0; rank < 5; rank++) {
        const before = sim.profile.gold
        expect(sim.purchaseUpgrade(id)).toBe(true)
        expect(sim.profile.gold).toBe(before - upgradeCost(id, rank))
        expect(sim.profile.upgrades[id]).toBe(rank + 1)
      }
      expect(sim.purchaseUpgrade(id)).toBe(false)
    }
    const saved = deserializeProfile(serializeProfile(sim.profile))
    expect(saved).toEqual(sim.profile)
    const stats = calculateStats(saved.upgrades)
    expect(stats).toMatchObject({ capacity: 11, maxHp: 245, maxShield: 32 })
    expect(stats.damage).toBeCloseTo(26.35)
    expect(stats.fireRate).toBeCloseTo(6.72)
    expect(stats.rollCooldown).toBeCloseTo(0.96)
    expect(stats.openTime).toBeCloseTo(0.36)
    expect(stats.sellMultiplier).toBeCloseTo(1.6)
    const upgraded = raid(1, saved)
    advance(upgraded, 22, { interact: true })
    expect(upgraded.state.safebox).not.toBeNull()
    expect(upgraded.state.capacity).toBe(11)
  })

  it('rejects unaffordable purchases and validates stored ranks and codex', () => {
    const sim = new Simulation()
    sim.profile.gold = 0
    sim.goToDock('workshop')
    expect(sim.purchaseUpgrade('weapon')).toBe(false)
    expect(sim.profile.upgrades.weapon).toBe(0)
    expect(deserializeProfile('{')).toEqual(createProfile())
    const dirty = { gold: -9, upgrades: { pack: 40, armor: -1 }, codex: ['captain_helm', 'x', 'captain_helm'] }
    expect(deserializeProfile(JSON.stringify(dirty))).toEqual({
      gold: 1200, upgrades: { weapon: 0, shotgun: 0, volt_smg: 0, rail_sniper: 0, pack: 5, armor: 0, agility: 0 },
      codex: ['captain_helm'],
    })
  })
})

describe('free look and forward movement', () => {
  it('keeps a stationary heading, turns by the shortest arc and snaps to the reticle on fire', () => {
    const sim = raid(3)
    sim.state.enemies = []
    const { player } = sim.state
    player.facing = Math.PI - 0.2
    advance(sim, 60)
    expect(player.facing).toBe(Math.PI - 0.2)
    sim.step({ moveX: -1, moveZ: -1 })
    expect(player.facing).toBeCloseTo(Math.PI - 0.2 + 14 * DT)
    sim.step({
      fire: true,
      aimX: player.x + BLASTER_MUZZLE.x + 6 * Math.sin(WEAPONS.blaster.muzzleYaw),
      aimZ: player.z + BLASTER_MUZZLE.z + 6 * Math.cos(WEAPONS.blaster.muzzleYaw),
    })
    expect(player.facing).toBeCloseTo(0)
    expect(player.combatAimLock).toBe(0.45)
    advance(sim, 26)
    expect(player.combatAimLock).toBeCloseTo(DT)
    sim.step()
    expect(player.combatAimLock).toBe(0)
    expect(player.facing).toBeCloseTo(0)
  })

  it('starts on tick 120 across W to W+D, blends to 6.1 m/s and resets on release', () => {
    const sim = raid(9)
    sim.state.enemies = []
    const { player } = sim.state
    const forward = { moveZ: -1, forwardHeld: true }
    const diagonal = { ...forward, moveX: 1 }
    const speed = () => Math.hypot(player.vx, player.vz)
    advance(sim, 80, forward)
    advance(sim, 39, diagonal)
    expect(player.sprintHold).toBeCloseTo(119 / 60)
    expect(player.sprinting).toBe(false)
    expect(speed()).toBeCloseTo(4.8)
    sim.step(diagonal)
    expect(player.sprinting).toBe(true)
    expect(player.sprintBlend).toBeCloseTo(DT / 0.24)
    expect(speed()).toBeCloseTo(4.8 + 1.3 * DT / 0.24)
    advance(sim, 14, forward)
    expect(player.sprintBlend).toBe(1)
    expect(speed()).toBeCloseTo(6.1)
    advance(sim, 60, diagonal)
    expect(player.sprintHold).toBe(3)
    sim.step({ moveX: 1 })
    expect(player.sprinting).toBe(false)
    expect(player.sprintHold).toBe(0)
    expect(player.sprintBlend).toBeCloseTo(1 - DT / 0.24)
    advance(sim, 14, { moveX: 1 })
    expect(player.sprintBlend).toBe(0)
    expect(speed()).toBeCloseTo(4.8)
  })

  it('cancels forward hold on a stop, a roll or the first crate-channel tick', () => {
    const sim = raid(9)
    sim.state.enemies = []
    const { player } = sim.state
    const forward = { moveZ: -1, forwardHeld: true }
    advance(sim, 10, forward)
    sim.step({ forwardHeld: true })
    expect(player.sprintHold).toBe(0)
    advance(sim, 10, forward)
    sim.step({ ...forward, roll: true })
    expect(player.sprintHold).toBe(0)
    expect(Math.hypot(player.vx, player.vz)).toBeCloseTo(11.5)
    advance(sim, 150, forward)
    expect(player.sprinting).toBe(true)
    Object.assign(player, START)
    sim.step({ ...forward, interact: true })
    expect(sim.state.channel?.crateId).toBe('supply-1')
    expect(player.sprintHold).toBe(0)
    expect(player.sprinting).toBe(false)
  })
})

describe('legendary weapons', () => {
  function armed(weapon: WeaponId) {
    const sim = raid(18)
    sim.state.enemies = []
    sim.state.weapons = [...WEAPON_IDS]
    sim.switchWeapon(weapon)
    return sim
  }

  function openGold(sim: Simulation, id: string) {
    const crate = sim.state.crates.find(c => c.id === id)!
    Object.assign(sim.state.player, { x: crate.x, z: crate.z + 1.25 })
    sim.state.enemies = []
    sim.state.projectiles = []
    sim.step()
    advance(sim, 72, { interact: true })
    expect(crate.opened).toBe(true)
    return sim.drainEvents()
  }

  it('replays seeded drops, with variation between raids', () => {
    const first = (seed: number) => {
      const sim = raid(seed)
      openGold(sim, 'pier-gold')
      return sim.state.activeWeapon
    }
    const results = Array.from({ length: 18 }, (_, seed) => first(seed))
    expect(first(9)).toBe(results[9])
    expect(new Set(results)).toEqual(new Set(GOLDEN_WEAPON_POOL))
  })

  it('keeps the gold, auto-equips three distinct weapons and overcharges the fourth box', () => {
    const sim = raid(45)
    const state = sim.state
    expect(state.weapons).toEqual(['blaster'])
    expect(sim.switchWeapon('shotgun')).toBe(false)
    state.chips.push('pierce', 'frost', 'lifesteal', 'homing')
    for (const id of ['pier-gold', 'dock-east-gold', 'vault-gold']) {
      const from = state.activeWeapon
      const events = openGold(sim, id)
      const weapon = state.activeWeapon
      expect(weapon).not.toBe(from)
      expect(events).toContainEqual(expect.objectContaining({ type: 'weapon_unlock', weapon }))
      expect(events).toContainEqual(expect.objectContaining({ type: 'weapon_switch', from, to: weapon }))
      expect(events).toContainEqual(expect.objectContaining({ type: 'loot_open', crateId: id, weaponDrop: weapon }))
      expect(state.weaponSwitch).toEqual({ from, to: weapon, duration: WEAPONS[weapon].switchDuration, elapsed: 0 })
      expect(state.enemies.map(enemy => enemy.kind)).toEqual(
        id === 'vault-gold' && state.enemies[0].kind === 'elite' ? ['elite'] : ['raider', 'raider'],
      )
      for (const enemy of state.enemies) expect(distance(enemy, state.player)).toBeGreaterThanOrEqual(8.5)
    }
    expect(new Set(state.weapons)).toEqual(new Set(WEAPON_IDS))
    const active = state.activeWeapon
    const events = openGold(sim, 'crab-gold')
    expect(events).toContainEqual(expect.objectContaining({ type: 'loot_open', overcharged: active }))
    expect(state.enemies).toHaveLength(0)
    expect(state.safebox).toEqual(BIG_GOLD.mithril_compass)
    expect(state.backpack).toHaveLength(3)
    expect(state.backpack.every(item => item.bigGoldId)).toBe(true)
    expect(state.overchargedWeapons).toEqual([active])
    sim.step({ fire: true })
    expect(state.projectiles[0].damage).toBeCloseTo(WEAPONS[active].damage * 1.2)
    for (const id of WEAPON_IDS) {
      sim.step({ switchWeapon: id })
      expect(state.activeWeapon).toBe(id)
      advance(sim, Math.ceil(WEAPONS[id].switchDuration / DT))
      expect(state.weaponSwitch).toBeNull()
    }
    sim.step({ switchWeapon: 'next' })
    expect(state.activeWeapon).toBe('blaster')
    sim.startRaid(45)
    expect(sim.state.weapons).toEqual(['blaster'])
    expect(sim.state.overchargedWeapons).toEqual([])
  })

  it('cycles in hotbar order even when a middle slot is missing and drops arrive in reverse order', () => {
    const sim = raid(72)
    sim.state.weapons.push('rail_sniper', 'shotgun')
    for (const expected of ['shotgun', 'rail_sniper', 'blaster']) {
      sim.step({ switchWeapon: 'next' })
      expect(sim.state.activeWeapon).toBe(expected)
    }
  })

  it('fires a symmetric five-pellet fan with one sound and adds two pellets with twin fire', () => {
    const sim = armed('shotgun')
    sim.step({ fire: true })
    const pellets = sim.state.projectiles
    expect(pellets).toHaveLength(5)
    expect(sim.drainEvents().filter(event => event.type === 'shot')).toHaveLength(1)
    expect(pellets.every(p => p.weapon === 'shotgun' && p.damage === 10 && p.knockback === 6.8)).toBe(true)
    for (const [index, pellet] of pellets.entries()) {
      expect(Math.hypot(pellet.vx, pellet.vz)).toBeCloseTo(24)
      expect(Math.atan2(-pellet.vx, -pellet.vz)).toBeCloseTo(WEAPONS.shotgun.muzzleYaw + 0.28 * (index / 4 - 0.5))
    }
    sim.state.chips.push('twin_fire')
    advance(sim, 42)
    sim.step({ fire: true })
    expect(sim.state.projectiles).toHaveLength(7)
    expect(sim.state.player.fireCooldown).toBeCloseTo(1 / (1.45 * 1.22))
  })

  it('paces the SMG at 9.8 shots per second and applies its speed bonus to both gaits', () => {
    const sim = armed('volt_smg')
    const input = { fire: true, moveZ: -1, forwardHeld: true }
    sim.step(input)
    expect(sim.state.player.fireCooldown).toBeCloseTo(1 / 9.8)
    expect(sim.state.player.vz).toBeCloseTo(-5.15)
    advance(sim, 59, input)
    expect(sim.drainEvents().filter(event => event.type === 'shot')).toHaveLength(10)
    advance(sim, 75, input)
    expect(sim.state.player.vz).toBeCloseTo(-6.45)
  })

  it('applies fractional SMG damage without rounding each hit', () => {
    const { sim, target } = duel(3, 'raider')
    sim.state.weapons.push('volt_smg')
    target.stun = 1
    sim.step({ fire: true, switchWeapon: 'volt_smg' })
    advance(sim, 11)
    const hit = sim.drainEvents().find(event => event.type === 'enemy_hit')
    expect(hit?.damage).toBeCloseTo(8.8 * (hit?.critical ? 1.65 : 1) * 100 / 145)
    expect(target.maxHp - target.hp).toBeCloseTo(hit!.damage)
  })

  it.each([false, true])('keeps a rail round’s penetration after switching away, pierce chip %s', pierce => {
    const { sim, target } = duel(57, 'raider')
    sim.state.weapons.push('rail_sniper')
    if (pierce) sim.state.chips.push('pierce')
    sim.state.enemies = Array.from({ length: 5 }, (_, i) => ({
      ...target, id: 'line-' + i, stun: 2, z: target.z - i * 1.25,
    }))
    sim.step({ fire: true, switchWeapon: 'rail_sniper' })
    const round = sim.state.projectiles[0]
    expect(round.vz).toBeCloseTo(-44 * Math.cos(WEAPONS.rail_sniper.muzzleYaw) * (pierce ? 1.2 : 1))
    expect(round.pierce).toBe(pierce ? 3 : 2)
    expect(round.armorPen).toBe(0.25)
    sim.step({ switchWeapon: 'blaster' })
    advance(sim, 16)
    expect(round.hitIds).toEqual(pierce ? ['line-0', 'line-1', 'line-2', 'line-3'] : ['line-0', 'line-1', 'line-2'])
  })

  it('grants three life per shotgun pellet plus the knockout bonus', () => {
    const { sim, target } = duel(7, 'raider')
    sim.state.weapons.push('shotgun')
    sim.state.chips.push('lifesteal')
    sim.state.player.hp = 40
    target.hp = 32
    target.stun = 1
    sim.step({ fire: true, switchWeapon: 'shotgun' })
    advance(sim, 15)
    const hits = sim.drainEvents().filter(event => event.type === 'enemy_hit').length
    expect(hits).toBeGreaterThan(1)
    expect(target.hp).toBe(0)
    expect(sim.state.player.hp).toBe(40 + 3 * hits + 18)
  })
})

describe('squad pressure and counters', () => {
  it('places 21 enemies in seven squads and keeps all spawns and four gold safes clear of cover', () => {
    const { enemies } = raid(10).state
    expect(SPAWNS).toHaveLength(21)
    expect(enemies).toHaveLength(21)
    expect(new Set(enemies.map(e => e.id)).size).toBe(21)
    expect(new Set(enemies.map(e => e.squadId)).size).toBe(7)
    expect(enemies.filter(e => e.kind === 'raider' && e.hp === 165 && e.shield === 0 && e.defense === 45)).toHaveLength(14)
    expect(enemies.filter(e => e.kind === 'elite' && e.hp === 360 && e.shield === 210 && e.defense === 90)).toHaveLength(6)
    expect(enemies.filter(e => e.kind === 'boss' && e.hp === 1800 && e.shield === 420 && e.defense === 145)).toHaveLength(1)
    expect(ENEMY_LIMIT).toBe(27)
    expect(CRATES.filter(c => c.rarity === 'legendary')).toHaveLength(4)
    for (const point of [...enemies, ...CRATES]) {
      const radius = 'kind' in point ? enemyRadius(point) : 0.48
      for (const box of CONTAINERS) {
        const dx = Math.max(0, Math.abs(point.x - box.x) - box.width / 2)
        const dz = Math.max(0, Math.abs(point.z - box.z) - box.depth / 2)
        expect(Math.hypot(dx, dz), point.id).toBeGreaterThanOrEqual(radius)
      }
    }
  })

  it('rejects a patrol spawn squeezed between two container faces and finds a clear angle', () => {
    const sim = raid(17391)
    sim.state.tick = 1079
    Object.assign(sim.state.player, { x: -7.8, z: 5.4 })
    sim.step()
    const patrol = sim.state.enemies.find(enemy => enemy.squadId === 'patrol-1080')!
    expect(patrol).toBeDefined()
    expect(distance(patrol.home, sim.state.player)).toBeGreaterThanOrEqual(8.5)
    for (const point of [patrol.home, patrol]) {
      for (const box of CONTAINERS) {
        const dx = Math.max(0, Math.abs(point.x - box.x) - box.width / 2)
        const dz = Math.max(0, Math.abs(point.z - box.z) - box.depth / 2)
        expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(enemyRadius(patrol) - 1e-8)
      }
    }
  })

  it('shares a sighting for six seconds and rallies distant squadmates again when hit', () => {
    const { sim, target } = duel(3, 'raider')
    const ally = { ...target, id: 'ally', x: 26, z: 20 }
    const other = { ...ally, id: 'other', squadId: 'other' }
    sim.state.enemies.push(ally, other)
    sim.step()
    expect(ally.alerted).toBe(6)
    expect(other.alerted).toBe(0)
    Object.assign(sim.state.player, { x: -31, z: -31 })
    advance(sim, 360)
    expect(ally.alerted).toBe(0)
    Object.assign(sim.state.player, { x: -31, z: 31, facing: Math.PI })
    Object.assign(target, { x: -31 - BLASTER_MUZZLE.x, z: 14, stun: 2 })
    sim.state.enemies = [target, ally]
    ally.x = ally.z = 31
    sim.step({ fire: true })
    for (let i = 0; i < 40 && !ally.alerted; i++) sim.step()
    expect(target.hp).toBeLessThan(target.maxHp)
    expect(ally.alerted).toBe(6)
  })

  it('commits the elite to its red lines before the three 8-damage rounds', () => {
    const { sim, target } = duel(5, 'elite')
    target.attackCooldown = 0
    sim.step()
    const angle = target.telegraphFacing
    expect(target.telegraphLeft).toBe(0.38)
    advance(sim, Math.ceil(ELITE_WARNING / DT) - 1, { moveX: 1 })
    expect(sim.state.projectiles).toHaveLength(0)
    sim.step()
    expect(target.telegraphLeft).toBe(0)
    const shots = sim.state.projectiles
    expect(shots).toHaveLength(3)
    for (const [i, shot] of shots.entries()) {
      expect(shot.damage).toBe(8)
      expect(shot.vx).toBeCloseTo(Math.sin(angle + (i - 1) * ELITE_SPREAD) * 11)
      expect(shot.vz).toBeCloseTo(Math.cos(angle + (i - 1) * ELITE_SPREAD) * 11)
    }
  })

  it('breaks an elite wind-up, knocks it back and holds it for the full 0.65 seconds', () => {
    const { sim, target } = duel(2, 'elite')
    Object.assign(target, { attackCooldown: 0, shield: 1 })
    sim.step({ fire: true, autoAim: true })
    expect(target.telegraphLeft).toBeGreaterThan(0)
    for (let i = 0; i < 14 && !target.stun; i++) sim.step()
    expect(target.stun).toBe(0.65)
    expect(target.telegraphLeft).toBe(0)
    expect(target.burstLeft).toBe(0)
    expect(sim.drainEvents().filter(event => event.type === 'armor_break')).toHaveLength(1)
    const before = target.z
    advance(sim, 38)
    expect(target.z).toBeLessThan(before)
    expect(target.stun).toBeCloseTo(DT)
    sim.step()
    expect(target.stun).toBe(0)
    expect(sim.drainEvents().some(event => event.type === 'shot')).toBe(false)
  })

  it.each(['raider', 'elite'] as const)('restores shield on a %s knockout', kind => {
    const { sim, target } = duel(14, kind)
    sim.state.player.shield = 0
    Object.assign(target, { shield: 0, hp: 1 })
    sim.step({ fire: true, autoAim: true })
    advance(sim, 14)
    expect(target.hp).toBe(0)
    expect(sim.state.player.shield).toBe(kind === 'elite' ? 5 : 2)
  })

  it('turns elite and high-tier rewards into immediate supplies after the fourth chip', () => {
    const { sim, target } = duel(39, 'elite')
    sim.state.chips.push('pierce', 'homing', 'twin_fire', 'frost')
    const { player } = sim.state
    Object.assign(player, { hp: 40, shield: 0, maxShield: 32 })
    Object.assign(target, { shield: 0, hp: 1 })
    sim.step({ fire: true, autoAim: true })
    advance(sim, 36)
    expect(sim.state.phase).toBe('raid')
    expect(player.shield).toBe(5 + 12)
    expect(player.hp).toBe(60)
    const vault = sim.state.crates.find(c => c.id === 'vault-1')!
    Object.assign(player, { x: vault.x, z: vault.z + 1.25 })
    advance(sim, 72, { interact: true })
    expect(vault.opened).toBe(true)
    expect(player.shield).toBe(5 + 12 + 12)
    expect(player.hp).toBe(80)
    expect(sim.drainEvents().filter(event => event.type === 'combat_report')).toHaveLength(2)
    advance(sim, 36)
    expect(sim.state.phase).toBe('raid')
  })

  it('lets the crab pursue a guard sighting beyond 15m, without remote fire, until the shared alert expires', () => {
    const sim = raid(0)
    const { player, enemies } = sim.state
    const boss = enemies.find(enemy => enemy.kind === 'boss')!
    const guard = enemies.find(enemy => enemy.id === 'pier-7')!
    Object.assign(player, { x: 27, z: -8 })
    boss.attackCooldown = 0
    boss.nextAttack = 'mortar'
    const start = distance(boss, player)
    advance(sim, 20)
    expect(guard.alerted).toBe(6)
    expect(boss.alerted).toBe(6)
    expect(distance(boss, player)).toBeLessThan(start)
    expect(distance(boss, player)).toBeGreaterThan(15)
    expect(sim.state.telegraph).toBeNull()
    Object.assign(player, { x: -31, z: -31 })
    advance(sim, 359)
    expect(boss.alerted).toBeCloseTo(DT)
    const away = distance(boss, boss.home)
    sim.step()
    expect(boss.alerted).toBe(0)
    expect(distance(boss, boss.home)).toBeLessThan(away)
    expect(sim.drainEvents().some(event => event.type === 'boss_telegraph')).toBe(false)
  })

  it('summons two flankers only when the crab first drops below half and shortens its next cooldown', () => {
    const { sim, target } = duel(19, 'boss')
    target.shield = 0
    target.hp = 900
    target.attackCooldown = 0
    sim.step()
    expect(target.bossStageTwo).toBe(false)
    expect(sim.state.telegraph?.kind).toBe('sweep')
    sim.step({ fire: true, autoAim: true })
    advance(sim, 16)
    expect(target.bossStageTwo).toBe(true)
    const adds = sim.state.enemies.filter(e => e.kind === 'raider')
    expect(adds).toHaveLength(2)
    expect(adds.every(e => e.role === 'flanker' && e.squadId === target.squadId)).toBe(true)
    advance(sim, Math.ceil(sim.state.telegraph!.remaining / DT - 1e-8))
    expect(target.attackCooldown).toBe(1.12)
    expect(sim.state.enemies).toHaveLength(3)
  })

  it('adds one elite and three raiders to the extraction after the boss wave, respecting the 27-unit cap', () => {
    const sim = raid(5)
    const boss = sim.state.enemies.find(enemy => enemy.kind === 'boss')!
    Object.assign(sim.state.player, { x: boss.x, z: boss.z + 6 })
    boss.shield = 0
    boss.hp = 899
    sim.step()
    expect(sim.state.enemies).toHaveLength(23)
    const pad = EXTRACT_PADS[0]
    Object.assign(sim.state.player, { x: pad.x, z: pad.z })
    sim.step({ interact: true })
    const wave = sim.state.enemies.filter(enemy => enemy.squadId === pad.id)
    expect(wave.filter(e => e.kind === 'elite')).toHaveLength(1)
    expect(wave.filter(e => e.kind === 'raider')).toHaveLength(3)
    expect(sim.state.enemies).toHaveLength(ENEMY_LIMIT)
  })
})

describe('camera movement and collision', () => {
  it.each([0, Math.PI / 2, Math.PI, 3 * Math.PI / 2, 2 * Math.PI])('rotates movement with heading %f', yaw => {
    const forward = cameraRelativeMove(0, -1, yaw)
    const right = cameraRelativeMove(1, 0, yaw)
    const stick = cameraRelativeMove(0.36, -0.48, yaw)
    expect(forward.x).toBeCloseTo(Math.sin(yaw))
    expect(forward.z).toBeCloseTo(-Math.cos(yaw))
    expect(forward.x * right.x + forward.z * right.z).toBeCloseTo(0)
    expect(Math.hypot(stick.x, stick.z)).toBeCloseTo(0.6)
  })

  it('crosses the angle seam by the shorter arc and clamps pitch', () => {
    expect(lerpAngle(Math.PI - 0.10, -Math.PI + 0.14, 0.5)).toBeCloseTo(Math.PI + 0.02)
    expect(lerpAngle(-Math.PI + 0.10, Math.PI - 0.14, 0.5)).toBeCloseTo(-Math.PI - 0.02)
    expect(clampPitch(-Math.PI)).toBeCloseTo(-12 * Math.PI / 180)
    expect(clampPitch(Math.PI)).toBeCloseTo(26 * Math.PI / 180)
  })

  it('keeps 0.38m clearance even when the desired eye stops just short of the wall', () => {
    const wall = { x: 0, z: 0, width: 2, depth: 2, height: 2.25 }
    const anchor = { x: 0, y: 1.55, z: 3 }
    const eye = { ...anchor, z: 1.05 }
    expect(firstCameraObstacle(anchor, eye, [wall])).toBeNull()
    const fraction = clipCameraArm(anchor, eye, [wall])
    expect(anchor.z + (eye.z - anchor.z) * fraction).toBeCloseTo(1.38)
    expect(clipCameraArm(anchor, eye, [{ ...wall, z: -0.5 }])).toBe(1)
  })

  it('clips to the nearest container with clearance and leaves an unobstructed arm extended', () => {
    const near = { x: 0, z: 0, width: 2, depth: 2, height: 2.25 }
    const far = { ...near, z: -3 }
    const shoulder = { x: 0, y: 1.55, z: 3 }
    const eye = { ...shoulder, z: -5 }
    expect(firstCameraObstacle(shoulder, eye, [far, near])).toBeCloseTo(2 / 8)
    const fraction = clipCameraArm(shoulder, eye, [far, near])
    expect(shoulder.z + (eye.z - shoulder.z) * fraction).toBeCloseTo(1.38)
    expect(clipCameraArm({ ...shoulder, y: 4 }, { ...eye, y: 4 }, [near])).toBe(1)
    expect(clipCameraArm(shoulder, { ...eye, z: 5 }, [near])).toBe(1)
  })
})
