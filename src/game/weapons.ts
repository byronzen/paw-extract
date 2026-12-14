export type WeaponId = 'blaster' | 'shotgun' | 'volt_smg' | 'rail_sniper'
export type WeaponTrackId = 'weapon' | Exclude<WeaponId, 'blaster'>

export const WEAPON_IDS: readonly WeaponId[] = ['blaster', 'shotgun', 'volt_smg', 'rail_sniper']
export const GOLDEN_WEAPON_POOL: readonly WeaponId[] = ['shotgun', 'volt_smg', 'rail_sniper']

interface WeaponDefinition {
  id: WeaponId
  name: string
  modelId: 'tactical_blaster' | 'weapon_shotgun' | 'weapon_volt_smg' | 'weapon_rail_sniper'
  track: WeaponTrackId
  accent: string
  gripStyle: 'one_handed' | 'two_handed'
  damage: number
  armorPen: number
  fireRate: number
  pellets: number
  spread: number
  speed: number
  life: number
  critChance: number
  pierce: number
  knockback: number
  moveBonus: number
  muzzleX: number
  muzzleY: number
  muzzleZ: number
  muzzleYaw: number
  switchDuration: number
  damagePerRank: number
  fireRatePerRank: number
}

export const WEAPONS = {
  blaster: {
    id: 'blaster', name: '海港突击枪', modelId: 'tactical_blaster', track: 'weapon', accent: '#ffb109',
    gripStyle: 'two_handed', muzzleX: -0.183, muzzleY: 0.659, muzzleZ: 0.905, muzzleYaw: 0.02, switchDuration: 0.36,
    damage: 15.5, fireRate: 4.8, pellets: 1, spread: 0, speed: 28, life: 0.68, critChance: 0.12,
    armorPen: 0, pierce: 0, knockback: 3.6, moveBonus: 0,
    damagePerRank: 0.14, fireRatePerRank: 0.08,
  },
  shotgun: {
    id: 'shotgun', name: '暴风霰弹炮', modelId: 'weapon_shotgun', track: 'shotgun', accent: '#ff6b35',
    gripStyle: 'two_handed', muzzleX: -0.193, muzzleY: 0.619, muzzleZ: 0.921, muzzleYaw: 0.02, switchDuration: 0.46,
    damage: 10, fireRate: 1.45, pellets: 5, spread: 0.28, speed: 24, life: 0.42, critChance: 0.14,
    armorPen: 0, pierce: 0, knockback: 6.8, moveBonus: 0,
    damagePerRank: 0.13, fireRatePerRank: 0.07,
  },
  volt_smg: {
    id: 'volt_smg', name: '电弧冲锋枪', modelId: 'weapon_volt_smg', track: 'volt_smg', accent: '#38e8ff',
    gripStyle: 'one_handed', muzzleX: -0.298, muzzleY: 0.662, muzzleZ: 0.850, muzzleYaw: 0, switchDuration: 0.44,
    damage: 8.8, fireRate: 9.8, pellets: 1, spread: 0.065, speed: 31, life: 0.56, critChance: 0.15,
    armorPen: 0, pierce: 0, knockback: 2.3, moveBonus: 0.35,
    damagePerRank: 0.14, fireRatePerRank: 0.08,
  },
  rail_sniper: {
    id: 'rail_sniper', name: '金港重狙炮', modelId: 'weapon_rail_sniper', track: 'rail_sniper', accent: '#facc15',
    gripStyle: 'two_handed', muzzleX: -0.221, muzzleY: 0.601, muzzleZ: 1.140, muzzleYaw: 0.01, switchDuration: 0.52,
    damage: 46, fireRate: 1.5, pellets: 1, spread: 0, speed: 44, life: 0.88, critChance: 0.28,
    armorPen: 0.25, pierce: 2, knockback: 5.2, moveBonus: 0,
    damagePerRank: 0.15, fireRatePerRank: 0.07,
  },
} as const satisfies Record<WeaponId, WeaponDefinition>

export function calculateWeaponStats(id: WeaponId, rank: number): WeaponDefinition {
  const base = WEAPONS[id]
  return {
    ...base,
    damage: base.damage * (1 + base.damagePerRank * rank),
    fireRate: base.fireRate * (1 + base.fireRatePerRank * rank),
    pellets: id === 'shotgun' && rank >= 4 ? 6 : base.pellets,
    spread: id === 'shotgun' ? base.spread * (1 - 0.04 * rank) : base.spread,
    critChance: id === 'rail_sniper' ? base.critChance + 0.03 * rank : base.critChance,
  }
}
