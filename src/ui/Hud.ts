import type { CameraView } from '../game/cameraMath'
import { lastStandFloor } from '../game/combat'
import { BIG_GOLD, RARITY_COLORS } from '../game/loot'
import { distance, EXTRACT_PADS, getZone } from '../game/map'
import type { Simulation } from '../game/simulation'
import type {
  Profile, RunState, SimEvent, TacticalChipId, UpgradeTrackId, ZoneId,
} from '../game/types'
import { WEAPON_IDS, WEAPONS } from '../game/weapons'
import type { WeaponId } from '../game/weapons'
import { icon, lootIcon, weaponIcon } from './icons'
import { Radar } from './Radar'
import { TouchControls } from './TouchControls'
import {
  chipSelect, FEEDBACK_LABEL, gold, home, raid, settlement, updateInventory, updateTracks, updateWeapons,
} from './views'

export interface HudActions {
  start(): void
  retry(): void
  feedback(): string
  dock(): void
  closeDock(): void
  upgrade(id: UpgradeTrackId): void
  previewWeapon(id: WeaponId): void
  switchWeapon(id: WeaponId | 'next'): void
  chooseChip(id: TacticalChipId): void
  toggleMute(): void
  toggleCamera(): void
  touchLook(deltaX: number, deltaY: number): void
  touchMove(x: number, z: number): void
  touchFire(active: boolean): void
  touchRoll(): void
  touchInteract(): void
}

export interface HudView {
  state: RunState
  profile: Profile
  interaction: ReturnType<Simulation['getInteraction']>
  time: number
  mobile: boolean
  cameraView: CameraView
  previewWeapon?: WeaponId
  muted: boolean
  ready: boolean
  failed: boolean
}

const zoneNames: Record<ZoneId, string> = {
  outer_pier: '外围补给区', central_vault: '中央金库',
  boss_pad: '重装警戒区', extract_east: '东侧撤离坪', extract_nw: '西北撤离坪',
}

type CombatReport = Extract<SimEvent, { type: 'combat_report' }>

export class Hud {
  private readonly page: HTMLElement
  private readonly mute: HTMLButtonElement
  private readonly loading: HTMLElement
  private controls?: TouchControls
  private radar?: Radar
  private muted?: boolean
  private pageKey = ''
  private profileKey = ''
  private inventoryKey = ''
  private weaponKey = ''
  private loot?: Extract<SimEvent, { type: 'loot_open' }>
  private lootStart?: number
  private report?: { message: string; warning: CombatReport['warning']; start?: number }
  private feedbackTimer?: number

