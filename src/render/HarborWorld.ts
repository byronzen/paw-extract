import * as THREE from 'three';
import { BOSS_BOUNDS, CONTAINERS, EXTRACT_PADS, HALF_SIZE, VAULT_BOUNDS, deckHeight } from '../game/map';
import { mulberry32 } from '../game/rng';
import { deckMaterial, HarborLight, paintedCanvas } from './HarborMaterials';
import { HarborProps } from './HarborProps';
import type { ModelLibrary } from './ModelLibrary';

type Paint = CanvasRenderingContext2D;
const TAU = 2 * Math.PI;
const ivory = '#fffae9';

// Upper boxes sit on the four corner fittings of existing, collidable cover.
const fittingHeight = 0.044;
const stackColors = new Map([
  ['-19,25', '#18b89c'], ['24,23', '#137fd5'], ['-28,10', '#ff9b22'],
  ['-26,-12', '#f27a30'], ['3,-21', '#39c688'], ['-4.8,-1.4', '#148cd6'],
  ['10.4,-2.5', '#fa6936'], ['-7.2,-10.5', '#ffbe26'], ['9.8,8', '#249fd6'],
]);

function circle(c: Paint, x: number, z: number, radius: number, fill: string, width = 0) {
  c.beginPath();
  c.arc(x, z, radius, 0, TAU);
  if (width > 0) {
    c.strokeStyle = fill;
    c.lineWidth = width;
    c.stroke();
  } else {
    c.fillStyle = fill;
    c.fill();
  }
}

function paw(c: Paint, x: number, z: number, scale: number, color: string) {
  c.save();
  c.translate(x, z);
  c.scale(scale, scale);
  c.rotate(-0.26);
  for (const side of [-1, 1]) {
    circle(c, side * 0.19, 0.19, 0.3, color);
    circle(c, side * 0.2, -0.5, 0.16, color);
    circle(c, side * 0.56, -0.24, 0.16, color);
  }
  circle(c, 0, 0, 0.3, color);
  c.restore();
}

function paintHelipad(c: Paint, x: number, z: number, r: number) {
  c.save();
  c.translate(x, z);
  circle(c, 0, 0, r + 0.44, '#315258');
  circle(c, 0, 0, r + 0.2, '#109b76');
  circle(c, 0, 0, r - 0.04, ivory, 0.22);
  circle(c, 0, 0, r - 0.38, '#39bb8f');
  c.setLineDash([0.55, 0.37]);
  circle(c, 0, 0, r - 0.85, '#e6ffde', 0.092);
  c.setLineDash([]);
  circle(c, 0, 0, r - 1.27, '#20a782');
  c.fillStyle = ivory;
  for (const side of [-1, 1]) c.fillRect(side * 1.2 - 0.42, -2.35, 0.84, 4.7);
  c.fillRect(-0.8, -0.44, 1.6, 0.88);
  for (let i = 0; i < 8; ++i) {
    c.rotate(TAU / 8);
    c.fillStyle = i % 2 === 0 ? '#ffd461' : ivory;
    c.fillRect(-0.43, r + 0.08, 0.86, 0.22);
  }
  c.restore();
}

function hazard(c: Paint, x: number, z: number, angle: number, length: number) {
  c.save();
  c.translate(x, z);
  c.rotate(angle);
  c.beginPath();
  c.rect(0, 0, length, 0.72);
  c.clip();
  c.fillStyle = '#1e293b';
  c.fillRect(0, 0, length, 0.72);
  c.transform(1, 0, -0.72, 1, 0, 0);
  c.fillStyle = '#f59e0b';
  for (let u = 0; u < length + 1; u += 1.02) c.fillRect(u, 0, 0.55, 0.72);
  c.restore();
}

