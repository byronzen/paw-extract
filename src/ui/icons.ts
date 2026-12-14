import type { LootItem } from '../game/types'
import type { WeaponId } from '../game/weapons'

const drawings = {
  coin: '<circle cx="12" cy="12" r="10" fill="#ed8610" stroke="#854213"/><circle cx="12" cy="11" r="8" fill="#ffbd15" stroke="#fff29a"/><path d="m12 5 2 4 4 .5-3 3 .5 4.5-3.5-2-3.5 2 .5-4.5-3-3L10 9Z" fill="#fff6a5" stroke="none"/>',
  book: '<path d="M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15"/><path d="m6 9 2 1m-2 3 2 1m8-4 2-1m-2 5 2-1"/>',
  wrench: '<path d="M14 3a6 6 0 0 0-4 8L3 18a2.4 2.4 0 0 0 3 3l7-7a6.2 6.2 0 0 0 8-7l-4.5 4-3.5-3.5L17 3Z" fill="currentColor"/>',
  go: '<path d="m3 3 9 9-9 9h6l9-9-9-9Z" fill="currentColor" stroke="none"/><path d="m14 4 8 8-8 8" stroke-width="3"/>',
  sound: '<path d="M3 9h4l6-5v16l-6-5H3Z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
  mute: '<path d="M3 9h4l6-5v16l-6-5H3Z" fill="currentColor"/><path d="m17 9 5 6m0-6-5 6"/>',
  close: '<path d="m5 5 14 14M5 19 19 5" stroke-width="3.5"/>',
  orbit: '<path d="M7 7C-2 10 0 17 12 17c12 0 14-7 5-10m-8 7 3 3-3 3"/><circle cx="12" cy="9" r="3" fill="currentColor"/>',
  pack: '<path d="M9 5V2h6v3M5 20V9q0-4 4-4h6q4 0 4 4v11a2 2 0 0 1-2 2H7q-2 0-2-2ZM8 21v-6h8v6M2 12v6m20-6v6M9 9h6"/>',
  safe: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="12" cy="12" r="4"/><path d="m12 12 2-3M6 20v2m12-2v2M1 8h3m-3 7h3"/>',
  armor: '<path d="m12 2 9 4v5q0 7-9 11-9-4-9-11V6Z" fill="currentColor"/><path d="M12 5v13q6-3 6-8V8Z" fill="#08284b" stroke="none"/>',
  health: '<path d="M12 21 3.5 13A5.7 5.7 0 0 1 12 5.5 5.7 5.7 0 0 1 20.5 13Z" fill="currentColor"/><path d="M8 12h8m-4-4v8" stroke="#12293f"/>',
  pin: '<path d="M12 22q-8-8-8-13a8 8 0 1 1 16 0q0 5-8 13Z"/><circle cx="12" cy="9" r="2.5"/>',
  box: '<path d="m12 2 10 5v10l-10 5-10-5V7Z"/><path d="m2 7 10 5 10-5m-10 5v10M7 4.5l10 5v4"/>',
  lock: '<rect x="4" y="10" width="16" height="12" rx="3" fill="currentColor"/><path d="M7 10V7a5 5 0 0 1 10 0v3" stroke-width="3"/><path d="M12 15v3" stroke="#152b40"/>',
  switch: '<path d="M2 7h19l-4-4m5 14H3l4 4" stroke-width="3"/>',
  agility: '<path d="M3 8h5M1 12h4m-2 4h5M12 4l9 8-9 8m-3-5 3-3-3-3" stroke-width="3"/>',
  roll: '<path d="M4 9a9 9 0 1 1 1 9M2 3l2 7 7-2M8 15l4-4 4 4"/>',
  fire: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/>',
  pierce: '<path d="m4 16 12-12 6-2-2 6L8 20Zm8-8 4 4M2 21l3-3M3 9l4-4m8 16 4-4"/>',
  frost: '<path d="M12 2v20M3 7l18 10M3 17 21 7M9 3l3 3 3-3M9 21l3-3 3 3M3 11l4-2-1-4m15 8-4 2 1 4M6 19l1-4-4-2m15-8-1 4 4 2"/>',
  homing: '<path d="M22 2Q11 3 7 11l-4 1-1 4 6 1 1 5 4-1 1-4Q22 13 22 2Z"/><circle cx="15.5" cy="8.5" r="1.5"/><path d="M6 18l-4 4"/>',
  lifesteal: '<path d="M12 2Q4 11 4 14a8 8 0 1 0 16 0q0-3-8-12Z"/><path d="M8 14h8m-4-4v8" stroke-width="3"/>',
  twin_fire: '<path d="m3 7 4-5 3 5v13H3Zm11 0 3-5 4 5v13h-7ZM3 9h7m4 0h7M3 17h7m4 0h7"/>',
  harbor_crown: '<path d="m2 6 5 4 5-7 5 7 5-4-2 11H4Zm3 14h14"/><path d="m12 10 2 2-2 2-2-2Z" fill="currentColor"/>',
  golden_lucky_cat: '<path d="M3 13V3l6 4q3-1 6 0l6-4v10c0 11-18 11-18 0Z"/><path d="m6 13 2-1 1 1m6 0 1-1 2 1m-8 3 2 1 2-1"/>',
  captain_helm: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v9m0 4v9M1 12h9m4 0h9M4 4l6 6m4 4 6 6M4 20l6-6m4-4 6-6"/>',
  mithril_compass: '<circle cx="12" cy="12" r="10"/><path d="m17.5 6.5-3 8-8 3 3-8Z"/><path d="m9.5 9.5 8-3-3 8Z" fill="currentColor"/>',
  gem: '<path d="M2 9 7 4h10l5 5-10 12Zm0 0h20M12 4l-4 5 4 12 4-12Z"/>',
  beacon: '<path d="m6 22 6-12 6 12m-10-4h8M7 4a6 6 0 0 0 0 8m10-8a6 6 0 0 1 0 8M4 1a10 10 0 0 0 0 14M20 1a10 10 0 0 1 0 14"/><circle cx="12" cy="8" r="1.5" fill="currentColor"/>',
  crab: '<path d="M5 13C1 12 1 7 3 4l2 4 3-3c2 6-2 7-3 8Zm14 0c4-1 4-6 2-9l-2 4-3-3c-2 6 2 7 3 8ZM5 12h14v6l-3 2H8l-3-2Z"/><path d="M5 15H3l-2 2m4 1-3 3m17-6h2l2 2m-4 1 3 3M9 15h1m4 0h1"/>',
  retry: '<path d="M4 9a9 9 0 1 1 1 9M2 3l2 7 7-2" stroke-width="3"/>',
}

