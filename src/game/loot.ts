import type { BigGoldId, Crate, LootItem, LootRarity, RunState } from './types'

export const RARITY_COLORS: Record<LootRarity, string> = {
  common: '#e2e8f0', rare: '#38bdf8', epic: '#c084fc', legendary: '#fbbf24',
}

function treasure(id: BigGoldId, name: string, value: number): LootItem {
  return { id, bigGoldId: id, name, value, rarity: 'legendary' }
}

export const BIG_GOLD: Record<BigGoldId, LootItem> = {
  golden_lucky_cat: treasure('golden_lucky_cat', '黄金招财猫', 2500),
  harbor_crown: treasure('harbor_crown', '海港皇冠', 3200),
  captain_helm: treasure('captain_helm', '船长金舵', 4000),
  mithril_compass: treasure('mithril_compass', '秘银罗盘', 5000),
}

const drops: Record<LootRarity, LootItem[]> = {
  common: [
    { id: 'ammo', name: '补给弹匣', rarity: 'common', value: 150 },
    { id: 'bandage', name: '医用急救包', rarity: 'common', value: 220 },
    { id: 'shell', name: '珊瑚贝壳', rarity: 'common', value: 300 },
  ],
  rare: [
    { id: 'pearl', name: '深海珍珠', rarity: 'rare', value: 450 },
    { id: 'toolkit', name: '精工工具箱', rarity: 'rare', value: 600 },
    { id: 'spyglass', name: '航海望远镜', rarity: 'rare', value: 750 },
  ],
  epic: [
    { id: 'medal', name: '舰长勋章', rarity: 'epic', value: 950 },
    { id: 'sapphire', name: '星海蓝宝石', rarity: 'epic', value: 1200 },
    { id: 'ingot', name: '秘银锭', rarity: 'epic', value: 1400 },
  ],
  legendary: Object.values(BIG_GOLD),
}

export function rollLoot(crate: Crate, rng: () => number): LootItem {
  if (crate.guardedBy) return { ...BIG_GOLD.mithril_compass }
  const pool = drops[crate.rarity]
  return { ...pool[Math.floor(rng() * pool.length)] }
}

export function stash(state: RunState, item: LootItem): boolean {
  const previous = state.safebox
  if (!previous || item.value > previous.value) {
    state.safebox = item
    if (!previous) return true
    item = previous
  }
  const pack = state.backpack
  if (pack.length < state.capacity) {
    pack.push(item)
    return true
  }
  // On overflow, replace the lowest-value piece. Never evict the new safe item.
  const cheapest = pack.reduce((i, entry, j) => entry.value < pack[i].value ? j : i, 0)
  if (item.value <= pack[cheapest].value) return state.safebox !== previous
  pack[cheapest] = item
  return true
}

export function totalValue(items: LootItem[]) {
  return items.reduce((sum, item) => sum + item.value, 0)
}
