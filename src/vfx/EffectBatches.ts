import * as THREE from 'three'

// A single draw per shape, including its colour, phase and effect parameters.
export class EffectBatch {
  readonly mesh: THREE.InstancedMesh
  private readonly pose = new THREE.Object3D()
  private readonly tint = new THREE.Color()
  private readonly parameters: THREE.InstancedBufferAttribute

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, order = 0) {
    this.parameters = new THREE.InstancedBufferAttribute(new Float32Array(4 * capacity), 4)
    this.parameters.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('effectData', this.parameters)
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.setColorAt(0, this.tint)
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = order
    this.mesh.count = 0
    this.mesh.visible = false
  }

  place(x: number, y: number, z: number, width: number, height: number, depth: number,
        yaw = 0, pitch = 0, roll = 0) {
    this.pose.position.set(x, y, z)
    this.pose.scale.set(width, height, depth)
    this.pose.rotation.set(pitch, yaw, roll, 'YXZ')
    this.pose.updateMatrix()
    return this
  }

  add(color: THREE.ColorRepresentation, intensity = 1, style = 0, alpha = 1, phase = 0, arc = 0) {
    const i = this.mesh.count
    if (i >= this.parameters.count) return
    this.mesh.setMatrixAt(i, this.pose.matrix)
    this.mesh.setColorAt(i, this.tint.set(color).multiplyScalar(intensity))
    this.parameters.setXYZW(i, style, alpha, phase, arc)
    this.mesh.count++
  }

  flush() {
    this.mesh.visible = this.mesh.count > 0
    if (!this.mesh.visible) return
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.instanceColor!.needsUpdate = true
    this.parameters.needsUpdate = true
  }
}

const varyings = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vTint;
  varying vec4 vEffect;
  uniform float uTime;
`

export function effectMaterial(time: THREE.IUniform<number>, fragment: string,
                               textures?: Record<string, THREE.IUniform<THREE.Texture>>) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: time, ...textures },
    vertexShader: /* glsl */ `
      ${varyings}
      attribute vec4 effectData;
      void main() {
        vUv = uv;
        vEffect = effectData;
        vTint = instanceColor;
        #ifdef BILLBOARD
          vec4 center = modelViewMatrix * instanceMatrix[3];
          center.xy += mat2(instanceMatrix) * position.xy;
          gl_Position = projectionMatrix * center;
        #else
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        #endif
      }
    `,
    fragmentShader: varyings + fragment,
  })
}

export const mistAndGlint = /* glsl */ `
  uniform sampler2D uSmoke;
  uniform sampler2D uGlint;
  void main() {
    vec4 texel = texture2D(uSmoke, vUv);
    float silhouette = smoothstep(0.01, 0.18, texel.a);
    float lighting = mix(0.54, 1.4, smoothstep(0.3, 0.93, texel.r));
    if (vEffect.x > 0.5) {
      silhouette = texture2D(uGlint, vUv).a;
      lighting = 1.0;
    }
    float a = silhouette * vEffect.y;
    if (a < 0.005) discard;
    gl_FragColor = vec4(vTint * lighting, a);
  }
`

export const flareColumns = /* glsl */ `
  uniform sampler2D uNoise;
  void main() {
    float h = vUv.y;
    float strands = texture2D(uNoise, vec2(vUv.x * 3.0 + uTime * 0.22, h - uTime * 1.4)).g;
    float ribbons = smoothstep(0.56, 0.72, strands);
    float glow = 1.0 - smoothstep(0.02, 1.0, h);
    float band = 1.0 - smoothstep(0.0, 0.08, abs(h - fract(uTime * 1.5)));
    float a = glow * vEffect.y * (0.44 + 0.40 * ribbons + 0.16 * band);
    if (a < 0.005) discard;
    gl_FragColor = vec4(vTint * (0.8 + ribbons + 0.8 * band), a);
  }
`

export const luminousTrails = /* glsl */ `
  void main() {
    // The fins are dark on their edges and incandescent at the centre.
    float edge = abs(vUv.x * 2.0 - 1.0);
    float thickness = mix(0.13, 1.0, smoothstep(0.0, 1.0, vUv.y));
    float ink = 1.0 - smoothstep(thickness - 0.12, thickness, edge);
    float core = 1.0 - smoothstep(0.38, 0.65, edge / max(0.05, thickness));
    vec3 tint = mix(vec3(0.044, 0.012, 0.032), vTint, core);
    float alpha = ink * vEffect.y * smoothstep(0.0, 0.28, vUv.y);
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(tint, alpha);
  }