function paintDockSurface() {
  const size = 3072;
  const c = paintedCanvas(size);
  const side = 2 * HALF_SIZE;
  const random = mulberry32(2281);
  c.translate(size / 2, size / 2);
  c.scale(size / side, size / side);
  c.fillStyle = '#e9dac0';
  c.fillRect(-HALF_SIZE, -HALF_SIZE, side, side);
  const vault = VAULT_BOUNDS;
  const vw = vault.maxX - vault.minX;
  const vh = vault.maxZ - vault.minZ;
  const boss = BOSS_BOUNDS;
  const bw = boss.maxX - boss.minX;
  const bh = boss.maxZ - boss.minZ;
  const tarmac = c.createLinearGradient(vault.minX, vault.minZ, vault.maxX, vault.maxZ);
  tarmac.addColorStop(0, '#738598');
  tarmac.addColorStop(1, '#6d8094');
  c.fillStyle = tarmac;
  c.fillRect(vault.minX, vault.minZ, vw, vh);
  c.fillStyle = '#4a5568';
  c.fillRect(boss.minX, boss.minZ, bw, bh);

  // Large concrete slabs with light-catching bevels and expansion joints.
  for (let x = -HALF_SIZE; x < HALF_SIZE; x += 3.4) {
    for (let z = -HALF_SIZE; z < HALF_SIZE; z += 3.4) {
      c.fillStyle = random() < 0.5 ? 'rgba(49,43,27,.027)' : 'rgba(255,248,219,.037)';
      c.fillRect(x, z, 3.4, 3.4);
      c.lineWidth = 0.031;
      c.strokeStyle = 'rgba(42,50,63,.23)';
      c.strokeRect(x, z, 3.4, 3.4);
      c.lineWidth = 0.028;
      c.strokeStyle = 'rgba(255,255,237,.36)';
      c.strokeRect(x + 0.043, z + 0.043, 3.34, 3.34);
      if (random() < 0.38) {
        for (const u of [0.19, 3.21]) {
          for (const v of [0.19, 3.21]) circle(c, x + u, z + v, 0.042, '#45546540');
        }
      }
    }
  }

  c.lineWidth = 0.2;
  c.strokeStyle = '#289eae';
  c.strokeRect(-32.8, -32.8, 65.6, 65.6);
  c.strokeStyle = '#f9d582';
  c.strokeRect(vault.minX + 0.34, vault.minZ + 0.34, vw - 0.68, vh - 0.68);
  c.strokeStyle = '#fffae6cb';
  c.setLineDash([1, 0.75]);
  c.lineWidth = 0.12;
  c.strokeRect(vault.minX + 0.77, vault.minZ + 0.77, vw - 1.54, vh - 1.54);
  c.strokeStyle = '#128fa79e';
  c.strokeRect(-16, -16, 32, 32);
  c.setLineDash([]);
  c.fillStyle = '#147f918c';
  for (const x of [-13.1, 13.1]) {
    c.fillRect(x, 16.75, 0.09, 15.9);
    c.fillRect(x + 0.17, 16.75, 0.055, 15.9);
    for (let i = 0; i < 3; i++) {
      c.fillRect(x + 0.45, 26.5 + i * 0.45, 1.07, 0.22);
    }
  }
  paw(c, -9.6, 29, 1.36, '#167a8d76');
  paw(c, 2, 22.75, 1.44, '#167a8d76');
  paw(c, -23, -6, 1.31, '#167a8d76');
  paw(c, 0, 1.5, 2.2, '#f6ebc74d');

  hazard(c, boss.minX, boss.minZ, 0, bw);
  hazard(c, boss.maxX, boss.minZ, Math.PI / 2, bh);
  hazard(c, boss.maxX, boss.maxZ, Math.PI, bw);
  hazard(c, boss.minX, boss.maxZ, -Math.PI / 2, bh);
  c.save();
  c.translate(boss.minX + bw / 2, boss.minZ + bh / 2);
  circle(c, 0, 0, 7.9, '#f6a52f8c', 0.16);
  c.setLineDash([0.16, 0.52]);
  circle(c, 0, 0, 7.48, '#ffdc8f94', 0.33);
  c.setLineDash([]);
  for (let i = 0; i < 4; ++i) {
    c.rotate(Math.PI / 2);
    c.fillStyle = '#feb94bbb';
    c.fillRect(-0.81, 7.13, 1.62, 0.28);
    c.fillRect(-0.52, 6.67, 1.04, 0.21);
  }
  c.restore();

  // Embedded drain grills and painted cargo stands share the same deck draw.
  for (let i = -28; i <= 28; i += 8) {
    for (const z of [-31.9, 31.9]) {
      c.fillStyle = '#687783';
      c.fillRect(i - 0.95, z - 0.21, 1.9, 0.42);
      c.fillStyle = '#2c3e51';
      for (let dx = -0.84; dx <= 0.86; dx += 0.17) c.fillRect(i + dx, z - 0.14, 0.073, 0.28);
    }
  }
  for (const box of CONTAINERS) {
    const { x, z, width, depth } = box;
    const u = x - width / 2;
    const v = z - depth / 2;
    c.strokeStyle = '#fff3c6b8';
    c.lineWidth = 0.089;
    c.strokeRect(u - 0.24, v - 0.24, width + 0.48, depth + 0.48);
    c.fillStyle = '#122c4918';
    for (const offset of [0.26, 0.15, 0.075]) {
      c.fillRect(u - offset, v - offset, width + 2 * offset, depth + 2 * offset);
    }
  }
  for (const pad of EXTRACT_PADS) paintHelipad(c, pad.x, pad.z, pad.radius);
  for (let i = 0; i < 39000; ++i) {
    c.fillStyle = i % 2 === 0 ? 'rgba(48,43,36,.079)' : 'rgba(255,253,226,.135)';
    c.fillRect(random() * side - HALF_SIZE, random() * side - HALF_SIZE, 0.025 + random() * 0.073, 0.037);
  }
  return deckMaterial(c, 22);
}

