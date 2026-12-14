import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BigGoldId } from '../game/types';
import { deckHeight } from '../game/map';
import { HarborProps } from './HarborProps';

const GOLD = '#ffb320';
const PALE = '#ffe888';
const BRONZE = '#a3481b';
const JEWEL = '#fa4436';

class Metalwork {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(shape: THREE.BufferGeometry, x: number, y: number, z: number, color = GOLD,
      tilt = 0, roll = 0) {
    const part = shape.index ? shape.toNonIndexed() : shape;
    part.rotateX(tilt);
    part.rotateZ(roll);
    part.translate(x, y, z);
    // Baking the alloy and gemstone colors lets the entire sculpture draw once.
    const c = new THREE.Color(color);
    const count = part.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; ++i) c.toArray(colors, i * 3);
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(part);
  }

  finish() {
    const geometry = mergeGeometries(this.parts);
    // Rotate around the centre of the footprint, with the lowest vertex at y=0.
    geometry.center();
    geometry.translate(0, -geometry.boundingBox!.min.y, 0);
    return geometry;
  }
}

function luckyCat() {
  const cat = new Metalwork();
  cat.add(new THREE.SphereGeometry(0.2, 18, 12).scale(0.95, 1.1, 0.8), 0, -0.09, 0);
  cat.add(new THREE.SphereGeometry(0.2, 18, 12).scale(1.09, 0.85, 0.9), 0, 0.15, 0);
  cat.add(new THREE.TorusGeometry(0.16, 0.021, 6, 24), 0, 0.016, 0, JEWEL, Math.PI / 2);
  cat.add(new THREE.CylinderGeometry(0.105, 0.105, 0.04, 18), 0.046, -0.118, 0.148, PALE, Math.PI / 2);
  cat.add(new THREE.BoxGeometry(0.049, 0.049, 0.009), 0.046, -0.118, 0.171, BRONZE);
  for (const side of [-1, 1]) {
    cat.add(new THREE.ConeGeometry(0.089, 0.18, 6), side * 0.126, 0.276, 0, GOLD, 0, -side * 0.24);
    cat.add(new THREE.SphereGeometry(0.026, 8, 6), side * 0.084, 0.166, 0.163, BRONZE);
    cat.add(new THREE.SphereGeometry(0.068, 12, 8), side * 0.109, -0.27, 0.095, PALE);
  }
  cat.add(new THREE.SphereGeometry(0.017, 8, 6), 0, 0.119, 0.182, JEWEL);
  cat.add(new THREE.CylinderGeometry(0.064, 0.068, 0.31, 10), -0.21, 0.063, 0.022, GOLD, 0, 0.23);
  cat.add(new THREE.SphereGeometry(0.078, 10, 8), -0.246, 0.2, 0.02, PALE);
  return cat.finish();
}

function crown() {
  const circlet = new Metalwork();
  circlet.add(new THREE.CylinderGeometry(0.28, 0.22, 0.18, 20), 0, -0.11, 0);
  circlet.add(new THREE.TorusGeometry(0.24, 0.036, 8, 22), 0, -0.18, 0, PALE, Math.PI / 2);
  circlet.add(new THREE.TorusGeometry(0.267, 0.023, 8, 22), 0, -0.024, 0, BRONZE, Math.PI / 2);
  for (let n = 0; n < 7; ++n) {
    const angle = n * Math.PI * 2 / 7;
    const x = Math.sin(angle);
    const z = Math.cos(angle);
    const spike = new THREE.ConeGeometry(0.14, 0.33, 5);
    spike.rotateX(0.29);
    spike.rotateY(angle);
    circlet.add(spike, x * 0.256, 0.094, z * 0.256);
    circlet.add(new THREE.SphereGeometry(0.04, 9, 6), x * 0.303, 0.25, z * 0.303, PALE);
    circlet.add(new THREE.OctahedronGeometry(0.054), x * 0.26, -0.089, z * 0.26, JEWEL);
  }
  return circlet.finish();
}

function wheel() {
  const helm = new Metalwork();
  helm.add(new THREE.TorusGeometry(0.235, 0.042, 8, 32), 0, 0, 0, GOLD);
  helm.add(new THREE.TorusGeometry(0.213, 0.012, 6, 30), 0, 0, 0.038, PALE);
  helm.add(new THREE.CylinderGeometry(0.093, 0.093, 0.1, 12), 0, 0, 0, GOLD, Math.PI / 2);
  helm.add(new THREE.OctahedronGeometry(0.059), 0, 0, 0.064, '#22ccd0');
  for (let i = 0; i < 8; ++i) {
    const angle = i * Math.PI / 4;
    const x = Math.sin(angle);
    const y = Math.cos(angle);
    helm.add(new THREE.CylinderGeometry(0.022, 0.015, 0.29, 7), x * 0.17, y * 0.17, 0, PALE, 0, -angle);
    helm.add(new THREE.SphereGeometry(0.043, 9, 7), x * 0.324, y * 0.324, 0, GOLD);
  }
  return helm.finish();
}