`

export const groundDecals = /* glsl */ `
  const float TAU = 6.2831853;
  float stroke(float distanceToLine, float width) {
    float aa = max(0.001, fwidth(distanceToLine));
    return 1.0 - smoothstep(width - aa, width + aa, abs(distanceToLine));
  }
  float rotorShadow(vec2 p) {
    float body = length(p * vec2(4.3, 2.7)) - 1.0;
    float tail = max(abs(p.x) - 0.045, abs(p.y + 0.54) - 0.33);
    float fins = max(abs(p.x) - 0.21, abs(p.y + 0.78) - 0.036);
    float skid = max(abs(abs(p.x) - 0.28) - 0.019, abs(p.y) - 0.30);
    float brace = max(abs(p.x) - 0.28, abs(abs(p.y) - 0.17) - 0.022);
    float theta = uTime * 17.0;
    vec2 q = mat2(cos(theta), -sin(theta), sin(theta), cos(theta)) * p;
    float rotors = max(min(abs(q.x), abs(q.y)) - 0.038, length(q) - 0.98);
    float d = min(min(min(body, tail), min(fins, skid)), min(brace, rotors));
    return (1.0 - smoothstep(-0.012, 0.016, d)) * 0.82
           + (1.0 - smoothstep(0.84, 0.96, length(p))) * 0.13;
  }
  void main() {
    // In the local XZ plane, +Z is the forward direction of a zero-yaw actor.
    vec2 p = vec2(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0);
    float r = length(p);
    float turn = r > 1e-5 ? fract(atan(p.x, -p.y) / TAU + 1.0) : 0.0;
    float style = vEffect.x;
    float t = vEffect.z;
    vec3 color = vTint;
    float opacity = 0.0;
    if (style < 0.5) {
      // Lock picking: a dark keyline keeps progress legible on pale concrete.
      float edge = stroke(r - 0.87, 0.110);
      float progress = stroke(r - 0.87, 0.065) * step(turn, t);
      float pip = stroke(r - 0.87, 0.074) * (1.0 - smoothstep(0.0, 0.013, abs(turn - t)));
      color = mix(vec3(0.018, 0.043, 0.070), color, progress) + vec3(2.2) * pip;
      opacity = edge * 0.96;
    } else if (style < 2.5) {
      // Mortar and claw boundaries are fixed. Only the interior timer advances.
      float border = stroke(r - 0.974, 0.024);
      float front = stroke(r - t, 0.016);
      float fill = 1.0 - smoothstep(t - 0.015, t + 0.015, r);
      float stripe = smoothstep(0.0, 0.25, sin((p.x + p.y) * 38.0 - uTime * 4.0));
      float area = 1.0 - smoothstep(0.98, 1.0, r);
      if (style > 1.5) {
        float halfAngle = vEffect.w * 0.5;
        float edge = abs(p.x) * cos(halfAngle) - p.y * sin(halfAngle);
        area *= 1.0 - smoothstep(-0.007, 0.003, edge);
        border = max(border, stroke(edge, 0.013));
      } else {
        float crosshair = stroke(min(abs(p.x),abs(p.y)), 0.019) * step(0.47, r);
        border = max(border, max(crosshair, stroke(r - 0.23, 0.019)));
      }
      float accent = max(front, border);
      color = mix(color, vec3(4.0, 0.15, 0.055), accent);
      opacity = area * min(1.0, 0.26 + 0.23 * fill + 0.10 * stripe + 0.72 * accent);
    } else if (style < 3.5) {
      float ring = stroke(r - 0.98, 0.016);
      float sweep = fract(turn - t);
      float wedge = (1.0 - smoothstep(0.0, 0.10, sweep)) * step(r, 0.98);
      float dash = step(0.34, fract(turn * 36.0)) * stroke(r - 0.925, 0.012);
      color = mix(color, vec3(0.2, 2.6, 1.7), wedge);
      opacity = max(max(ring, dash), 0.40 * wedge);
    } else if (style < 4.5) {
      opacity = rotorShadow(p);
    } else if (style < 5.5) {
      opacity = stroke(r - 0.92, 0.056) + stroke(r - 0.73, 0.016) * 0.6;
    } else {
      float tick = step(0.78, cos(TAU * turn * 8.0));
      opacity = max(stroke(r - 0.90, 0.042), tick * stroke(r - 0.79, 0.026));
    }
    opacity *= vEffect.y;
    if (opacity < 0.005) discard;
    gl_FragColor = vec4(color, min(opacity, 1.0));
  }
`
