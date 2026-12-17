import type { Profile, RunState, TacticalChipId } from '../game/types'
import { BIG_GOLD, RARITY_COLORS, totalValue } from '../game/loot'
import { calculateStats, EQUIPMENT_TRACKS, MAX_RANK, TRACKS, upgradeCost } from '../game/upgrades'
import { calculateWeaponStats, WEAPON_IDS, WEAPONS } from '../game/weapons'
import type { WeaponId } from '../game/weapons'
import { icon, lootIcon, portrait, weaponIcon } from './icons'

const equipment = { pack: '安全箱与背包', armor: '护甲生命', agility: '翻滚与开箱' }

const chips = {
  pierce: { name: '穿透弹', detail: '穿透 1 名额外敌人<br>弹速提高 20%', color: '#ffb521' },
  frost: { name: '冰霜减速', detail: '命中使敌人减速 38%<br>持续 2.2 秒', color: '#4ee4ff' },
  homing: { name: '追踪微导', detail: '弹道自动弯向<br>5.5 米内的敌人', color: '#bc91ff' },
  lifesteal: { name: '吸血续航', detail: '命中回血 5，霰弹每片 3<br>击倒额外恢复 18 点', color: '#ff758f' },
  twin_fire: { name: '双联射速', detail: '双轨发射，霰弹多 2 片<br>射速提高 22%', color: '#56e7ad' },
}

const currency = new Intl.NumberFormat('zh-CN')
export const gold = (amount: number) => `${currency.format(amount)} G`
export const FEEDBACK_LABEL = '复制战报去吐槽'

export function home(workshop: boolean) {
  return `
    <header class="brand">
      <div class="wordmark">${portrait}
        <h1>金港柴兵<small>PAW EXTRACT</small></h1>
      </div>
      <div class="account">
        <div class="balance">${icon('coin')}<strong id="gold"></strong></div>
        <div id="codex">${icon('book')}大金图鉴 <b></b></div>
      </div>
    </header>
    ${workshop ? workshopDrawer() : `
      <div class="launch">
        <button data-action="dock" class="action cyan">${icon('wrench')}码头工坊</button>
        <button data-action="start" class="action gold">出发掠金${icon('go')}</button>
      </div>`}
  `
}

function workshopDrawer() {
  return `<aside class="workshop panel" data-tab="weapons">
    <header>${icon('wrench')}<h2>码头工坊</h2>
      <div class="workshop-tabs" role="group" aria-label="升级分类">
        <button data-workshop-tab="weapons" aria-controls="weapon-tracks" aria-pressed="true">枪械</button>
        <button data-workshop-tab="gear" aria-controls="gear-tracks" aria-pressed="false">装备</button>
      </div>
      <button class="round" data-action="close" aria-label="返回码头">${icon('close')}</button>
    </header>
    <section id="weapon-tracks">
      <h3>专属枪械升级</h3>
      ${WEAPON_IDS.map(id => {
        const weapon = WEAPONS[id]
        return `<div class="track" data-gun="${id}" style="--accent:${weapon.accent}">
          <button class="track-info" data-preview="${id}" aria-label="试持${weapon.name}" title="试持${weapon.name}">
            <span class="track-icon">${weaponIcon(id)}</span>
            <strong>${weapon.name}</strong>
            <span class="levels"></span>
            <small></small><em></em>
          </button>
          <button class="buy" data-upgrade="${weapon.track}"></button>
        </div>`
      }).join('')}
    </section>
    <section id="gear-tracks">
      <h3>战术装备强化</h3>
      ${EQUIPMENT_TRACKS.map(id => `
        <div class="track">
          <div class="track-info">
            <span class="track-icon">${icon(id)}</span>
            <strong>${equipment[id]}</strong>
            <span class="levels"></span>
            <small></small>
          </div>
          <button class="buy" data-upgrade="${id}"></button>
        </div>`).join('')}
      <div class="gold-tip">${icon('box')}<div><strong>金箱掉落专属枪械</strong>
        <span>随机获得本局未持有的枪。集齐后再开金箱，当前枪械伤害 +20%。</span>
      </div></div>
    </section>
  </aside>`
}

