import type { Crate, Enemy, LootRarity, PadId, Vec2, ZoneId } from './types'

export const HALF_SIZE = 34
export const START = { x: -10, z: 26 }
export const VAULT_BOUNDS = { minX: -14, maxX: 14, minZ: -14, maxZ: 14 }
export const BOSS_BOUNDS = { minX: 12, maxX: 34, minZ: -34, maxZ: -14 }
export const EXTRACT_PADS: (Vec2 & { id: PadId; radius: number; name: string })[] = [
  { id: 'extract_nw', name: '西北撤离坪', x: -25, z: -24, radius: 4.8 },
  { id: 'extract_east', name: '东侧撤离坪', x: 26, z: 7, radius: 4.8 },
]

export function beaconPosition(pad: Vec2): Vec2 {
  return { x: pad.x + 3.25, z: pad.z - 1.65 }
}

export function deckHeight(_x: number, _z: number): number {
  return 0
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z)
}

export function getZone(x: number, z: number): ZoneId {
  const pad = EXTRACT_PADS.find(p => distance(p, { x, z }) <= p.radius)
  if (pad) return pad.id
  if (x >= BOSS_BOUNDS.minX && z <= BOSS_BOUNDS.maxZ) return 'boss_pad'
  if (x >= VAULT_BOUNDS.minX && x <= VAULT_BOUNDS.maxX &&
      z >= VAULT_BOUNDS.minZ && z <= VAULT_BOUNDS.maxZ) return 'central_vault'
  return 'outer_pier'
}

const orange = '#f97316'
const blue = '#0ea5e9'
const yellow = '#facc15'
const mint = '#2dd4a2'

function container(x: number, z: number, width: number, depth: number, color: string) {
  return { x, z, width, depth, height: 2.25, color }
}

export const CONTAINERS = [
  container(-19, 25, 2.4, 5.8, orange), container(-6, 19, 6, 2.4, blue),
  container(-1, 29, 5.8, 2.4, yellow), container(10, 22, 2.4, 6, mint),
  container(24, 23, 6.4, 2.4, orange), container(-28, 10, 5.6, 2.4, blue),
  container(-21, 1, 2.4, 6, yellow), container(-26, -12, 6, 2.4, mint),
  container(-10, -24, 2.4, 6, orange), container(3, -21, 6, 2.4, blue),
  container(-9, 8, 6.4, 2.4, orange), container(1, 9.5, 2.4, 6, mint),
  container(9.8, 8, 5.8, 2.4, yellow), container(-10, -1, 2.4, 6, blue),
  container(-4.8, -1.4, 2.4, 5, yellow), container(3.8, 4.6, 4.8, 2.4, orange),
  container(10.4, -2.5, 2.4, 6, mint), container(3.5, -3, 2.4, 3.2, blue),
  container(-7.2, -10.5, 6.4, 2.4, mint), container(1.5, -9.5, 5.8, 2.4, orange),
  container(10.2, -10.6, 5.4, 2.4, yellow), container(18.5, -7, 2.4, 6, blue),
  container(29.5, -3.5, 4.5, 2.4, orange), container(21, 16.5, 5.8, 2.4, blue),
]

function crate(id: string, x: number, z: number, rarity: LootRarity, guardedBy?: string): Crate {
  return { id, x, z, rarity, opened: false, guardedBy }
}

export const CRATES = [
  crate('supply-1', -8.35, 25.15, 'common'), crate('supply-2', -15.5, 19.5, 'rare'),
  crate('supply-3', 5, 20, 'rare'), crate('supply-4', 18, 26, 'common'),
  crate('supply-5', -24, 15, 'common'), crate('supply-6', -25, -4, 'rare'),
  crate('supply-7', -17.5, -15, 'rare'), crate('supply-8', -4, -25, 'common'),
  crate('supply-9', 23.5, -4, 'rare'), crate('supply-10', 12, 15.5, 'common'),
  crate('vault-1', -4, 4, 'epic'), crate('vault-2', 6, -6, 'epic'),
  crate('vault-gold', 3.2, 0, 'legendary'), crate('crab-gold', 25, -26, 'legendary', 'crab'),
  crate('pier-gold', -21, 7.5, 'legendary'), crate('dock-east-gold', 21.5, 11.5, 'legendary'),
]