function perimeter(props: HarborProps) {
  const edge = HALF_SIZE + 0.08;
  for (const side of [-1, 1]) {
    for (const turned of [false, true]) {
      const yaw = turned ? Math.PI / 2 : 0;
      for (let n = -32; n <= 32; n += 4) {
        const x = turned ? edge * side : n;
        const z = turned ? n : edge * side;
        props.bollard(x, z);
        if (n % 12 !== 0 && n < 32) {
          for (const level of [0.29, 0.56]) {
            props.put('box', x + (turned ? 0 : 2), level, z + (turned ? 2 : 0),
              3.76, 0.07, 0.095, level > 0.5 ? '#efae36' : '#49616e', yaw);
          }
          if (n === -16 || n === 8) {
            const inset = side * (edge - 0.14);
            props.lifeRing(turned ? inset : n + 2, turned ? n + 2 : inset, yaw);
          }
        }
        if (n === -28 || n === 20) {
          const out = side * (HALF_SIZE - 0.1);
          props.solarLamp(turned ? out : n + 2, turned ? n + 2 : out, yaw + (side > 0 ? Math.PI : 0));
        }
        if (n % 16 === 0) {
          const water = side * (edge + 14 + n / 8);
          props.buoy(turned ? water : n, turned ? n : water);
        }
        props.put('rounded', x, -0.19, z, 3.86, 0.34, 0.24, n % 8 ? '#ffe2a2' : '#de7c37', yaw);
        props.put('rounded', x, -0.67, z, 0.73, 0.92, 0.64, '#324358', yaw);
      }
    }
  }
}

function skyline(scene: THREE.Scene) {
  const distant = new HarborProps();
  const random = mulberry32(1809);
  for (let i = 0; i < 15; ++i) {
    const angle = (i + random() * 0.45) * TAU / 15;
    const radius = 70 + random() * 23;
    const x = Math.sin(angle) * radius, z = Math.cos(angle) * radius;
    const size = 0.78 + random() * 0.49;
    const y = 7 + random() * 11;
    // Distinct cloud banks with a flat base and a sunlit, asymmetric crown.
    distant.put('ball', x, y, z, 21 * size, 3 * size, 6, '#fff9ed', angle);
    for (const n of [-1, 0, 1]) {
      const u = n * 5.1 * size;
      distant.put('ball', x + Math.cos(angle) * u, y + (1 - n * 0.37) * size, z - Math.sin(angle) * u,
        9 * size, (n === 0 ? 8 : 5) * size, 8, '#fffaf1', angle);
    }
    const tower = i % 5 === 2;
    distant.put('ball', x, -1.85, z, 26 * size, 8, 19, '#62b5c6', angle);
    for (const n of [-1, 1]) {
      distant.put('ball', x + n * size * 5.1, -0.9, z - n * 2.1, 14 * size,
        tower ? 6 : 9 + random() * 10, 12, n < 0 ? '#45b5bd' : '#6ccfbc');
    }
    if (!tower) continue;
    for (let n = 0; n < 5; ++n) {
      const width = 3.8 - n * 0.31;
      distant.put('cylinder', x, 2.75 + n * 1.57, z, width, 1.58, width, n % 2 ? '#f2593c' : ivory);
    }
    distant.put('cylinder', x, 10.02, z, 3.54, 0.43, 3.54, '#305472');
    distant.put('cylinder', x, 10.96, z, 2.17, 1.52, 2.17, '#ffd56b');
    distant.put('ball', x, 11.8, z, 3.1, 1.24, 3.1, '#f14733');
    distant.put('cylinder', x, 12.75, z, 0.17, 1.7, 0.17, '#31455d');
  }
  distant.build(scene, false);
}