const decimal = (value: number) => Math.round(value * 10) / 10
const panelNumber = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function weaponStats(stats: ReturnType<typeof calculateWeaponStats>) {
  const pellets = stats.pellets > 1 ? `×${stats.pellets}` : ''
  return `伤害 ${panelNumber.format(stats.damage)}${pellets} · ${panelNumber.format(stats.fireRate)} 发/秒`
}

function weaponDetail(id: WeaponId, stats: ReturnType<typeof calculateWeaponStats>) {
  const grip = stats.gripStyle === 'one_handed' ? '单手敏捷' : '双手稳固'
  switch (id) {
    case 'blaster': return `${grip} · 开局装备 · 均衡连射`
    case 'shotgun': return `${grip} · 散布 ${Math.round(stats.spread * 180 / Math.PI)}° · 强击退`
    case 'volt_smg': return `${grip} · 移速约 +${panelNumber.format(stats.moveBonus)} m/s`
    case 'rail_sniper': return `${grip} · 穿甲 ${Math.round(stats.armorPen * 100)}% · 暴击 ${Math.round(stats.critChance * 100)}%`
  }
}

function gearStats(id: keyof typeof equipment, profile: Profile, rank: number) {
  const stats = calculateStats({ ...profile.upgrades, [id]: rank })
  switch (id) {
    case 'pack': return `${stats.capacity} 格 · 售价 +${Math.round((stats.sellMultiplier - 1) * 100)}%`
    case 'armor': return `生命 ${stats.maxHp} · 护盾 ${stats.maxShield}`
    case 'agility': return `翻滚 ${decimal(stats.rollCooldown)}s · 开箱 ${decimal(stats.openTime)}s`
  }
}

export function updateTracks(root: HTMLElement, profile: Profile) {
  for (const id of TRACKS) {
    const button = root.querySelector<HTMLButtonElement>(`[data-upgrade="${id}"]`)!
    const track = button.closest('.track')!
    const rank = profile.upgrades[id]
    const max = rank === MAX_RANK
    const price = upgradeCost(id, rank)
    const nextRank = Math.min(MAX_RANK, rank + 1)
    let next: string
    if (id === 'pack' || id === 'armor' || id === 'agility') {
      next = gearStats(id, profile, nextRank)
    } else {
      const weapon = id === 'weapon' ? 'blaster' : id
      const stats = calculateWeaponStats(weapon, nextRank)
      const current = calculateWeaponStats(weapon, rank)
      const pierce = current.pierce ? ` · 穿透 ${current.pierce} 名敌人` : ''
      const preview = track.querySelector<HTMLButtonElement>('[data-preview]')!
      preview.title = `试持${current.name} · 当前 ${weaponStats(current)} · ${weaponDetail(weapon, current)}${pierce}`
      preview.setAttribute('aria-label', preview.title)
      next = weaponStats(stats)
      track.querySelector('em')!.textContent = weaponDetail(weapon, stats)
    }
    track.querySelector('.levels')!.innerHTML = `Lv.${rank}
      ${Array.from({ length: MAX_RANK }, (_, i) => `<i class="${i < rank ? 'lit' : ''}"></i>`).join('')}`
    track.querySelector('small')!.textContent = `${max ? '当前' : '下级'} ${next}`
    const label = profile.gold < price ? '金币不足' : '升级'
    button.disabled = max || profile.gold < price
    button.innerHTML = max ? '已满级' : `${label}<b>${icon('coin')}${currency.format(price)}</b>`
    const name = track.querySelector('strong')!.textContent
    button.setAttribute('aria-label', `${name} · ${max ? '已满级' : label + ' ' + gold(price)}`)
  }
}