export const SPAWNS: Pick<Enemy, 'id' | 'kind' | 'x' | 'z' | 'squadId' | 'role'>[] = [
  { id: 'pier-1', kind: 'raider', x: -14, z: 21, squadId: 'south', role: 'flanker' },
  { id: 'pier-2', kind: 'raider', x: -2.5, z: 23, squadId: 'south', role: 'rusher' },
  { id: 'pier-3', kind: 'raider', x: 14, z: 25, squadId: 'south', role: 'flanker' },

  { id: 'elite-west', kind: 'elite', x: -19, z: 6.2, squadId: 'west', role: 'anchor' },
  { id: 'pier-4', kind: 'raider', x: -23, z: 12, squadId: 'west', role: 'flanker' },
  { id: 'west-r1', kind: 'raider', x: -17.5, z: 10, squadId: 'west', role: 'rusher' },

  { id: 'elite-1', kind: 'elite', x: -1, z: -3.5, squadId: 'vault-west', role: 'anchor' },
  { id: 'vault-r1', kind: 'raider', x: -6.4, z: 5.3, squadId: 'vault-west', role: 'flanker' },
  { id: 'vault-r2', kind: 'raider', x: -2, z: 1.5, squadId: 'vault-west', role: 'rusher' },

  { id: 'elite-2', kind: 'elite', x: 8, z: 3, squadId: 'vault-east', role: 'anchor' },
  { id: 'vault-r3', kind: 'raider', x: 6.7, z: -2.1, squadId: 'vault-east', role: 'flanker' },
  { id: 'vault-r4', kind: 'raider', x: 2, z: 1.8, squadId: 'vault-east', role: 'rusher' },

  { id: 'elite-east', kind: 'elite', x: 19.75, z: 8.5, squadId: 'east', role: 'anchor' },
  { id: 'pier-8', kind: 'raider', x: 16, z: 12, squadId: 'east', role: 'flanker' },
  { id: 'east-r2', kind: 'raider', x: 25, z: 13.5, squadId: 'east', role: 'rusher' },

  { id: 'elite-north', kind: 'elite', x: -19.5, z: -16.5, squadId: 'north', role: 'anchor' },
  { id: 'pier-5', kind: 'raider', x: -25, z: -8, squadId: 'north', role: 'flanker' },
  { id: 'pier-6', kind: 'raider', x: -9, z: -17, squadId: 'north', role: 'rusher' },

  { id: 'elite-boss', kind: 'elite', x: 17.2, z: -22.5, squadId: 'boss', role: 'anchor' },
  { id: 'pier-7', kind: 'raider', x: 23, z: -15.5, squadId: 'boss', role: 'flanker' },
  { id: 'crab', kind: 'boss', x: 22, z: -23, squadId: 'boss', role: 'anchor' },
]

export const ENEMY_LIMIT = SPAWNS.length + 6

function clamp(value: number, limit: number) {
  return Math.max(-limit, Math.min(limit, value))
}

// Resolve the shortest penetration along the contact normal so tangential
// movement is conserved around flat faces and rounded corners.
export function constrainActor(actor: Vec2, radius: number, crates: readonly Crate[] = []) {
  actor.x = clamp(actor.x, HALF_SIZE - radius)
  actor.z = clamp(actor.z, HALF_SIZE - radius)
  for (const box of CONTAINERS) {
    const x = actor.x - box.x
    const z = actor.z - box.z
    const dx = x - clamp(x, box.width / 2)
    const dz = z - clamp(z, box.depth / 2)
    const d2 = dx * dx + dz * dz
    if (d2 >= radius * radius) continue
    if (d2 > 0) {
      const correction = radius / Math.sqrt(d2) - 1
      actor.x += dx * correction
      actor.z += dz * correction
    } else if (box.width / 2 - Math.abs(x) < box.depth / 2 - Math.abs(z)) {
      actor.x = box.x + (x < 0 ? -1 : 1) * (box.width / 2 + radius)
    } else {
      actor.z = box.z + (z < 0 ? -1 : 1) * (box.depth / 2 + radius)
    }
  }
  for (const pad of EXTRACT_PADS) keepClear(actor, beaconPosition(pad), radius + 0.57)
  for (const crate of crates) {
    if (!crate.opened) keepClear(actor, crate, radius + 0.48)
  }
}

function keepClear(actor: Vec2, object: Vec2, reach: number) {
  const dx = actor.x - object.x
  const dz = actor.z - object.z
  const squared = dx * dx + dz * dz
  if (squared >= reach * reach) return
  if (squared < 1e-8) {
    actor.z = object.z + reach
    return
  }
  const scale = reach / Math.sqrt(squared)
  actor.x = object.x + dx * scale
  actor.z = object.z + dz * scale
}

// A segment and a rectangle intersect if their projections overlap on x, z
// and the segment normal. Use the same cover test for AI and projectiles.
export function blocked(a: Vec2, b: Vec2): boolean {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const midX = a.x + b.x
  const midZ = a.z + b.z
  return CONTAINERS.some(box => {
    const x = midX - 2 * box.x
    const z = midZ - 2 * box.z
    return Math.abs(x) <= box.width + Math.abs(dx) &&
      Math.abs(z) <= box.depth + Math.abs(dz) &&
      Math.abs(x * dz - z * dx) <= box.width * Math.abs(dz) + box.depth * Math.abs(dx)
  })
}