function cargoQuay(scene: THREE.Scene, models: ModelLibrary, props: HarborProps, west: boolean) {
  const x = west ? -37.7 : 18;
  const z = west ? 4 : -38.5;
  const yaw = west ? 0 : Math.PI / 2;
  const width = west ? 7.4 : 9;
  // On the crane mesh the feet are centred 2.45 m behind the boom pivot.
  const crane = models.instantiate('harbor_crane');
  crane.rotation.y = yaw;
  crane.position.set(x + (west ? 0 : 2.45), 0, z + (west ? 2.45 : -1));
  scene.add(crane);
  props.put('box', x, -0.66, z, width, 1.32, 14.6, '#66879b', yaw);
  props.put('box', x, -0.115, z, width + 0.09, 0.19, 14.68, '#ffaf39', yaw);
  for (const side of [-1, 1]) {
    const along = 5.48 * side;
    const px = x + (west ? 1.03 : along);
    const pz = z + (west ? along : 1.03);
    props.pallets(px, pz, side > 0 ? 4 : 2);
    for (const [u, v, tint] of [[-0.37, -1.11, '#ff5937'], [0.41, -1.11, '#13abb4'], [0.1, -1.82, '#ffb62e']] as const) {
      props.barrel(px + (west ? v : u), pz + (west ? u : v), tint);
    }
  }
}

export class HarborWorld {
  readonly scene = new THREE.Scene();
  readonly cameraContainers = CONTAINERS.map((box) => ({
    ...box,
    height: (box.height + fittingHeight) * (stackColors.has(`${box.x},${box.z}`) ? 2 : 1),
  }));
  private readonly light = new HarborLight(this.scene, HALF_SIZE, HALF_SIZE);
  private readonly sightline = { focus: new THREE.Vector2(), topdown: { value: true } };
  private readonly boats: THREE.Group[] = [];
  private readonly warningLights: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;

  constructor(models: ModelLibrary) {
    const props = new HarborProps();
    props.put('box', 0, -0.56, 0, HALF_SIZE * 2, 1.1, HALF_SIZE * 2, '#8096ab');
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALF_SIZE, 2 * HALF_SIZE), paintDockSurface());
    deck.rotation.x = -Math.PI / 2;
    deck.position.y = deckHeight(0, 0);
    deck.receiveShadow = true;
    this.scene.add(deck);
    for (const b of CONTAINERS) {
      props.container(b.x, b.z, b.width, b.depth, b.height, b.color);
      const top = stackColors.get(`${b.x},${b.z}`);
      if (top) props.container(b.x, b.z, b.width, b.depth, b.height, top, deckHeight(b.x, b.z) + b.height + fittingHeight);
    }
    perimeter(props);
    skyline(this.scene);
    for (const west of [false, true]) cargoQuay(this.scene, models, props, west);
    for (const [x, z, yaw] of [[-8, 39, -0.08], [39, -9, Math.PI / 2 + 0.08]]) {
      const tug = models.instantiate('harbor_tugboat', { castShadow: false });
      tug.position.set(x, -1.03, z);
      tug.rotation.set(0, yaw, 0, 'YXZ');
      this.scene.add(tug);
      this.boats.push(tug);
    }
    const { minX, maxX, minZ, maxZ } = BOSS_BOUNDS;
    const lights = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: '#ff1835' }), 8,
    );
    const matrix = new THREE.Matrix4();
    let index = 0;
    for (const x of [minX + 0.39, maxX - 0.39]) {
      for (const z of [minZ + 0.39, minZ + 7, maxZ - 7, maxZ - 0.39]) {
        const y = deckHeight(x, z);
        props.put('cylinder', x, y + 0.04, z, 0.59, 0.08, 0.59, '#162a43');
        matrix.makeScale(0.216, 0.139, 0.216).setPosition(x, y + 0.1, z);
        lights.setMatrixAt(index++, matrix);
      }
    }
    this.warningLights = lights;
    this.scene.add(lights);
    props.build(this.scene, true, this.sightline);
  }

  update(time: number, focusX: number, focusZ: number, mobile: boolean, topdown: boolean) {
    this.light.update(time, focusX, focusZ);
    this.sightline.focus.set(focusX, focusZ);
    this.sightline.topdown.value = topdown;
    this.boats.forEach((boat, i) => {
      const swell = time * 1.24 + i * 2.4;
      boat.position.y = -1.03 + 0.085 * Math.sin(swell);
      boat.rotation.z = 0.025 * Math.cos(swell * 0.91);
      boat.rotation.x = 0.018 * Math.sin(swell * 1.08);
    });
    this.warningLights.material.color.set('#ff163d').multiplyScalar(2.2 + Math.sin(time * 6.9) * 1.15);
    this.warningLights.visible = !mobile || (focusX > 0 && focusZ < 0);
  }
}
