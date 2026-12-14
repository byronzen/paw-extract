import {
  DT, ELITE_SPREAD, ELITE_WARNING, PLAYER_RADIUS, ROLL_DURATION, createEnemy, enemyRadius, facingTo,
  inBlast, lastStandFloor, mitigateDamage, moveEnemy, nearestTarget, steerMissile, touches, warnAttack,
} from './combat'
import { rollLoot, stash, totalValue } from './loot'
import {
  beaconPosition, blocked, constrainActor, CONTAINERS, CRATES, distance, ENEMY_LIMIT, EXTRACT_PADS, HALF_SIZE, SPAWNS, START,
} from './map'
import { mulberry32 } from './rng'
import { calculateStats, createProfile, MAX_RANK, upgradeCost } from './upgrades'
import { calculateWeaponStats, GOLDEN_WEAPON_POOL, WEAPON_IDS, WEAPONS } from './weapons'
import type { WeaponId } from './weapons'
import type {
  BigGoldId, Crate, Enemy, EnemyRole, LootItem, Player, Profile, Projectile, RunState, SimEvent,
  SimInput, TacticalChipId, UpgradeTrackId, Vec2,
} from './types'

const CHIPS: TacticalChipId[] = ['pierce', 'frost', 'homing', 'lifesteal', 'twin_fire']
const CRATE_NAMES = { common: '补给箱', rare: '精良补给箱', epic: '紫晶保险箱', legendary: '黄金保险箱' }
const EXTRACTION_SECONDS = 8
const BOSS_RANGE = 15
const TOLERANCE = 1e-8
type ExtractionPad = (typeof EXTRACT_PADS)[number]

function tickDown(seconds: number) {
  return seconds > DT + TOLERANCE ? seconds - DT : 0
}

function overlapsContainer(point: Vec2, radius: number) {
  return CONTAINERS.some(box => {
    const dx = Math.max(0, Math.abs(point.x - box.x) - box.width / 2)
    const dz = Math.max(0, Math.abs(point.z - box.z) - box.depth / 2)
    return Math.hypot(dx, dz) < radius - TOLERANCE
  })
}

function makeState(profile: Profile): RunState {
  const stats = calculateStats(profile.upgrades)
  return {
    phase: 'title', tick: 0,
    player: {
      ...START, vx: 0, vz: 0, facing: Math.PI, hp: stats.maxHp, maxHp: stats.maxHp,
      shield: stats.maxShield, maxShield: stats.maxShield, hitFlash: 0,
      hurtGuard: 0, lastStand: 0, lastStandCooldown: 0, lastStandReady: true,
      roll: 0, rollCooldown: 0, rollCooldownMax: stats.rollCooldown, fireCooldown: 0,
      combatAimLock: 0, sprintHold: 0, sprinting: false, sprintBlend: 0,
    },
    enemies: [], crates: [], projectiles: [], chips: [], chipChoices: [],
    weapons: ['blaster'], activeWeapon: 'blaster', weaponSwitch: null, overchargedWeapons: [],
    capacity: stats.capacity, safebox: null, backpack: [], extraction: null,
    channel: null, telegraph: null, nearMiss: null, result: null,
  }
}

function absorbShield(actor: Player | Enemy, damage: number) {
  const blockedDamage = Math.min(actor.shield, damage)
  actor.shield -= blockedDamage
  actor.hitFlash = 0.12
  return blockedDamage
}

export interface Interaction {
  type: 'crate' | 'extract'
  id: string
  name: string
  locked?: boolean
}

export class Simulation {
  profile: Profile
  state: RunState
  private stats: ReturnType<typeof calculateStats>
  private random = mulberry32(0)
  private events: SimEvent[] = []
  private bulletId = 0
  private pendingChips = 0
  private offerAt = 0
  private interactionConsumed = false
  private contents = new Map<string, LootItem>()

  constructor(profile = createProfile()) {
    this.profile = profile
    this.state = makeState(profile)
    this.stats = calculateStats(profile.upgrades)
  }

