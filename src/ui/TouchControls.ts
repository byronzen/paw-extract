import type { HudActions } from './Hud'

export class TouchControls {
  private readonly joystick: HTMLButtonElement
  private readonly knob: HTMLElement
  private readonly fire: HTMLButtonElement
  private readonly look: HTMLElement
  private stickId: number | null = null
  private fireId: number | null = null
  private lookPoint?: { id: number, x: number, y: number }

  constructor(root: HTMLElement, private readonly actions: HudActions) {
    const control = (name: string) =>
      root.querySelector<HTMLButtonElement>(`[data-touch-control="${name}"]`)!
    this.joystick = control('joystick')
    this.knob = this.joystick.querySelector('i')!
    this.fire = control('fire')
    this.look = root.querySelector<HTMLElement>('[data-camera-look]')!
    this.look.addEventListener('pointerdown', event => {
      if (this.lookPoint || event.button !== 0) return
      event.preventDefault()
      this.lookPoint = { id: event.pointerId, x: event.clientX, y: event.clientY }
      this.look.setPointerCapture(event.pointerId)
    })
    this.look.addEventListener('pointermove', event => {
      const point = this.lookPoint
      if (!point || point.id !== event.pointerId) return
      const dx = event.clientX - point.x
      const dy = event.clientY - point.y
      point.x = event.clientX
      point.y = event.clientY
      this.actions.touchLook(dx, dy)
    })
    this.joystick.addEventListener('pointerdown', event => {
      if (this.stickId !== null || event.button !== 0) return
      this.stickId = event.pointerId
      this.joystick.setPointerCapture(event.pointerId)
      this.move(event)
    })
    this.joystick.addEventListener('pointermove', event => this.move(event))
    this.fire.addEventListener('pointerdown', event => {
      if (this.fireId !== null || event.button !== 0) return
      this.fireId = event.pointerId
      this.fire.setPointerCapture(event.pointerId)
      this.actions.touchFire(true)
    })
    this.fire.addEventListener('pointermove', event => {
      if (event.pointerId !== this.fireId) return
      const rect = this.fire.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) {
        this.endFire()
      }
    })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.look.addEventListener(type, event => {
        if (event.pointerId === this.lookPoint?.id) this.endLook()
      })
      this.joystick.addEventListener(type, event => {
        if (event.pointerId === this.stickId) this.endMove()
      })
      this.fire.addEventListener(type, event => {
        if (event.pointerId === this.fireId) this.endFire()
      })
    }
    this.fire.addEventListener('click', event => {
      if (event.detail === 0) {
        this.actions.touchFire(true)
        this.actions.touchFire(false)
      }
    })
    const bindTap = (button: HTMLButtonElement, activate: () => void) => {
      button.addEventListener('pointerdown', event => {
        if (event.button !== 0) return
        event.preventDefault()
        activate()
      })
      button.addEventListener('click', event => {
        if (event.detail === 0) activate()
      })
    }
    bindTap(control('roll'), () => this.actions.touchRoll())
    bindTap(control('weapon'), () => this.actions.switchWeapon('next'))
    bindTap(control('interact'), () => this.actions.touchInteract())
    bindTap(root.querySelector<HTMLButtonElement>('[data-action="camera"]')!, () => this.actions.toggleCamera())
  }

  private move(event: PointerEvent) {
    if (event.pointerId !== this.stickId) return
    const rect = this.joystick.getBoundingClientRect()
    const x = event.clientX - rect.left - rect.width / 2
    const z = event.clientY - rect.top - rect.height / 2
    const limit = rect.width * 0.29
    const length = Math.max(limit, Math.hypot(x, z))
    this.knob.style.transform = `translate(${x * limit / length}px, ${z * limit / length}px)`
    this.actions.touchMove(x / length, z / length)
  }

  private endMove() {
    if (this.stickId === null) return
    const id = this.stickId
    this.stickId = null
    if (this.joystick.hasPointerCapture(id)) this.joystick.releasePointerCapture(id)
    this.knob.style.transform = ''
    this.actions.touchMove(0, 0)
  }

  private endFire() {
    if (this.fireId === null) return
    const id = this.fireId
    this.fireId = null
    if (this.fire.hasPointerCapture(id)) this.fire.releasePointerCapture(id)
    this.actions.touchFire(false)
  }

  private endLook() {
    if (!this.lookPoint) return
    const { id } = this.lookPoint
    this.lookPoint = undefined
    if (this.look.hasPointerCapture(id)) this.look.releasePointerCapture(id)
  }

  reset() {
    this.endMove()
    this.endFire()
    this.endLook()
  }
}