function compass() {
  const dial = new Metalwork();
  dial.add(new THREE.CylinderGeometry(0.277, 0.267, 0.103, 28), 0, 0, 0, BRONZE, Math.PI / 2);
  dial.add(new THREE.CylinderGeometry(0.248, 0.248, 0.134, 28), 0, 0, 0, '#103654', Math.PI / 2);
  dial.add(new THREE.TorusGeometry(0.26, 0.035, 8, 32), 0, 0, 0.06, PALE);
  dial.add(new THREE.TorusGeometry(0.064, 0.018, 6, 20), 0, 0.321, 0, GOLD);
  for (let n = 0; n < 8; ++n) {
    const angle = n * Math.PI / 4;
    const r = n % 2 === 0 ? 0.19 : 0.135;
    dial.add(new THREE.ConeGeometry(0.047, r, 4),
      Math.sin(angle) * r / 2, Math.cos(angle) * r / 2, 0.078, n === 0 ? JEWEL : PALE, 0, -angle);
  }
  dial.add(new THREE.SphereGeometry(0.041, 9, 6), 0, 0, 0.093, '#4ce1ee');
  return dial.finish();
}

function blueprint() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vEye;
      varying float vHeight;
      varying float vGold;
      attribute vec3 color;
      void main(){
        vec4 localView = modelViewMatrix * vec4(position, 1.);
        vNormal = normalize(normalMatrix * normal + vec3(1e-5));
        vEye = -localView.xyz;
        vHeight = position.y;
        vGold = dot(color, vec3(.45, .45, .1));
        gl_Position = projectionMatrix * localView;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vEye;
      varying float vHeight;
      varying float vGold;
      uniform float uTime;
      void main(){
        float d = abs(dot(normalize(vNormal + vec3(1e-5)), normalize(vEye + vec3(1e-5))));
        float rim = pow(max(0.0001, 1.0 - d), 1.4);
        float scan = smoothstep(.80, 1., sin(vHeight * 103. - uTime * 4.));
        vec3 base = vec3(.007, .13, .43) * (.42 + vGold);
        vec3 light = vec3(.32, 1.46, 1.84) * (rim + scan * .23);
        gl_FragColor = vec4(base + light, clamp(.49 + rim * .52 + scan * .12, 0., 1.));
      }
    `,
  });
}

const buildTrophy: Record<BigGoldId, () => THREE.BufferGeometry> = {
  golden_lucky_cat: luckyCat,
  harbor_crown: crown,
  captain_helm: wheel,
  mithril_compass: compass,
};

export class Showcase {
  private readonly locked = blueprint();
  private readonly gold = new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.47,
    roughness: 0.24,
    emissive: '#ff9411',
    emissiveIntensity: 0.21,
  });
  private readonly pieces: { id: BigGoldId; model: THREE.Mesh; sparkle: THREE.Mesh }[] = [];

  constructor(scene: THREE.Scene, props: HarborProps) {
    const glint = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff6cf').multiplyScalar(3.8) });
    const shape = new THREE.OctahedronGeometry(1);
    const ids = Object.keys(buildTrophy) as BigGoldId[];
    ids.forEach((id, n) => {
      const x = 0.46 + n * 0.795;
      const z = -0.76 - 0.18 * Math.sin(n * Math.PI / 3);
      const base = deckHeight(x, z);
      const rings: [number, number, string][] = [
        [0.74, 0.077, '#2d455f'], [0.694, 0.05, '#ffb328'], [0.63, 0.297, '#244461'],
        [0.68, 0.047, '#139db9'], [0.745, 0.082, '#ffb121'], [0.658, 0.033, '#fff6b7'],
        [0.595, 0.023, '#229bb2'],
      ];
      let y = base;
      for (const [d, h, color] of rings) {
        props.put('cylinder', x, y + h / 2, z, d, h, d, color);
        y += h;
      }
      props.put('rounded', x, base + 0.278, z + 0.311, 0.177, 0.177, 0.038, '#ffb321', 0, Math.PI / 4);
      props.put('rounded', x, base + 0.278, z + 0.338, 0.109, 0.109, 0.02, '#ffe8a7', 0, Math.PI / 4);
      const model = new THREE.Mesh(buildTrophy[id](), this.locked);
      model.position.set(x, y, z);
      const sparkle = new THREE.Mesh(shape, glint);
      sparkle.position.set(x + 0.19, y + model.geometry.boundingBox!.max.y * 0.88, z + 0.19);
      scene.add(model, sparkle);
      this.pieces.push({ id, model, sparkle });
    });
  }

  update(time: number, codex: readonly BigGoldId[]) {
    this.locked.uniforms.uTime.value = time;
    this.gold.emissiveIntensity = 0.23 + 0.1 * Math.sin(4 * time);
    this.pieces.forEach(({ id, model, sparkle }, n) => {
      const collected = codex.includes(id);
      model.material = collected ? this.gold : this.locked;
      model.castShadow = collected;
      const phase = n * 1.45 + time * 2;
      model.rotation.y = collected ? time * 0.79 : Math.sin(phase * 0.73) * 0.24;
      sparkle.visible = collected;
      const glint = Math.max(0, Math.sin(phase * 1.51)) ** 4;
      sparkle.scale.set(0.038, 0.119, 0.038).multiplyScalar(0.02 + glint);
      sparkle.rotation.z = time;
    });
  }
}