  startRaid(seed = 1) {
    this.random = mulberry32(seed)
    this.state = makeState(this.profile)
    this.stats = calculateStats(this.profile.upgrades)
    this.events = []
    this.pendingChips = 0
    this.offerAt = 0
    this.bulletId = 0
    this.interactionConsumed = false
    this.contents.clear()
    this.state.phase = 'raid'
    this.state.crates = CRATES.map(crate => ({ ...crate }))
    this.state.enemies = SPAWNS.map(spawn => createEnemy(spawn.id, spawn.kind, spawn, this.random))
  }

  goToDock(phase: 'title' | 'workshop' = 'title') {
    this.state = makeState(this.profile)
    this.state.phase = phase
    this.events = []
  }

  drainEvents(): SimEvent[] {
    const events = this.events
    this.events = []
    return events
  }

  purchaseUpgrade(id: UpgradeTrackId): boolean {
    if (this.state.phase !== 'workshop') return false
    const rank = this.profile.upgrades[id]
    const cost = upgradeCost(id, rank)
    if (rank >= MAX_RANK || cost > this.profile.gold) return false
    this.profile.gold -= cost
    this.profile.upgrades[id]++
    return true
  }

  addLoot(item: LootItem) {
    return stash(this.state, item)
  }

  getInteraction(): Interaction | null {
    const { player, crates, enemies, extraction, phase } = this.state
    if (phase !== 'raid') return null
    const pad = extraction ? undefined : EXTRACT_PADS.find(p => distance(p, player) <= p.radius)
    const extract: Interaction | null = pad ? { type: 'extract', id: pad.id, name: pad.name } : null
    let nearest: Crate | undefined
    let range = 2.15
    for (const crate of crates) {
      const d = distance(crate, player)
      if (crate.opened || d > range || blocked(player, crate)) continue
      nearest = crate
      range = d
    }
    if (!nearest || (pad && distance(pad, player) <= range)) return extract
    const id = nearest.id
    if (nearest.guardedBy && enemies.some(e => e.id === nearest.guardedBy && e.hp > 0)) {
      return extract ?? { type: 'crate', id, name: '先击败机械巨蟹', locked: true }
    }
    const item = this.contents.get(id)
    if (item && !this.hasRoom(item)) return extract ?? { type: 'crate', id, name: '背包已满', locked: true }
    return { type: 'crate', id, name: CRATE_NAMES[nearest.rarity] }
  }

  private hasRoom(item: LootItem) {
    const { safebox, backpack, capacity } = this.state
    return !safebox || backpack.length < capacity || backpack.some(other => other.value < item.value)
  }

  private queueChip() {
    if (this.state.chips.length >= 4) {
      this.resupply()
      return
    }
    // Leave a brief visible interval for the impact or treasure fountain.
    if (this.pendingChips === 0) this.offerAt = this.state.tick + 36
    this.pendingChips++
  }

  private resupply() {
    const { player } = this.state
    if (player.hp <= 0) return
    player.shield = Math.min(player.maxShield, player.shield + 12)
    player.hp = Math.min(player.maxHp, player.hp + 20)
    this.events.push({ type: 'combat_report', message: '精英破围补给 · 护盾与生命恢复！', x: player.x, z: player.z })
  }