export type Icon = keyof typeof drawings

export function icon(name: Icon): string {
  return `<svg class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">${drawings[name]}</svg>`
}

const silhouettes: Record<WeaponId, string> = {
  blaster: `<path d="M2 9h8l3 2h3V8h18v2h9V8h3v6h-3v-1h-9v2h-7l3 6-5 2-3-8h-3l-2 7h-5l2-7H9l-7 3z"/>
    <path d="M17 7V4h8v3M31 7V5h2v2"/><path class="cut" d="M19 11h4m4 0h4"/>`,
  shotgun: `<path d="M1 14h7l5-5h10V7h23v4H25v4h-8l-1 2H9l-6 4H1z"/>
    <path d="M25 12h18v2H25zM23 12h14v5H23zM13 16l1 4h5v-4" fill="none"/>
    <path class="cut" d="M26 13v1m3-1v1m3-1v1m3-1v1"/>`,
  volt_smg: `<path d="M5 8h8v2h3V7h17l3 3h6v5h-9l-2 7h-5l1-7h-6l-2 8h-6l2-9h-4l-6 3z"/>
    <path d="M18 7V4h8v3M34 9V6h2v3"/><path class="cut" d="m26 8-4 4h5l-3 4"/>`,
  rail_sniper: `<path d="M1 11h13V9h16v2h13V9h4v6h-4v-2H30v2h-5v5h-6v-5h-3l-2 6h-4l1-6H8l-7 3z"/>
    <path d="M12 3h4v1h7V3h5v5h-5V7h-7v1h-4zM30 15l4 6m-4-6-1 6"/><path class="cut" d="M16 12h10"/>`,
}

export function weaponIcon(id: WeaponId): string {
  return `<svg class="weapon-icon" viewBox="0 0 48 26" aria-hidden="true" fill="currentColor"
    stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">${silhouettes[id]}</svg>`
}

export function lootIcon(item: LootItem): string {
  return icon(item.bigGoldId ?? (item.rarity === 'epic' ? 'gem' : 'box'))
}

export const portrait = `<svg class="portrait" viewBox="0 0 100 100" fill="none" stroke="#10263d" stroke-width="5" stroke-linejoin="round" aria-hidden="true">
  <path d="M9 31 50 9l41 22v33Q83 85 50 96 17 85 9 64Z" fill="#19b5ed"/>
  <path d="m16 56 34 30 34-30v9Q73 82 50 88 27 82 16 65Z" fill="#09629b" stroke="none"/>
  <path d="M16 41Q13 23 18 5q16 3 23 17 9-3 18 0Q67 8 82 5q5 18 2 36l8 18q-8 21-42 27Q16 80 8 59Z" fill="#ff9526"/>
  <path d="m22 16 3 15 9-5Zm56 0-3 15-9-5Z" fill="#a24d32" stroke="none"/>
  <path d="M14 57q14-5 24 2l12-9 12 9q10-7 24-2-6 18-36 26-30-8-36-26Z" fill="#fff3cf" stroke="none"/>
  <path d="M14 36Q28 24 50 34q22-10 36 2l-4 16q-17 8-25-4l-7-6-7 6q-8 12-25 4Z" fill="#093652"/>
  <path d="M21 37q10-5 22 0L30 51l-6-2Zm36 0q12-5 22 0L66 51l-6-4Z" fill="#52e3ea" stroke="none"/>
  <path d="m26 43 6-7m32 7 6-7" stroke="#edffff" stroke-width="3"/>
  <path d="M41 67q9 21 18 0" fill="#ff6962" stroke-width="3"/>
  <path d="M45 57h10l-5 5Z" fill="#10263d" stroke-width="4"/>
  <path d="M37 64q4 7 13-1 9 8 13 1" stroke-width="3" stroke-linecap="round"/>
</svg>`
