import { deckHeight } from './map'
import type { Vec2 } from './types'

export type CameraView = 'topdown' | 'tps'

export interface SpatialPoint extends Vec2 {
  y: number
}

export interface CameraContainer extends Vec2 {
  width: number
  depth: number
  height: number
}

export const DEFAULT_CAMERA_YAW = -Math.atan2(2.35, 8.9)
// Positive pitch angles look down toward the deck.
export const DEFAULT_TPS_PITCH = 7 * Math.PI / 180

export function clampPitch(pitch: number): number {
  return Math.max(-12 * Math.PI / 180, Math.min(26 * Math.PI / 180, pitch))
}

export function cameraBasis(yaw: number) {
  const sine = Math.sin(yaw)
  const cosine = Math.cos(yaw)
  return { forwardX: sine, forwardZ: -cosine, rightX: cosine, rightZ: sine }
}

export function cameraRelativeMove(x: number, z: number, yaw: number): Vec2 {
  const { forwardX, forwardZ, rightX, rightZ } = cameraBasis(yaw)
  return { x: x * rightX - z * forwardX, z: x * rightZ - z * forwardZ }
}

export function lerpAngle(previous: number, current: number, alpha: number): number {
  const delta = current - previous
  return previous + Math.atan2(Math.sin(delta), Math.cos(delta)) * alpha
}

export function firstCameraObstacle(anchor: SpatialPoint, end: SpatialPoint, containers: readonly CameraContainer[]): number | null {
  const dx = end.x - anchor.x
  const dy = end.y - anchor.y
  const dz = end.z - anchor.z
  let first = Infinity
  for (const box of containers) {
    const bottom = deckHeight(box.x, box.z)
    let enter = 0
    let exit = Math.min(1, first)
    const slabs = [
      [anchor.x, dx, box.x - box.width / 2, box.x + box.width / 2],
      [anchor.y, dy, bottom, bottom + box.height],
      [anchor.z, dz, box.z - box.depth / 2, box.z + box.depth / 2],
    ]
    for (const [origin, direction, low, high] of slabs) {
      if (Math.abs(direction) < 1e-8) {
        if (origin < low || origin > high) exit = -1
      } else {
        const a = (low - origin) / direction
        const b = (high - origin) / direction
        enter = Math.max(enter, Math.min(a, b))
        exit = Math.min(exit, Math.max(a, b))
      }
      if (enter > exit) break
    }
    if (enter <= exit) first = enter
  }
  return Number.isFinite(first) ? first : null
}

export function clipCameraArm(anchor: SpatialPoint, eye: SpatialPoint, containers: readonly CameraContainer[]): number {
  const dx = eye.x - anchor.x
  const dy = eye.y - anchor.y
  const dz = eye.z - anchor.z
  const length = Math.hypot(dx, dy, dz)
  if (length < 1e-8) return 1
  const clearance = 0.38
  // The desired eye can already be outside the wall while still inside its clearance margin.
  const probeScale = 1 + clearance / length
  const hit = firstCameraObstacle(anchor, {
    x: anchor.x + dx * probeScale,
    y: anchor.y + dy * probeScale,
    z: anchor.z + dz * probeScale,
  }, containers)
  if (hit === null) return 1
  return Math.max(0, Math.min(1, hit * probeScale - clearance / length))
}
