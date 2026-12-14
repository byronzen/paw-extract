import type { WeaponId, WeaponTrackId } from './weapons'

export type GamePhase = 'title' | 'workshop' | 'raid' | 'chip_select' | 'victory' | 'defeat'
export type PadId = 'extract_nw' | 'extract_east'
export type ZoneId = 'outer_pier' | 'central_vault' | 'boss_pad' | PadId
export type LootRarity = 'common' | 'rare' | 'epic' | 'legendary'
export type BigGoldId = 'golden_lucky_cat' | 'harbor_crown' | 'captain_helm' | 'mithril_compass'
export type TacticalChipId = 'pierce' | 'frost' | 'homing' | 'lifesteal' | 'twin_fire'
export type UpgradeTrackId = WeaponTrackId | 'pack' | 'armor' | 'agility'
export type EnemyKind = 'raider' | 'elite' | 'boss'
export type EnemyRole = 'anchor' | 'flanker' | 'rusher'

export interface Vec2 {
  x: number
  z: number
}

export interface Profile {
  gold: number
  upgrades: Record<UpgradeTrackId, number>
  codex: BigGoldId[]
}

export interface LootItem {
  id: string
  name: string
  rarity: LootRarity
  value: number
  bigGoldId?: BigGoldId
}

export interface SimInput {
  moveX?: number
  moveZ?: number
  forwardHeld?: boolean
  switchWeapon?: WeaponId | 'next'
  aimX?: number
  aimZ?: number
  fire?: boolean
  roll?: boolean
  interact?: boolean
  autoAim?: boolean
}

interface Actor extends Vec2 {
  vx: number
  vz: number
  facing: number
  hp: number
  maxHp: number
  shield: number
  maxShield: number
  hitFlash: number
}

export interface Player extends Actor {
  hurtGuard: number
  lastStand: number
  lastStandCooldown: number
  lastStandReady: boolean
  roll: number
  rollCooldown: number
  rollCooldownMax: number
  fireCooldown: number
  combatAimLock: number
  sprintHold: number
  sprinting: boolean
  sprintBlend: number
}

export interface Enemy extends Actor {
  id: string
  kind: EnemyKind
  defense: number
  squadId: string
  role: EnemyRole
  alerted: number
  stun: number
  telegraphLeft: number
  telegraphFacing: number
  bossStageTwo: boolean
  slow: number
  home: Vec2
  patrolOffset: number
  attackCooldown: number
  burstLeft: number
  nextAttack: BossTelegraph['kind']
  knockX: number
  knockZ: number
}

export interface Crate extends Vec2 {
  id: string
  rarity: LootRarity
  opened: boolean
  guardedBy?: string
}

export interface Projectile extends Vec2 {
  id: number
  vx: number
  vz: number
  owner: 'player' | 'enemy'
  weapon?: WeaponId
  armorPen?: number
  pierce?: number
  knockback?: number
  critChance?: number
  chip?: TacticalChipId
  damage: number
  life: number
  hitIds: string[]
}

export interface BossTelegraph extends Vec2 {
  enemyId: string
  kind: 'sweep' | 'mortar'
  facing: number
  radius: number
  angle: number
  points: Vec2[]
  remaining: number
  duration: number
}

export interface NearMiss {
  secondsRemaining: number | null
  distanceToBeacon: number
  lostValue: number
  securedValue: number
}

export interface RaidResult {
  multiplier: number
  earned: number
  baseValue: number
  items: LootItem[]
  unlocked: BigGoldId[]
}

export interface RunState {
  phase: GamePhase
  tick: number
  player: Player
  enemies: Enemy[]
  crates: Crate[]
  projectiles: Projectile[]
  weapons: WeaponId[]
  activeWeapon: WeaponId
  weaponSwitch: { from: WeaponId; to: WeaponId; elapsed: number; duration: number } | null
  overchargedWeapons: WeaponId[]
  chips: TacticalChipId[]
  chipChoices: TacticalChipId[]
  backpack: LootItem[]
  safebox: LootItem | null
  capacity: number
  extraction: { padId: PadId; remaining: number; active: boolean } | null
  channel: { crateId: string; elapsed: number; duration: number } | null
  telegraph: BossTelegraph | null
  nearMiss: NearMiss | null
  result: RaidResult | null
}

export type SimEvent = Vec2 & (
  | { type: 'shot'; owner: Projectile['owner']; facing: number; chip?: TacticalChipId; weapon?: WeaponId }
  | { type: 'weapon_unlock'; weapon: WeaponId }
  | { type: 'weapon_switch'; from: WeaponId; to: WeaponId; duration: number }
  | { type: 'combat_report'; message: string; warning?: 'player_armor_break' | 'player_last_stand' }
  | { type: 'enemy_hit'; enemyId: string; damage: number; critical: boolean; facing: number }
  | { type: 'armor_break'; enemyId: string }
  | { type: 'enemy_ko'; enemyId: string; kind: EnemyKind }
  | { type: 'player_hit'; damage: number }
  | { type: 'player_armor_break' }
  | { type: 'player_last_stand' }
  | { type: 'dodge'; facing: number }
  | { type: 'crate_channel'; crateId: string }
  | { type: 'loot_open'; crateId: string; item: LootItem; weaponDrop?: WeaponId; overcharged?: WeaponId }
  | { type: 'chip_select'; chip: TacticalChipId }
  | { type: 'boss_telegraph'; kind: BossTelegraph['kind'] }
  | { type: 'boss_slam'; telegraph: BossTelegraph }
  | { type: 'extract_start'; padId: PadId }
  | { type: 'victory' }
  | { type: 'defeat' }
)