export function raid() {
  return `
    <div id="damage"></div>
    <div class="touch" data-camera-look aria-hidden="true"></div>
    <div data-camera-reticle aria-hidden="true" hidden>
      <svg viewBox="0 0 40 40" fill="none" stroke="white" stroke-linecap="round">
        <circle cx="20" cy="20" r="11" opacity=".62"/>
        <path stroke-width="2.5" d="M20 3v9m0 16v9M3 20h9m16 0h9"/>
        <circle cx="20" cy="20" r="2.5" stroke="#162c41" fill="#ffe45e"/>
      </svg>
    </div>
    <button class="camera-switch" data-action="camera" aria-keyshortcuts="V">
      ${icon('orbit')}<span>俯瞰 360°</span> <kbd>[V]</kbd>
    </button>
    <div class="status">
      <div class="vitals panel">
        ${portrait}
        <div class="meters">
          <div class="meter health">${icon('health')}<i></i><strong></strong></div>
          <div class="meter armor">${icon('armor')}<i></i><strong></strong></div>
        </div>
      </div>
      <div class="location">
        <div class="zone">${icon('pin')}<span></span></div>
        <div id="sprint" hidden>${icon('agility')}小步奔跑</div>
      </div>
      <div class="weapon-strip">
        <div class="equipped"><strong></strong><span><kbd>F</kbd> 换枪</span></div>
        <div class="hotkeys" role="group" aria-label="切换枪械">
          ${WEAPON_IDS.map((id, i) => `
            <button data-weapon="${id}" aria-keyshortcuts="${i + 1}" style="--accent:${WEAPONS[id].accent}">
              <kbd>${i + 1}</kbd>${weaponIcon(id)}${icon('lock')}
            </button>`).join('')}
        </div>
      </div>
      <div id="chips"></div>
      <div id="combat-report" role="status" hidden></div>
    </div>
    <div class="radar">
      <canvas width="304" height="304" aria-label="战术雷达，绿色 H 为撤离坪"></canvas>
      <div>${icon('pack')}<b id="haul"></b></div>
    </div>
    <div class="warning panel" hidden>
      <div class="alarm"></div>
      <div class="bar boss-shield" hidden><i></i></div>
      <div class="bar warning-value"><i></i></div>
    </div>
    <div id="loot" role="status" hidden></div>
    <div id="interaction" hidden></div>
    <div class="cargo">
      <div class="backpack"></div>
      <div class="safe"></div>
    </div>
    <div class="keys"><kbd>WASD</kbd>移动<kbd>左键</kbd>瞄射<kbd>空格</kbd><span id="roll-tip"></span></div>
    <div class="touch">
      <button data-touch-control="joystick" aria-label="移动摇杆"><i></i></button>
      <button data-touch-control="interact">${icon('box')}<span>交互</span></button>
      <button data-touch-control="weapon">${icon('switch')}<span>换枪</span></button>
      <button data-touch-control="roll">${icon('roll')}<span>翻滚</span></button>
      <button data-touch-control="fire">${icon('fire')}<span>开火</span></button>
    </div>
  `
}

export function updateWeapons(root: HTMLElement, state: RunState) {
  const { activeWeapon, overchargedWeapons, weapons } = state
  const equipped = WEAPONS[activeWeapon]
  const strip = root.querySelector<HTMLElement>('.weapon-strip')!
  strip.style.setProperty('--accent', equipped.accent)
  strip.classList.toggle('switching', !!state.weaponSwitch)
  const bonus = overchargedWeapons.includes(activeWeapon) ? ' · 超频 +20%' : ''
  strip.querySelector('strong')!.textContent = equipped.name + bonus
  const touch = root.querySelector<HTMLElement>('[data-touch-control="weapon"]')!
  touch.style.setProperty('--accent', equipped.accent)
  touch.setAttribute('aria-label', `换枪，当前${equipped.name}`)
  for (const id of WEAPON_IDS) {
    const button = strip.querySelector<HTMLButtonElement>(`[data-weapon="${id}"]`)!
    const charged = overchargedWeapons.includes(id)
    button.disabled = !weapons.includes(id)
    button.title = WEAPONS[id].name + (button.disabled ? ' · 开金箱获取' : charged ? ' · 超频 +20%' : '')
    button.setAttribute('aria-label', button.title)
    button.setAttribute('aria-pressed', String(id === activeWeapon))
    button.classList.toggle('overcharged', charged)
  }
}

