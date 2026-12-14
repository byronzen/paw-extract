import { blocked, constrainActor, distance, HALF_SIZE } from './map'
import type { BossTelegraph, Enemy, EnemyKind, EnemyRole, Projectile, Vec2 } from './types'
import { WEAPONS } from './weapons'

export const DT = 1 / 60
export const ROLL_DURATION = 0.32
export const PLAYER_RADIUS = 0.48
export const BLASTER_MUZZLE = {
  x: WEAPONS.blaster.muzzleX, y: WEAPONS.blaster.muzzleY, z: WEAPONS.blaster.muzzleZ,
} as const
export const ELITE_WARNING = 0.38
export const ELITE_SPREAD = Math.PI / 30
const radii = { raider: 0.48, elite: 0.63, boss: 1.25 }
export const enemyRadius = (enemy: Enemy) => radii[enemy.kind]

export function mitigateDamage(raw: number, defense: number, armorPen = 0): number {
  const effectiveDefense = Math.max(0, defense * (1 - armorPen))
  return Math.max(2, raw * (100 / (100 + effectiveDefense)))
}

export function lastStandFloor(maxHp: number): number {
  return Math.ceil(maxHp * 0.10)
}

const enemyStats = {
  raider: { hp: 165, shield: 0, defense: 45 },
  elite: { hp: 360, shield: 210, defense: 90 },
  boss: { hp: 1800, shield: 420, defense: 145 },
}

export function createEnemy(
  id: string, kind: EnemyKind, at: Vec2 & { squadId?: string; role?: EnemyRole }, rng: () => number,
): Enemy {
  const { hp, shield, defense } = enemyStats[kind]
  return {
    id, kind, x: at.x, z: at.z, home: { x: at.x, z: at.z },
    squadId: at.squadId ?? id, role: at.role ?? (kind === 'raider' ? 'rusher' : 'anchor'),
    alerted: 0, stun: 0, telegraphLeft: 0, telegraphFacing: 0, bossStageTwo: false,
    hp, maxHp: hp, shield, maxShield: shield, defense, vx: 0, vz: 0, facing: 0,
    knockX: 0, knockZ: 0, slow: 0, hitFlash: 0, burstLeft: 0,
    patrolOffset: rng() * Math.PI * 2, attackCooldown: 0.6 + rng() * 0.45, nextAttack: 'sweep',
  }
}

export function facingTo(from: Vec2, to: Vec2) {
  return Math.atan2(to.x - from.x, to.z - from.z)
}

export function nearestTarget(origin: Vec2, enemies: Enemy[], range: number, exclude: string[] = []) {
  let nearest: Enemy | undefined
  for (const e of enemies) {
    if (e.hp <= 0 || exclude.includes(e.id)) continue
    const d = distance(origin, e)
    if (d > range || blocked(origin, e)) continue
    nearest = e
    range = d
  }
  return nearest
}

export function steerMissile(bullet: Projectile, enemies: Enemy[]) {
  const target = nearestTarget(bullet, enemies, 5.5, bullet.hitIds)
  if (!target) return
  const direction = Math.atan2(bullet.vx, bullet.vz)
  const delta = facingTo(bullet, target) - direction
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta))
  const angle = direction + Math.max(-5 * DT, Math.min(5 * DT, turn))
  const speed = Math.hypot(bullet.vx, bullet.vz)
  bullet.vx = Math.sin(angle) * speed
  bullet.vz = Math.cos(angle) * speed
}

export function touches(start: Vec2, end: Vec2, target: Vec2, radius: number) {
  const dx = end.x - start.x
  const dz = end.z - start.z
  const projection = ((target.x - start.x) * dx + (target.z - start.z) * dz) / (dx * dx + dz * dz || 1)
  const t = Math.max(0, Math.min(1, projection))
  return Math.hypot(target.x - start.x - dx * t, target.z - start.z - dz * t) <= radius
}

export function moveEnemy(enemy: Enemy, target: Vec2, speed: number) {
  const angle = facingTo(enemy, target)
  const velocity = Math.min(speed, distance(enemy, target) / DT) * (enemy.slow > 0 ? 0.62 : 1)
  enemy.vx = Math.sin(angle) * velocity + enemy.knockX
  enemy.vz = Math.cos(angle) * velocity + enemy.knockZ
  enemy.x += enemy.vx * DT
  enemy.z += enemy.vz * DT
  enemy.knockX *= 0.78
  enemy.knockZ *= 0.78
  constrainActor(enemy, enemyRadius(enemy))
}

export function warnAttack(boss: Enemy, player: Vec2): BossTelegraph {
  const kind = boss.nextAttack
  const duration = kind === 'sweep' ? 1.05 : 1.4
  const points: Vec2[] = []
  if (kind === 'mortar') {
    for (const offset of [0, -3.4, 3.4]) {
      const x = player.x + Math.cos(boss.facing) * offset
      const z = player.z - Math.sin(boss.facing) * offset
      points.push({
        x: Math.max(-HALF_SIZE, Math.min(HALF_SIZE, x)),
        z: Math.max(-HALF_SIZE, Math.min(HALF_SIZE, z)),
      })
    }
  }
  return {
    kind, enemyId: boss.id, x: boss.x, z: boss.z, facing: boss.facing,
    points, duration, remaining: duration, radius: kind === 'sweep' ? 7.5 : 1.95,
    angle: 65 * Math.PI / 180,
  }
}

export function inBlast(attack: BossTelegraph, target: Vec2): boolean {
  if (attack.kind === 'mortar') return attack.points.some(center => distance(center, target) <= attack.radius)
  const delta = facingTo(attack, target) - attack.facing
  return distance(attack, target) <= attack.radius && Math.cos(delta) >= Math.cos(attack.angle / 2)
}
