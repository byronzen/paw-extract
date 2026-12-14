import { BOSS_BOUNDS, CONTAINERS, EXTRACT_PADS, HALF_SIZE, VAULT_BOUNDS } from '../game/map'
import { RARITY_COLORS } from '../game/loot'
import type { RunState } from '../game/types'

export class Radar {
  private readonly context: CanvasRenderingContext2D
  private lastTick = -1

  constructor(canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法绘制战术雷达')
    this.context = context
    const scale = canvas.width / (HALF_SIZE * 2 + 8)
    context.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2)
  }

  draw(state: RunState) {
    if (this.lastTick === state.tick) return
    this.lastTick = state.tick
    const ctx = this.context
    const span = 2 * HALF_SIZE
    ctx.fillStyle = '#0a3853'
    ctx.fillRect(-HALF_SIZE - 4, -HALF_SIZE - 4, span + 8, span + 8)
    ctx.fillStyle = '#426477'
    ctx.fillRect(-HALF_SIZE, -HALF_SIZE, span, span)
    const zone = (bounds: typeof BOSS_BOUNDS, color: string) => {
      ctx.fillStyle = color
      ctx.fillRect(bounds.minX, bounds.minZ, bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ)
    }
    zone(VAULT_BOUNDS, '#2a435e')
    zone(BOSS_BOUNDS, '#804149')
    ctx.lineWidth = 0.5
    ctx.strokeStyle = '#d5eff72f'
    ctx.beginPath()
    for (let i = -30; i <= 30; i += 10) {
      ctx.moveTo(i, -HALF_SIZE)
      ctx.lineTo(i, HALF_SIZE)
      ctx.moveTo(-HALF_SIZE, i)
      ctx.lineTo(HALF_SIZE, i)
    }
    ctx.stroke()
    ctx.fillStyle = '#192c41'
    for (const box of CONTAINERS) {
      ctx.fillRect(box.x - box.width / 2, box.z - box.depth / 2, box.width, box.depth)
    }
    ctx.lineWidth = 0.85
    ctx.strokeStyle = '#10253e'
    for (const crate of state.crates) {
      if (crate.opened) continue
      ctx.fillStyle = RARITY_COLORS[crate.rarity]
      const half = crate.rarity === 'legendary' ? 2.1 : 1.55
      ctx.fillRect(crate.x - half, crate.z - half, 2 * half, 2 * half)
      ctx.strokeRect(crate.x - half, crate.z - half, 2 * half, 2 * half)
    }
    for (const pad of EXTRACT_PADS) {
      ctx.beginPath()
      ctx.arc(pad.x, pad.z, pad.radius, 0, 2 * Math.PI)
      ctx.fillStyle = '#009873'
      ctx.fill()
      ctx.strokeStyle = state.extraction?.padId === pad.id ? '#ffed61' : '#7affc8'
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.font = 'bold 7px Arial'
      ctx.fillText('H', pad.x, pad.z + 2.5)
    }
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue
      ctx.beginPath()
      ctx.arc(enemy.x, enemy.z, enemy.kind === 'boss' ? 3.25 : 1.55, 0, 2 * Math.PI)
      ctx.fillStyle = enemy.kind === 'raider' ? '#ff6458' : '#ff2644'
      ctx.fill()
      ctx.strokeStyle = enemy.kind === 'raider' ? '#531123' : '#ffe08a'
      ctx.stroke()
    }
    ctx.save()
    ctx.translate(state.player.x, state.player.z)
    ctx.rotate(-state.player.facing)
    ctx.beginPath()
    ctx.moveTo(0, 5.5)
    ctx.lineTo(3.6, -3.5)
    ctx.lineTo(0, -2)
    ctx.lineTo(-3.6, -3.5)
    ctx.closePath()
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.lineWidth = 1.3
    ctx.strokeStyle = '#0096e2'
    ctx.stroke()
    ctx.restore()
  }
}