  constructor(private readonly root: HTMLElement, private readonly actions: HudActions) {
    root.innerHTML = `<div id="page"></div>
      <button class="round" data-action="mute"></button>
      <div id="loading" role="status"></div>`
    this.page = root.querySelector('#page')!
    this.mute = root.querySelector('[data-action="mute"]')!
    this.loading = root.querySelector('#loading')!
    this.mute.addEventListener('click', () => actions.toggleMute())
    this.page.addEventListener('click', event => {
      const target = event.target as Element
      const gun = target.closest<HTMLElement>('[data-gun]')?.dataset.gun
      const preview = WEAPON_IDS.find(id => id === gun)
      if (preview) {
        this.selectPreview(preview)
        actions.previewWeapon(preview)
      }
      const button = target.closest('button')
      if (!button || button.disabled) return
      const { action, upgrade, chip, weapon, workshopTab } = button.dataset
      if (workshopTab) {
        this.node('.workshop').dataset.tab = workshopTab
        this.page.querySelectorAll('[data-workshop-tab]').forEach(tab =>
          tab.setAttribute('aria-pressed', String(tab === button)))
      }
      if (weapon) {
        const id = WEAPON_IDS.find(value => value === weapon)
        if (id) actions.switchWeapon(id)
        if (event.detail > 0) button.blur()
      }
      if (upgrade) actions.upgrade(upgrade as UpgradeTrackId)
      if (chip) actions.chooseChip(chip as TacticalChipId)
      if (action === 'start') actions.start()
      if (action === 'retry') actions.retry()
      if (action === 'feedback') void this.copyFeedback(button)
      if (action === 'dock') actions.dock()
      if (action === 'close') actions.closeDock()
    })
    window.addEventListener('blur', () => this.controls?.reset())
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.controls?.reset()
    })
  }

  reset() {
    window.clearTimeout(this.feedbackTimer)
    this.controls?.reset()
    this.pageKey = ''
    this.loot = undefined
    this.report = undefined
  }

  private async copyFeedback(button: HTMLButtonElement) {
    if (button.hasAttribute('aria-busy')) return
    const label = button.querySelector('span')!
    const manual = this.page.querySelector<HTMLTextAreaElement>('.feedback-report')!
    if (!manual.hidden) {
      manual.hidden = true
      label.textContent = FEEDBACK_LABEL
      button.focus({ preventScroll: true })
      return
    }
    const text = this.actions.feedback()
    button.setAttribute('aria-busy', 'true')
    let copied = false
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text)
        copied = true
      }
    } catch {
      // Offer the same report for manual copying when permission is denied.
    } finally {
      button.removeAttribute('aria-busy')
    }
    if (!button.isConnected) return
    window.clearTimeout(this.feedbackTimer)
    if (!copied) {
      delete button.dataset.copied
      label.textContent = '收起战报 · 请手动复制'
      manual.value = text
      manual.hidden = false
      manual.focus({ preventScroll: true })
      manual.select()
      return
    }
    manual.hidden = true
    button.dataset.copied = 'true'
    label.textContent = '已复制战报 · 欢迎去评论区开喷'
    this.feedbackTimer = window.setTimeout(() => {
      delete button.dataset.copied
      label.textContent = FEEDBACK_LABEL
    }, 2400)
  }

  onEvents(events: readonly SimEvent[]) {
    for (const event of events) {
      if (event.type === 'loot_open') {
        this.loot = event
        this.lootStart = undefined
      }
      if (event.type === 'combat_report') {
        // Rewards can land on the same tick as a shield break or a last stand.
        if (this.report?.warning && !event.warning) continue
        if (this.report?.warning === 'player_last_stand' && event.warning !== 'player_last_stand') continue
        this.report = { message: event.message, warning: event.warning }
      }
    }
  }

  update(view: HudView) {
    const { state, profile, muted, mobile, ready, failed } = view
    this.root.classList.toggle('mobile', mobile)
    if (this.muted !== muted) {
      this.mute.innerHTML = icon(muted ? 'mute' : 'sound')
      this.mute.setAttribute('aria-label', muted ? '开启声音' : '静音')
      this.mute.setAttribute('aria-pressed', String(muted))
      this.muted = muted
    }
    this.loading.hidden = ready && !failed
    this.page.hidden = !this.loading.hidden
    if (!this.loading.hidden) {
      this.loading.textContent = failed ? '港口载入失败，请刷新重试' : '正在装载港口物资…'
      return
    }
    const key = state.phase === 'chip_select' ? state.chipChoices.join('/') : state.phase
    if (this.pageKey !== key) {
      this.controls?.reset()
      this.controls = undefined
      this.radar = undefined
      this.pageKey = key
      this.profileKey = ''
      this.inventoryKey = ''
      this.weaponKey = ''
      this.root.dataset.phase = state.phase
      if (state.phase !== 'raid') {
        this.loot = undefined
        this.report = undefined
      }
      switch (state.phase) {
        case 'title':
        case 'workshop':
          this.page.innerHTML = home(state.phase === 'workshop')
          if (state.phase === 'workshop') this.selectPreview(view.previewWeapon ?? 'blaster')
          break
        case 'raid':
          this.page.innerHTML = raid()
          this.controls = new TouchControls(this.page, this.actions)
          this.radar = new Radar(this.page.querySelector('canvas')!)
          break
        case 'chip_select':
          this.page.innerHTML = chipSelect(state)
          break
        case 'victory':
        case 'defeat':
          this.page.innerHTML = settlement(state, profile)
          break
      }
    }
    if (state.phase === 'title' || state.phase === 'workshop') this.updateHome(view)
    if (state.phase === 'raid') this.updateRaid(view)
  }

  private node(selector: string) {
    return this.page.querySelector<HTMLElement>(selector)!
  }

  private label(selector: string, value: string) {
    const node = this.node(selector)
    if (node.textContent !== value) node.textContent = value
  }

  private selectPreview(id: WeaponId) {
    this.page.querySelectorAll<HTMLElement>('[data-preview]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.preview === id)))
  }

  private updateHome({ profile, state }: HudView) {
    const key = `${profile.gold}/${profile.codex.join()}/${Object.values(profile.upgrades).join()}`
    if (this.profileKey === key) return
    this.profileKey = key
    this.label('#gold', gold(profile.gold))
    this.label('#codex b', `${profile.codex.length}/4`)
    this.node('#codex').title = Object.values(BIG_GOLD).map(item =>
      `${profile.codex.includes(item.bigGoldId!) ? '已收藏' : '待收集'} · ${item.name}`
    ).join('\n')
    if (state.phase === 'workshop') updateTracks(this.page, profile)
  }

  private meter(selector: string, value: number, max: number) {
    this.node(`${selector} i`).style.width = `${Math.min(100, Math.max(0, value / max * 100))}%`
    this.label(`${selector} strong`, `${Math.ceil(value)} / ${max}`)
  }

  private updateRaid(view: HudView) {
    const { state, mobile, cameraView } = view
    const camera = this.node('[data-action="camera"]')
    if (camera.dataset.view !== cameraView) {
      const tps = cameraView === 'tps'
      camera.dataset.view = cameraView
      this.label('[data-action="camera"] span', tps ? '平视 360°' : '俯瞰 360°')
      camera.title = `切换到${tps ? '俯瞰' : '平视'}视角 · 右键拖动或 Q / R 环视${tps ? ' · 左键锁定鼠标，Esc 解除' : ''}`
      this.node('[data-camera-reticle]').hidden = !tps
    }
    const { player, backpack, capacity, safebox, chips } = state
    const zone = getZone(player.x, player.z)
    this.meter('.health', player.hp, player.maxHp)
    this.node('.health').classList.toggle('critical', player.lastStand > 0 || player.hp <= lastStandFloor(player.maxHp))
    this.meter('.armor', player.shield, player.maxShield)
    const damageOpacity = Math.min(1, player.hitFlash * 8)
    this.node('#damage').style.opacity = String(damageOpacity * (player.hp >= player.maxHp ? 0.28 : 1))
    this.label('.zone span', zoneNames[zone])
    this.node('#sprint').hidden = !player.sprinting
    this.radar!.draw(state)
    const weaponKey = `${state.activeWeapon}|${state.weapons.join()}|${state.overchargedWeapons.join()}|${!!state.weaponSwitch}`
    if (this.weaponKey !== weaponKey) {
      this.weaponKey = weaponKey
      updateWeapons(this.page, state)
    }
    const key = `${capacity}|${safebox?.id}|${backpack.map(item => item.id).join()}|${chips.join()}`
    if (this.inventoryKey !== key) {
      this.inventoryKey = key
      updateInventory(this.page, state)
    }
    const roll = player.rollCooldown > 0 ? `${(Math.ceil(10 * player.rollCooldown) / 10).toFixed(1)}s` : '翻滚'
    if (!mobile) this.controls?.reset()
    this.label(mobile ? '[data-touch-control="roll"] span' : '#roll-tip', roll)
    this.updateWarning(state, zone)
    this.updatePrompt(view)
    this.updateLoot(view.time)
    this.updateReport(view.time)
  }

  private updateWarning(state: RunState, zone: ZoneId) {
    const { extraction, player } = state
    const banner = this.node('.warning')
    const boss = state.enemies.find(enemy => enemy.kind === 'boss' && enemy.hp > 0)
    let text: string
    let value: string
    let percent: number
    let shieldPercent = 0
    if (extraction?.active) {
      const pad = EXTRACT_PADS.find(pad => pad.id === extraction.padId)!
      text = distance(player, pad) <= pad.radius ? '坚守撤离坪' : '返回撤离圈'
      value = `${(Math.ceil(extraction.remaining * 10) / 10).toFixed(1)} 秒`
      percent = extraction.remaining / 8
    } else if (boss && (zone === 'boss_pad' || state.telegraph || distance(player, boss) <= 11)) {
      text = '港湾机械巨蟹'
      const armor = boss.shield > 0 ? `甲 ${Math.ceil(boss.shield)} · ` : ''
      value = `${armor}血 ${Math.ceil(boss.hp)} / ${boss.maxHp}`
      if (boss.shield > 0) shieldPercent = boss.shield / boss.maxShield
      percent = boss.hp / boss.maxHp
    } else {
      banner.hidden = true
      return
    }
    banner.hidden = false
    const kind = extraction?.active ? 'beacon' : 'crab'
    if (banner.dataset.kind !== kind) {
      banner.dataset.kind = kind
      this.node('.alarm').innerHTML = `${icon(kind)}<strong></strong><b></b>`
    }
    this.label('.alarm strong', text)
    this.label('.alarm b', value)
    this.node('.boss-shield').hidden = shieldPercent <= 0
    this.node('.boss-shield i').style.width = `${shieldPercent * 100}%`
    this.node('.warning-value i').style.width = `${percent * 100}%`
  }

  private updatePrompt({ state, mobile, interaction }: HudView) {
    const prompt = this.node('#interaction')
    const { channel } = state
    const extract = interaction?.type === 'extract'
    if (mobile) this.label('[data-touch-control="interact"] span', extract ? '撤离' : '开箱')
    prompt.hidden = !interaction && !channel
    if (prompt.hidden) return
    const action = extract ? '点燃信号' : `打开${interaction?.name ?? '补给箱'}`
    const command = mobile ? '点按' : extract ? '按' : '长按'
    let hint = `${command} ${mobile ? '' : '<kbd>E</kbd> '}${action}`
    if (interaction?.locked) hint = interaction.name
    if (channel) hint = `开箱中 · ${Math.ceil(100 * channel.elapsed / channel.duration)}%`
    if (prompt.dataset.hint !== hint) {
      prompt.dataset.hint = hint
      prompt.innerHTML = hint
    }
  }

  private updateLoot(time: number) {
    const toast = this.node('#loot')
    toast.hidden = !this.loot
    if (!this.loot) return
    if (this.lootStart === undefined) {
      this.lootStart = time
      const { item, weaponDrop, overcharged } = this.loot
      const weapon = weaponDrop ?? overcharged
      toast.style.setProperty('--accent', RARITY_COLORS[item.rarity])
      toast.innerHTML = `${lootIcon(item)}${item.name}<b>+${gold(item.value)}</b>`
      if (weapon) {
        const label = overcharged ? '超频 +20%' : '已装备'
        toast.insertAdjacentHTML('beforeend', `<span style="--accent:${WEAPONS[weapon].accent}">
          ${weaponIcon(weapon)}${WEAPONS[weapon].name} · ${label}</span>`)
      }
    }
    const elapsed = time - this.lootStart
    toast.hidden = elapsed < 0.045 && !this.loot.weaponDrop && !this.loot.overcharged
    toast.style.opacity = String(Math.min(1, (1.7 - elapsed) * 4))
    toast.style.transform = `translate(-50%, ${-Math.min(1, elapsed / 0.32) * 18}px)`
    if (elapsed > 1.7) {
      toast.hidden = true
      this.loot = undefined
    }
  }

  private updateReport(time: number) {
    if (!this.report) return
    const node = this.node('#combat-report')
    if (this.report.start === undefined) {
      this.report.start = time
      node.textContent = this.report.message
      node.classList.toggle('urgent', this.report.warning === 'player_last_stand')
      node.hidden = false
    }
    const remaining = 1.65 - (time - this.report.start)
    node.style.opacity = String(Math.min(1, remaining * 4))
    if (remaining <= 0) {
      node.hidden = true
      this.report = undefined
    }
  }
}
