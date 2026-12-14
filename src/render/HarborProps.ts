import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { deckHeight } from '../game/map';

type Tint = THREE.ColorRepresentation;
type Shape = 'box' | 'rounded' | 'cylinder' | 'ball' | 'ring';

interface Piece {
  matrix: THREE.Matrix4;
  color: THREE.Color;
}

const makeGeometry = {
  box: () => new THREE.BoxGeometry(),
  rounded: () => new RoundedBoxGeometry(1, 1, 1, 1, 0.045),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
  ball: () => new THREE.SphereGeometry(0.5, 16, 10),
  ring: () => new THREE.TorusGeometry(0.39, 0.11, 8, 24),
};

export class HarborProps {
  private readonly pieces = new Map<Shape, Piece[]>();
  private readonly transform = new THREE.Object3D();

  put(shape: Shape, x: number, y: number, z: number, w: number, h: number, d: number,
      color: Tint, yaw = 0, roll = 0, pitch = 0) {
    const obj = this.transform;
    obj.position.set(x, y, z);
    obj.rotation.set(pitch, yaw, roll, 'YXZ');
    obj.scale.set(w, h, d);
    obj.updateMatrix();
    const list = this.pieces.get(shape) ?? [];
    list.push({ matrix: obj.matrix.clone(), color: new THREE.Color(color) });
    this.pieces.set(shape, list);
  }