  private offerChips() {
    const { chips } = this.state
    const pool = [...CHIPS]
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1))
      const saved = pool[i]
      pool[i] = pool[j]
      pool[j] = saved
    }
    pool.sort((a, b) => Number(chips.includes(a)) - Number(chips.includes(b)))
    this.state.chipChoices = pool.slice(0, 3)
    this.state.phase = 'chip_select'
    this.pendingChips--
  }

  chooseChip(chip: TacticalChipId): boolean {
    const { chips, player } = this.state
    if (this.state.phase !== 'chip_select' || !this.state.chipChoices.includes(chip)) return false
    if (!chips.includes(chip)) chips.push(chip)
    else {
      player.shield = player.maxShield
      player.hp = Math.min(player.hp + 30, player.maxHp)
    }
    this.state.phase = 'raid'
    this.state.chipChoices = []
    this.events.push({ type: 'chip_select', chip, x: player.x, z: player.z })
    // Multiple rewards can land together, including on the fourth selection.
    while (chips.length >= 4 && this.pendingChips > 0) {
      this.resupply()
      this.pendingChips--
    }
    if (this.pendingChips > 0) this.offerAt = this.state.tick + 12
    return true
  }

  step(input: SimInput = {}) {
    const state = this.state
    if (state.phase !== 'raid') return
    state.tick++
    const inFlight = state.projectiles.length
    this.controlPlayer(input)
    this.interact(input.interact === true)
    if (!state.extraction && state.tick % 1080 === 0) {
      this.reinforce(state.player, ['rusher'], 'patrol-' + state.tick)
    }
    const rally = state.extraction?.active ? EXTRACT_PADS.find(pad => pad.id === state.extraction?.padId) : undefined
    this.updateAlerts()
    for (const enemy of state.enemies) this.updateEnemy(enemy, rally)
    this.updateProjectiles(inFlight)
    state.enemies = state.enemies.filter(enemy => enemy.hp > 0)
    const boss = state.enemies.find(enemy => enemy.kind === 'boss')
    if (boss && !boss.bossStageTwo && boss.hp < boss.maxHp / 2) {
      boss.bossStageTwo = true
      boss.attackCooldown = Math.min(boss.attackCooldown, 1.12)
      this.reinforce(state.player, ['flanker', 'flanker'], boss.squadId)
    }
    if (state.extraction?.active) state.extraction.remaining = Math.max(0, state.extraction.remaining - DT)
    this.countdown()
    if (state.player.hp <= 0) {
      this.settle(false)
      return
    }
    if (!state.result && this.pendingChips && state.tick >= this.offerAt) this.offerChips()
  }

  switchWeapon(request: WeaponId | 'next') {
    const { player, weapons, activeWeapon: from, phase } = this.state
    if (phase !== 'raid') return false
    const slots = WEAPON_IDS.filter(id => weapons.includes(id))
    const to = request === 'next' ? slots[(slots.indexOf(from) + 1) % slots.length] : request
    if (!weapons.includes(to) || to === from) return false
    const duration = WEAPONS[to].switchDuration
    this.state.activeWeapon = to
    this.state.weaponSwitch = { from, to, elapsed: 0, duration }
    this.events.push({ type: 'weapon_switch', from, to, duration, x: player.x, z: player.z })
    return true
  }

  private controlPlayer(input: SimInput) {
    const { player, enemies, weaponSwitch } = this.state
    if (weaponSwitch) {
      weaponSwitch.elapsed += DT
      if (weaponSwitch.elapsed + TOLERANCE >= weaponSwitch.duration) this.state.weaponSwitch = null
    }
    if (input.switchWeapon) this.switchWeapon(input.switchWeapon)
    player.combatAimLock = input.fire ? 0.45 : tickDown(player.combatAimLock)
    player.hurtGuard = tickDown(player.hurtGuard)
    player.lastStand = tickDown(player.lastStand)
    player.lastStandCooldown = tickDown(player.lastStandCooldown)
    if (player.lastStandCooldown === 0 && player.hp > player.maxHp * 0.30) player.lastStandReady = true
    player.roll = Math.max(0, player.roll - DT)
    player.rollCooldown = Math.max(0, player.rollCooldown - DT)
    player.hitFlash = Math.max(0, player.hitFlash - DT)
    player.fireCooldown = player.fireCooldown > 0 ? player.fireCooldown - DT : 0
    const mx = input.moveX ?? 0
    const mz = input.moveZ ?? 0
    const length = Math.hypot(mx, mz)
    if (input.roll && player.rollCooldown <= TOLERANCE) {
      const facing = length > 0.01 ? Math.atan2(mx, mz) : player.facing
      player.roll = ROLL_DURATION
      player.rollCooldown = player.rollCooldownMax
      player.vx = Math.sin(facing) * 11.5
      player.vz = Math.cos(facing) * 11.5
      this.events.push({ type: 'dodge', facing, x: player.x, z: player.z })
    }
    const keepRunning = input.forwardHeld && length > 0.25 && !player.roll && !this.state.channel
    player.sprintHold = keepRunning ? Math.min(3, player.sprintHold + DT) : 0
    player.sprinting = player.sprintHold >= 2 - TOLERANCE
    const blendStep = DT / 0.24
    player.sprintBlend = player.sprinting
      ? Math.min(1, player.sprintBlend + blendStep)
      : Math.max(0, player.sprintBlend - blendStep)
    if (!player.roll) {
      const speed = (4.8 + 1.3 * player.sprintBlend + WEAPONS[this.state.activeWeapon].moveBonus) / Math.max(1, length)
      player.vx = mx * speed
      player.vz = mz * speed
    }
    player.x += player.vx * DT
    player.z += player.vz * DT
    constrainActor(player, PLAYER_RADIUS, this.state.crates)
    const aim = input.autoAim
      ? nearestTarget(player, enemies, 16)
      : input.aimX != null && input.aimZ != null ? { x: input.aimX, z: input.aimZ } : null
    if (aim && distance(player, aim) > 0.01) {
      // Project the muzzle onto the axis perpendicular to its barrel before solving the aim angle.
      const { muzzleX, muzzleZ, muzzleYaw } = WEAPONS[this.state.activeWeapon]
      const offset = muzzleX * Math.cos(muzzleYaw) - muzzleZ * Math.sin(muzzleYaw)
      player.facing = facingTo(player, aim) - Math.asin(offset / Math.max(0.8, distance(player, aim))) - muzzleYaw
    } else if (length > 0.01) {
      const delta = Math.atan2(mx, mz) - player.facing
      const turn = Math.atan2(Math.sin(delta), Math.cos(delta))
      player.facing += Math.max(-14 * DT, Math.min(14 * DT, turn))
    }
    if (input.fire && player.fireCooldown <= TOLERANCE) this.fireWeapon()
  }

  private interact(held: boolean) {
    const state = this.state
    // The east gold safe and pad overlap. One held press can complete only one action.
    if (!held) this.interactionConsumed = false
    const target = held && !this.interactionConsumed && !state.player.roll ? this.getInteraction() : null
    if (!target || target.locked) {
      state.channel = null
      return
    }
    if (target.type === 'extract') {
      const pad = EXTRACT_PADS.find(p => p.id === target.id)!
      this.interactionConsumed = true
      state.channel = null
      state.extraction = { padId: pad.id, remaining: EXTRACTION_SECONDS, active: true }
      this.events.push({ type: 'extract_start', padId: pad.id, x: pad.x, z: pad.z })
      this.reinforce(pad, ['anchor', 'flanker', 'rusher', 'flanker'], pad.id)
      return
    }
    const crate = state.crates.find(c => c.id === target.id)!
    const { id, x, z } = crate
    if (state.channel?.crateId !== id) {
      state.player.sprinting = false
      state.player.sprintHold = 0
      state.channel = { crateId: id, elapsed: 0, duration: this.stats.openTime }
      this.events.push({ type: 'crate_channel', crateId: id, x, z })
    }
    state.channel.elapsed += DT
    if (state.channel.elapsed + TOLERANCE < state.channel.duration) return
    state.channel = null
    const item = this.contents.get(id) ?? rollLoot(crate, this.random)
    this.contents.set(id, item)
    if (!this.addLoot(item)) return
    crate.opened = true
    this.interactionConsumed = true
    const p = state.player
    if (item.id === 'bandage') p.hp = Math.min(p.maxHp, p.hp + 25)
    if (item.id === 'ammo') p.fireCooldown = 0
    const reward = crate.rarity === 'legendary' ? this.goldReward(crate) : {}
    this.events.push({ type: 'loot_open', crateId: id, x, z, item, ...reward })
    if (crate.rarity === 'epic' || crate.rarity === 'legendary') this.queueChip()
  }

  private goldReward(crate: Crate) {
    const { weapons, activeWeapon, overchargedWeapons } = this.state
    const pool = GOLDEN_WEAPON_POOL.filter(id => !weapons.includes(id))
    const weaponDrop = pool.length ? pool[Math.floor(this.random() * pool.length)] : undefined
    if (weaponDrop) {
      weapons.push(weaponDrop)
      this.events.push({ type: 'weapon_unlock', weapon: weaponDrop, x: crate.x, z: crate.z })
      this.switchWeapon(weaponDrop)
      if (this.pendingChips) this.offerAt = this.state.tick + 36
    } else if (!overchargedWeapons.includes(activeWeapon)) {
      overchargedWeapons.push(activeWeapon)
    }
    if (!crate.guardedBy) {
      const elite = crate.id === 'vault-gold' && this.random() < 0.5
      this.reinforce(crate, elite ? ['anchor'] : ['flanker', 'rusher'], crate.id)
    }
    return weaponDrop ? { weaponDrop } : { overcharged: activeWeapon }
  }

  private reinforce(center: Vec2, roles: EnemyRole[], squadId: string) {
    const { player, enemies, crates, tick } = this.state
    // A repeated signal recalls survivors instead of duplicating the same squad.
    for (const enemy of enemies) {
      if (enemy.squadId !== squadId || squadId !== this.state.extraction?.padId) continue
      enemy.alerted = 6
      const index = roles.indexOf(enemy.role)
      if (index >= 0) roles.splice(index, 1)
    }
    const phase = this.random() * Math.PI * 2
    for (let i = 0; i < roles.length && enemies.length < ENEMY_LIMIT; i++) {
      const role = roles[i]
      const kind = role === 'anchor' ? 'elite' : 'raider'
      const radius = kind === 'elite' ? 0.63 : 0.48
      let candidate: Vec2 | undefined
      for (let j = 0; j < 32; j++) {
        const angle = phase + (i / roles.length + j / 32) * Math.PI * 2
        const pos = { x: center.x + Math.sin(angle) * 9.5, z: center.z + Math.cos(angle) * 9.5 }
        constrainActor(pos, radius, crates)
        // A second contact can push a spawn back into an earlier container.
        if (overlapsContainer(pos, radius)) continue
        if (distance(pos, center) < 8.6 || distance(pos, player) < 8.6) continue
        if (enemies.some(enemy => distance(enemy, pos) < enemyRadius(enemy) + 0.7)) continue
        candidate = pos
        if (!blocked(pos, player)) break
      }
      if (!candidate) continue
      const id = squadId === 'boss' ? 'boss-r' + (i + 1) : 'wave-' + squadId + '-' + tick + '-' + i
      const enemy = createEnemy(id, kind, { ...candidate, squadId, role }, this.random)
      enemy.alerted = 6
      enemies.push(enemy)
    }
  }

  private alertSquad(squadId: string) {
    for (const ally of this.state.enemies) {
      if (ally.squadId === squadId) ally.alerted = 6
    }
  }

  private updateAlerts() {
    const { enemies, player } = this.state
    for (const enemy of enemies) enemy.alerted = tickDown(enemy.alerted)
    for (const enemy of enemies) {
      if (enemy.alerted === 6 || distance(enemy, player) > (enemy.kind === 'boss' ? BOSS_RANGE : 13)) continue
      if (!blocked(enemy, player)) this.alertSquad(enemy.squadId)
    }
  }

  private updateEnemy(e: Enemy, rally: ExtractionPad | undefined) {
    const { player, tick } = this.state
    const d = distance(e, player)
    e.hitFlash = Math.max(0, e.hitFlash - DT)
    e.slow = Math.max(0, e.slow - DT)
    if (e.stun > 0) {
      e.stun = tickDown(e.stun)
      moveEnemy(e, e, 0)
      return
    }
    e.attackCooldown -= DT
    if (e.kind === 'boss') {
      this.updateBoss(e, d)
      return
    }
    if (e.telegraphLeft > 0) {
      e.telegraphLeft = tickDown(e.telegraphLeft)
      moveEnemy(e, e, 0)
      if (e.telegraphLeft > 0) return
      for (const offset of [-ELITE_SPREAD, 0, ELITE_SPREAD]) this.enemyShot(e, e.telegraphFacing + offset)
      e.attackCooldown = 1.55
      return
    }
    const rallied = rally && distance(e, rally) <= 21
    if (!e.alerted && !rallied) {
      const angle = tick * DT * 0.7 + e.patrolOffset
      const point = { x: e.home.x + Math.sin(angle) * 1.8, z: e.home.z + Math.cos(angle) * 1.8 }
      e.facing = facingTo(e, point)
      e.burstLeft = 0
      moveEnemy(e, point, 1.05)
      return
    }
    const elite = e.kind === 'elite'
    const range = elite ? 10 : 8.5
    const canShoot = d <= range && !blocked(e, player)
    const center = rallied && d > range && distance(player, rally) > rally.radius ? rally : player
    e.facing = facingTo(e, center)
    const flank = e.role === 'flanker'
    const side = e.home.x < center.x ? -1 : 1
    const bearing = flank ? facingTo(center, e.home) + side * Math.PI / 3 : e.facing + Math.PI
    const hold = elite ? 7.3 : flank ? 5.8 : 4.4
    const point = {
      x: center.x + Math.sin(bearing) * hold,
      z: center.z + Math.cos(bearing) * hold,
    }
    const chaseSpeed = elite ? 2.5 : flank ? 2.45 : 2.8
    const target = !canShoot && blocked(e, point) ? center : point
    moveEnemy(e, target, canShoot && d <= hold + 0.2 ? 1.1 : chaseSpeed)
    if (!canShoot) {
      e.attackCooldown = Math.max(0.4, e.attackCooldown)
      e.burstLeft = 0
      return
    }
    if (elite) {
      if (e.attackCooldown <= ELITE_WARNING) {
        e.telegraphFacing = e.facing
        e.telegraphLeft = ELITE_WARNING
      }
      return
    }
    if (e.burstLeft === 0 && e.attackCooldown <= 0.36) e.burstLeft = 3
    if (e.attackCooldown <= TOLERANCE) {
      this.enemyShot(e, e.facing)
      e.burstLeft--
      e.attackCooldown = e.burstLeft > 0 ? 0.16 : 2.45
    }
  }

  private updateBoss(boss: Enemy, d: number) {
    const { telegraph, player } = this.state
    if (telegraph) {
      telegraph.remaining -= DT
      if (telegraph.remaining > TOLERANCE) return
      this.events.push({ type: 'boss_slam', x: boss.x, z: boss.z, telegraph })
      if (inBlast(telegraph, player)) this.hitPlayer(telegraph.kind === 'sweep' ? 45 : 38)
      boss.nextAttack = telegraph.kind === 'sweep' ? 'mortar' : 'sweep'
      boss.attackCooldown = boss.bossStageTwo ? 1.12 : 1.35
      this.state.telegraph = null
      return
    }
    if (d > BOSS_RANGE && !boss.alerted) {
      moveEnemy(boss, boss.home, 1.3)
      return
    }
    boss.facing = facingTo(boss, player)
    if (d <= BOSS_RANGE && boss.attackCooldown <= TOLERANCE && (d <= 7.35 || boss.nextAttack === 'mortar')) {
      boss.vx = boss.vz = 0
      this.state.telegraph = warnAttack(boss, player)
      this.events.push({ type: 'boss_telegraph', kind: boss.nextAttack, x: boss.x, z: boss.z })
    } else moveEnemy(boss, player, d > 3 ? 1.9 : 0)
  }

  private fireWeapon() {
    const { activeWeapon: weapon, overchargedWeapons, player, chips } = this.state
    const stats = calculateWeaponStats(weapon, this.profile.upgrades[WEAPONS[weapon].track])
    const twin = chips.includes('twin_fire')
    const pierce = chips.includes('pierce')
    const chip = chips.includes('frost') ? 'frost' : chips.at(-1)
    const damage = stats.damage * (overchargedWeapons.includes(weapon) ? 1.2 : 1)
    const speed = stats.speed * (pierce ? 1.2 : 1)
    const pellets = stats.pellets + (weapon === 'shotgun' && twin ? 2 : 0)
    const offsets = twin && pellets === 1 ? [-0.15, 0.15] : [0]
    const drift = pellets === 1 && stats.spread ? (this.random() - 0.5) * stats.spread : 0
    const { x, z } = player
    const facing = player.facing + stats.muzzleYaw
    player.fireCooldown += 1 / (stats.fireRate * (twin ? 1.22 : 1))
    for (const offset of offsets) {
      // Pellets share one muzzle flash and sound. Both twin rails share the same drift.
      this.events.push({ type: 'shot', x, z, owner: 'player', facing, chip, weapon })
      for (let i = 0; i < pellets; i++) {
        const delta = pellets === 1 ? drift : stats.spread * (i / (pellets - 1) - 0.5)
        this.launch(player, player.facing, stats.muzzleZ, stats.muzzleX + offset, {
          owner: 'player', weapon, chip, damage, armorPen: stats.armorPen, life: stats.life,
          vx: Math.sin(facing + delta) * speed, vz: Math.cos(facing + delta) * speed,
          pierce: stats.pierce + Number(pierce), knockback: stats.knockback, critChance: stats.critChance,
        })
      }
    }
  }

  private enemyShot(enemy: Enemy, facing: number) {
    const elite = enemy.kind === 'elite'
    const speed = elite ? 11 : 8.3
    this.events.push({ type: 'shot', x: enemy.x, z: enemy.z, owner: 'enemy', facing })
    this.launch(enemy, facing, 0.52, 0, {
      owner: 'enemy', damage: elite ? 8 : 5, life: 1.6,
      vx: Math.sin(facing) * speed, vz: Math.cos(facing) * speed,
    })
  }

  private launch(actor: Vec2, facing: number, forward: number, offset: number,
                 round: Omit<Projectile, 'id' | 'x' | 'z' | 'hitIds'>) {
    const sx = Math.sin(facing)
    const sz = Math.cos(facing)
    const shot: Projectile = {
      ...round, id: ++this.bulletId, hitIds: [],
      x: actor.x + sx * forward + sz * offset, z: actor.z + sz * forward - sx * offset,
    }
    if (!blocked(actor, shot)) this.state.projectiles.push(shot)
  }

  private updateProjectiles(inFlight: number) {
    const { enemies, player, chips } = this.state
    this.state.projectiles = this.state.projectiles.filter((shot, index) => {
      shot.life -= DT
      if (shot.life <= 0) return false
      if (shot.owner === 'player' && chips.includes('homing')) steerMissile(shot, enemies)
      const previous = { x: shot.x, z: shot.z }
      shot.x += shot.vx * DT
      shot.z += shot.vz * DT
      if (Math.abs(shot.x) > HALF_SIZE || Math.abs(shot.z) > HALF_SIZE || blocked(previous, shot)) return false
      if (shot.owner === 'enemy') {
        if (!touches(previous, shot, player, PLAYER_RADIUS + 0.1)) return true
        this.hitPlayer(shot.damage)
        return false
      }
      for (const enemy of enemies) {
        if (enemy.hp <= 0 || shot.hitIds.includes(enemy.id)) continue
        // A point-blank enemy can be between the shooter and the muzzle on the launch tick.
        const radius = enemyRadius(enemy) + 0.1
        const muzzleContact = index >= inFlight && touches(player, previous, enemy, radius)
        if (!muzzleContact && !touches(previous, shot, enemy, radius)) continue
        shot.hitIds.push(enemy.id)
        this.hitEnemy(enemy, shot)
        if (shot.hitIds.length > (shot.pierce ?? 0)) return false
      }
      return true
    })
  }

  private hitPlayer(damage: number) {
    const player = this.state.player
    if (player.roll > 0 || player.hp <= 0 || player.lastStand > 0) return
    const { x, z, hp } = player
    const blockedDamage = absorbShield(player, damage)
    if (blockedDamage > 0 && player.shield === 0) {
      this.events.push({ type: 'player_armor_break', x, z })
      this.events.push({
        type: 'combat_report', warning: 'player_armor_break', x, z, message: '护盾破防 · 速寻掩体翻滚！',
      })
    }
    const rawHpDamage = damage - blockedDamage
    if (rawHpDamage > 0) {
      const appliedHpDamage = Math.min(rawHpDamage, player.maxHp * 0.35) * (player.hurtGuard > 0 ? 0.35 : 1)
      const floorHp = lastStandFloor(player.maxHp)
      if (player.lastStandReady && hp > floorHp && hp - appliedHpDamage <= floorHp) {
        player.hp = floorHp
        player.lastStandReady = false
        player.lastStand = 1.35
        player.lastStandCooldown = 12
        this.events.push({ type: 'player_last_stand', x, z })
        this.events.push({
          type: 'combat_report', warning: 'player_last_stand', x, z, message: '险境保底 · 保留 10% 残血，速翻滚脱战！',
        })
      } else {
        player.hp = Math.max(0, hp - appliedHpDamage)
        player.hurtGuard = 0.22
      }
    }
    this.events.push({ type: 'player_hit', x, z, damage: blockedDamage + (hp - player.hp) })
  }

  private hitEnemy(e: Enemy, shot: Projectile) {
    const { chips, player } = this.state
    this.alertSquad(e.squadId)
    const critical = this.random() < (shot.critChance ?? WEAPONS.blaster.critChance)
    const rawDamage = shot.damage * (critical ? 1.65 : 1)
    const damage = mitigateDamage(rawDamage, e.defense, shot.armorPen ?? 0)
    const facing = Math.atan2(shot.vx, shot.vz)
    const wasArmored = e.shield > 0
    const blockedDamage = absorbShield(e, damage)
    e.hp = Math.max(0, e.hp - (damage - blockedDamage))
    const pos = { x: e.x, z: e.z, enemyId: e.id }
    this.events.push({ type: 'enemy_hit', ...pos, facing, damage, critical })
    const broken = wasArmored && !e.shield
    if (broken) {
      e.stun = 0.65
      e.burstLeft = e.telegraphLeft = 0
      if (this.state.telegraph?.enemyId === e.id) this.state.telegraph = null
      e.attackCooldown = Math.max(e.attackCooldown, ELITE_WARNING)
      this.events.push({ type: 'armor_break', ...pos })
    }
    if (chips.includes('frost')) e.slow = 2.2
    if (e.kind !== 'boss') {
      const knockback = (shot.knockback ?? WEAPONS.blaster.knockback) * (broken ? 1.5 : 1)
      e.knockX = Math.sin(facing) * knockback
      e.knockZ = Math.cos(facing) * knockback
    }
    if (player.hp > 0 && chips.includes('lifesteal')) {
      const heal = shot.weapon === 'shotgun' ? 3 : 5
      player.hp = Math.min(player.maxHp, player.hp + heal + (e.hp === 0 ? 18 : 0))
    }
    if (e.hp > 0) return
    this.events.push({ type: 'enemy_ko', ...pos, kind: e.kind })
    if (e.kind === 'boss') {
      this.state.telegraph = null
      return
    }
    const elite = e.kind === 'elite'
    player.shield = Math.min(player.maxShield, player.shield + (elite ? 5 : 2))
    if (elite) {
      if (chips.length < 4) this.events.push({ type: 'combat_report', ...pos, message: '精英歼灭 · 护盾充能！' })
      this.queueChip()
    }
  }

  private countdown() {
    const { extraction, player } = this.state
    if (!extraction?.active) return
    if (extraction.remaining > TOLERANCE) return
    extraction.remaining = 0
    const pad = EXTRACT_PADS.find(p => p.id === extraction.padId)!
    extraction.active = false
    if (player.hp <= 0) return
    if (distance(player, pad) <= pad.radius) this.settle(true)
    else this.state.extraction = null
  }

  private settle(won: boolean) {
    const { player, backpack, safebox, extraction } = this.state
    const secured = safebox ? [safebox] : []
    const items = [...secured, ...backpack]
    const kept = won ? items : secured
    const baseValue = totalValue(kept)
    const multiplier = won ? 1.5 : 1
    const earned = Math.round(baseValue * this.stats.sellMultiplier * multiplier)
    const unlocked: BigGoldId[] = []
    for (const { bigGoldId } of kept) {
      if (bigGoldId && !this.profile.codex.includes(bigGoldId)) {
        this.profile.codex.push(bigGoldId)
        unlocked.push(bigGoldId)
      }
    }
    this.profile.gold += earned
    if (!won) {
      this.state.nearMiss = {
        secondsRemaining: extraction?.remaining ?? null,
        distanceToBeacon: Math.min(...EXTRACT_PADS.map(pad => distance(player, beaconPosition(pad)))),
        lostValue: totalValue(backpack), securedValue: baseValue,
      }
      this.state.backpack = []
    }
    if (extraction) extraction.active = false
    this.state.phase = won ? 'victory' : 'defeat'
    this.state.result = { multiplier, earned, baseValue, items, unlocked }
    this.state.channel = null
    this.events.push({ type: this.state.phase, x: player.x, z: player.z })
  }
}
