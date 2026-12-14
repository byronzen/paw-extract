import { BIG_GOLD } from './loot'
import type { BigGoldId, Profile, UpgradeTrackId } from './types'
import { calculateWeaponStats, WEAPON_IDS, WEAPONS } from './weapons'

export const EQUIPMENT_TRACKS = ['pack', 'armor', 'agility'] as const
export const TRACKS: UpgradeTrackId[] = [...WEAPON_IDS.map(id => WEAPONS[id].track), ...EQUIPMENT_TRACKS]
export const MAX_RANK = 5

export function createProfile(): Profile {
  return {
    gold: 1200,
    upgrades: { weapon: 0, shotgun: 0, volt_smg: 0, rail_sniper: 0, pack: 0, armor: 0, agility: 0 },
    codex: [],
  }
}

type BaseRanks = Pick<Profile['upgrades'], 'weapon' | 'pack' | 'armor' | 'agility'>

export function calculateStats({ weapon, pack, armor, agility }: Profile['upgrades'] | BaseRanks) {
  const { damage, fireRate } = calculateWeaponStats('blaster', weapon)
  return {
    damage, fireRate,
    capacity: 6 + pack,
    sellMultiplier: 1 + 0.12 * pack,
    maxHp: 120 + 25 * armor,
    maxShield: 12 + 4 * armor,
    rollCooldown: 2.4 * (1 - 0.12 * agility),
    openTime: 1.2 * (1 - 0.14 * agility),
  }
}

const goldenWeaponPrices = [600, 1200, 2000, 3000, 4300]
const prices: Record<UpgradeTrackId, readonly number[]> = {
  weapon: [600, 1600, 3200, 5400, 8000],
  shotgun: goldenWeaponPrices,
  volt_smg: goldenWeaponPrices,
  rail_sniper: goldenWeaponPrices,
  pack: [500, 1200, 2400, 4500, 6800],
  armor: [550, 1400, 2900, 4800, 7200],
  agility: [450, 1100, 2200, 4000, 6500],
}

export function upgradeCost(id: UpgradeTrackId, currentRank: number): number {
  return prices[id][currentRank] ?? Infinity
}

export function serializeProfile(profile: Profile): string {
  return JSON.stringify(profile)
}

export function deserializeProfile(text: string | null): Profile {
  const profile = createProfile()
  if (!text) return profile
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return profile
  }
  if (!value || typeof value !== 'object') return profile
  if ('gold' in value && typeof value.gold === 'number' && Number.isSafeInteger(value.gold) && value.gold >= 0) {
    profile.gold = value.gold
  }
  if ('upgrades' in value && value.upgrades && typeof value.upgrades === 'object') {
    const ranks = value.upgrades as Record<string, unknown>
    for (const key of TRACKS) {
      const rank = ranks[key]
      if (typeof rank === 'number' && Number.isInteger(rank)) {
        profile.upgrades[key] = Math.max(0, Math.min(MAX_RANK, rank))
      }
    }
  }
  if ('codex' in value && Array.isArray(value.codex)) {
    const ids = value.codex.filter((id): id is BigGoldId =>
      typeof id === 'string' && Object.hasOwn(BIG_GOLD, id))
    profile.codex = [...new Set(ids)]
  }
  return profile
}