export function updateInventory(root: HTMLElement, state: RunState) {
  const safe = state.safebox
  root.querySelector('#haul')!.textContent = gold(totalValue(state.backpack) + (safe?.value ?? 0))
  root.querySelector('#chips')!.innerHTML = state.chips.map(id =>
    `<span title="${chips[id].name}" aria-label="${chips[id].name}" style="--accent:${chips[id].color}">${icon(id)}</span>`
  ).join('')
  const pack = root.querySelector<HTMLElement>('.backpack')!
  pack.classList.toggle('expanded', state.capacity > 8)
  pack.innerHTML = Array.from({ length: state.capacity }, (_, i) => {
    const item = state.backpack[i]
    return item
      ? `<div class="slot" style="--accent:${RARITY_COLORS[item.rarity]}" title="${item.name} · ${gold(item.value)}">
           ${lootIcon(item)}<b>${item.value}</b></div>`
      : `<div class="slot vacant"></div>`
  }).join('')
  const safeSlot = root.querySelector<HTMLElement>('.safe')!
  safeSlot.title = safe ? `${safe.name} · ${gold(safe.value)}` : '自动保住价值最高的一件战利品'
  safeSlot.innerHTML = `<span>${safe ? lootIcon(safe) : icon('safe')}${safe ? `<b>${safe.value}</b>` : ''}</span>
    <div>钛金安全箱<small>100% 保底</small></div>`
}

export function chipSelect(state: RunState) {
  return `<section class="overlay" aria-label="选择战术芯片">
    <div class="selection">
      <h2>选择战术芯片</h2>
      <div class="choices">
        ${state.chipChoices.map(id => chipCard(id, state.chips.includes(id))).join('')}
      </div>
    </div>
  </section>`
}

function chipCard(id: TacticalChipId, duplicate: boolean) {
  const chip = chips[id]
  return `<button class="chip" data-chip="${id}" style="--accent:${chip.color}">
    <span class="circuit">${icon(id)}</span>
    <strong>${chip.name}</strong>
    <span class="effect">${duplicate ? '已装备 · 改为补给<br>回满护盾并恢复 30 生命' : chip.detail}</span>
    <b>${duplicate ? '补给' : '装配'} ${icon('go')}</b>
  </button>`
}

function nearMiss(state: RunState) {
  const miss = state.nearMiss!
  const gap = miss.secondsRemaining === null
    ? `距最近信号塔 <b>${miss.distanceToBeacon.toFixed(2)} 米</b>`
    : `撤离还差 <b>${miss.secondsRemaining.toFixed(2)} 秒</b>`
  return `<div class="near">
    <span>${gap}</span>
    <span>遗失 <b>${gold(miss.lostValue)}</b></span>
    <span>安全箱挽回 <b>${gold(miss.securedValue)}</b></span>
  </div>`
}

export function settlement(state: RunState, profile: Profile) {
  const win = state.phase === 'victory'
  const result = state.result!
  const bonus = Math.round((calculateStats(profile.upgrades).sellMultiplier - 1) * 100)
  const names = result.unlocked.map(id => BIG_GOLD[id].name).join('、')
  return `<section class="overlay">
    <article class="result panel ${win ? 'victory' : 'defeat'}">
      <header>
        <h2>${icon(win ? 'harbor_crown' : 'safe')}${win ? '撤离成功' : '行动失利'}</h2>
        <span>${win ? `撤离奖励 ×${result.multiplier}` : '钛金安全箱 · 100% 保底'}</span>
      </header>
      ${win ? '' : nearMiss(state)}
      <div class="manifest-head">
        <strong>${win ? '带出战利品' : '战利品复盘'} · ${result.items.length} 件</strong>
        <span>${icon('book')}大金图鉴 ${profile.codex.length}/4</span>
      </div>
      <div class="manifest">${result.items.map((item, index) =>
        `<div style="--accent:${RARITY_COLORS[item.rarity]}" class="${!win && index > 0 ? 'lost' : ''}">
          ${index === 0 ? icon('safe') : lootIcon(item)}${item.name}<b>${gold(item.value)}</b></div>`
      ).join('')}</div>
      ${names ? `<div class="unlocked">点亮图鉴 · ${names}</div>` : ''}
      <div class="credit">
        <span>${win ? '带出' : '保底'} ${gold(result.baseValue)}${bonus ? ` · 售价 +${bonus}%` : ''}</span>
        <strong>${icon('coin')}+${gold(result.earned)}</strong>
      </div>
      <footer>
        <button class="action cyan" data-action="dock">${icon('wrench')}码头工坊</button>
        <button class="feedback-action" data-action="feedback"><span aria-live="polite">${FEEDBACK_LABEL}</span></button>
        <button class="action gold" data-action="retry">${icon('retry')}一键再战</button>
        <textarea class="feedback-report" aria-label="请手动复制战报" readonly hidden></textarea>
      </footer>
    </article>
  </section>`
}