  build(parent: THREE.Object3D, shadows = true, sightline?: { focus: THREE.Vector2; topdown: THREE.IUniform<boolean> }) {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.075, envMapIntensity: 0.35 });
    if (sightline) {
      // Cut a small, feathered sightline only through cover in front of the hero.
      // The collision footprint and the shadow caster both retain the full mesh.
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uPlayerXZ = { value: sightline.focus };
        shader.uniforms.uTopdown = sightline.topdown;
        shader.vertexShader = 'varying vec3 vPropWorld;\n' +
          shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
            vPropWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
          `);
        shader.fragmentShader = 'varying vec3 vPropWorld;\nuniform vec2 uPlayerXZ;\nuniform bool uTopdown;\n' +
          shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
            vec2 toEye = cameraPosition.xz - uPlayerXZ;
            vec2 toProp = vPropWorld.xz - uPlayerXZ;
            if (uTopdown && vPropWorld.y > .30 && dot(toProp, toEye) > 0.) {
              vec2 axis = toEye * (vPropWorld.y - .78) / max(.001, cameraPosition.y - .78);
              float openMask = 1. - smoothstep(.58, .95, length(toProp - axis));
              float grain = fract(dot(floor(gl_FragCoord.xy), vec2(.75488, .56984)));
              if (grain < openMask) discard;
            }
          `);
      };
      material.customProgramCacheKey = () => 'harbor-sightline';
    }
    for (const [kind, list] of this.pieces) {
      const instances = new THREE.InstancedMesh(makeGeometry[kind](), material, list.length);
      list.forEach(({ matrix, color }, i) => {
        instances.setMatrixAt(i, matrix);
        instances.setColorAt(i, color);
      });
      instances.receiveShadow = shadows;
      instances.castShadow = shadows;
      instances.computeBoundingSphere();
      parent.add(instances);
    }
  }

  bollard(x: number, z: number, size = 1) {
    const y = deckHeight(x, z);
    const rings: [number, number, number, string][] = [
      [0.0, 0.12, 0.65, '#374961'],
      [0.12, 0.38, 0.40, '#1c3549'],
      [0.5, 0.12, 0.42, '#ffb325'],
      [0.62, 0.12, 0.58, '#344f60'],
      [0.74, 0.045, 0.44, '#fbd469'],
    ];
    for (const [base, h, w, color] of rings) {
      this.put('cylinder', x, y + size * (base + h / 2), z, w * size, h * size, w * size, color);
    }
  }

  lifeRing(x: number, z: number, yaw: number) {
    const r = 0.78;
    this.put('ring', x, 0.65, z, r, r, r, '#fb4b32', yaw);
    for (const side of [-1, 1]) {
      const offset = 0.39 * r * side;
      this.put('rounded', x, 0.65 + offset, z, 0.14, 0.18, 0.18, '#fffae8', yaw);
      this.put('rounded', x + offset * Math.cos(yaw), 0.65, z - offset * Math.sin(yaw),
        0.18, 0.14, 0.18, '#fffae8', yaw);
    }
  }

  solarLamp(x: number, z: number, yaw: number) {
    const steel = '#2a4d68';
    this.put('cylinder', x, 0.23, z, 0.39, 0.46, 0.39, steel);
    this.put('cylinder', x, 0.48, z, 0.33, 0.09, 0.33, '#ffb82e');
    this.put('cylinder', x, 1.98, z, 0.123, 3.09, 0.123, steel);
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    this.put('box', x + dx * 0.36, 3.26, z + dz * 0.36, 0.14, 0.11, 0.85, steel, yaw);
    this.put('rounded', x + dx * 0.77, 3.23, z + dz * 0.77, 0.48, 0.19, 0.69, '#ff9f22', yaw);
    this.put('rounded', x + dx * 0.77, 3.12, z + dz * 0.77, 0.415, 0.1, 0.57,
      new THREE.Color('#ffdb81').multiplyScalar(2.1), yaw);
    this.put('box', x, 3.62, z, 1.05, 0.061, 0.68, '#b2e5f2', yaw, 0, 0.32);
    for (let i = -2; i <= 2; i++) {
      this.put('box', x + dz * i * 0.2, 3.65, z - dx * i * 0.2, 0.18, 0.022, 0.62, '#214783', yaw, 0, 0.32);
    }
  }

  pallets(x: number, z: number, count: number) {
    for (let i = 0; i < count; ++i) {
      const y = i * 0.191;
      for (const side of [-1, 0, 1]) {
        this.put('box', x + side * 0.58, y + 0.07, z, 0.116, 0.14, 1.08, '#995131');
      }
      for (let n = -2; n <= 2; ++n) {
        this.put('box', x, y + 0.1655, z + n * 0.227, 1.41, 0.051, 0.187, n % 2 ? '#fbc481' : '#d9985b');
      }
    }
  }

  barrel(x: number, z: number, tint: Tint) {
    this.put('cylinder', x, 0.46, z, 0.69, 0.92, 0.69, tint);
    this.put('cylinder', x, 0.45, z, 0.7, 0.25, 0.7, '#fff1d5');
    for (const y of [0.03, 0.29, 0.61, 0.91]) this.put('cylinder', x, y, z, 0.736, 0.044, 0.736, '#354e66');
    this.put('cylinder', x, 0.935, z, 0.655, 0.018, 0.655, tint);
    this.put('cylinder', x - 0.13, 0.963, z + 0.1, 0.112, 0.05, 0.112, '#39485d');
  }

  buoy(x: number, z: number) {
    this.put('cylinder', x, -0.5, z, 1.42, 0.41, 1.42, '#ff5639');
    this.put('cylinder', x, -0.28, z, 1.32, 0.12, 1.32, '#fff6d8');
    this.put('cylinder', x, 0.24, z, 0.24, 1.07, 0.24, '#ff573e');
    this.put('cylinder', x, 0.22, z, 0.26, 0.24, 0.26, '#fff8e9');
    this.put('ball', x, 0.83, z, 0.37, 0.4, 0.37, '#ffcd40');
  }

  container(x: number, z: number, width: number, depth: number, h: number, tint: Tint, floor = deckHeight(x, z)) {
    const turned = depth > width;
    const l = Math.max(width, depth);
    const d = Math.min(width, depth);
    const trim = new THREE.Color(tint).multiplyScalar(0.64);
    const highlight = new THREE.Color(tint).lerp(new THREE.Color('#fff7e7'), 0.17);
    const ivory = '#fff4db';
    const steel = '#314659';
    const yaw = turned ? -Math.PI / 2 : 0;

    const part = (u: number, y: number, v: number, w: number, height: number,
                  thick: number, color: Tint, shape: Shape = 'box', angle = 0) => {
      const px = x + (turned ? -v : u);
      const pz = z + (turned ? u : v);
      this.put(shape, px, floor + y, pz, w, height, thick, color, yaw + angle);
    };
    part(0, h / 2, 0, l - 0.075, h, d - 0.075, tint, 'rounded');
    const ribs = Math.round(l / 0.4);
    for (let i = 1; i < ribs; i++) {
      const u = (i / ribs - 0.5) * (l - 0.16);
      part(u, h - 0.002, 0, 0.138, 0.05, d - 0.35, trim);
      for (const side of [-1, 1]) {
        part(u, h * 0.5, side * (d * 0.5 - 0.04), 0.138, h * 0.83, 0.082, trim);
      }
    }
    for (const side of [-1, 1]) {
      const edge = (d / 2 - 0.072) * side;
      part(0, h - 0.036, edge, l, 0.145, 0.15, highlight);
      part(0, 0.07, edge, l, 0.14, 0.15, trim);
      part(-l * 0.245, h * 0.52, side * (d / 2 + 0.014), l * 0.21, h * 0.25, 0.038, ivory);
      for (let j = 0; j < 3; j++) {
        part(-l * 0.245 + (j - 1) * l * 0.049, h * 0.52, side * (d / 2 + 0.042),
          0.13, h * (j === 1 ? 0.15 : 0.1), 0.025, trim);
      }
      const end = side * (l / 2 - 0.05);
      part(end, h * 0.5, 0, 0.1, h * 0.95, d - 0.18, trim);
      for (const dir of [-1, 1]) {
        part(end, h / 2, dir * d * 0.225, 0.13, h * 0.9, d * 0.42, tint);
        part(end + side * 0.08, h / 2, dir * d * 0.12, 0.056, h * 0.91, 0.055, ivory);
        part(end + side * 0.11, h * 0.43, dir * d * 0.12, 0.05, 0.092, d * 0.18, steel);
        part(end, h * 0.5, dir * (d / 2 - 0.06), 0.17, h, 0.14, trim);
        for (const y of [0.088, h - 0.033]) {
          part(end, y, dir * (d / 2 - 0.06), 0.19, 0.153, 0.175, steel);
        }
      }
    }
    // Painted chevrons on the roof stay legible from the elevated raid camera.
    for (const side of [-1, 1]) {
      for (const stripe of [-0.21, 0.21]) {
        part(stripe, h + 0.031, side * 0.23, 0.15, 0.023, 0.61, ivory, 'box', side * -0.61);
      }
    }
  }
}
