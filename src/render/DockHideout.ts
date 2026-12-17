import * as THREE from 'three';
import { deckHeight } from '../game/map';
import { mulberry32 } from '../game/rng';
import type { BigGoldId } from '../game/types';
import { WEAPONS, type WeaponId } from '../game/weapons';
import { HarborLight, deckMaterial, paintedCanvas } from './HarborMaterials';
import { HarborProps } from './HarborProps';
import type { ModelLibrary } from './ModelLibrary';
import { EquippedWeapon } from './RaidActors';
import { ShibaRig } from './ShibaRig';
import { Showcase } from './Trophies';

const WIDTH = 12;
const DEPTH = 5.2;
const HERO_X = -0.46;
const HERO_Z = 0.38;
const BENCH_X = -1.8;
const BENCH_Z = -0.23;

function planking() {
  const c = paintedCanvas(2048);
  const random = mulberry32(5012);
  c.scale(c.canvas.width / WIDTH, c.canvas.height / DEPTH);
  c.translate(WIDTH / 2, DEPTH / 2);
  c.fillStyle = '#9e7253';
  c.fillRect(-6, -2.6, WIDTH, DEPTH);
  const boardHeight = DEPTH / 13;
  const colors = ['#edc993', '#eac18b', '#efcd9c', '#f4d7a9', '#e9c398'];
  for (let row = 0; row < 13; ++row) {
    const z = -DEPTH / 2 + row * boardHeight;
    const offset = (row % 3) * 1.27;
    for (let x = -WIDTH / 2 - offset; x < 6; x += 3.83) {
      c.fillStyle = colors[Math.floor(random() * colors.length)];
      c.fillRect(x + 0.005, z + 0.005, 3.817, boardHeight - 0.012);
      c.fillStyle = '#fff5cb82';
      c.fillRect(x + 0.02, z + 0.007, 3.77, 0.014);
      c.fillStyle = '#aa794d57';
      c.fillRect(x + 0.02, z + boardHeight - 0.024, 3.77, 0.015);
      for (let j = 0; j < 26; ++j) {
        const u = x + random() * 2.67;
        const v = z + 0.025 + random() * 0.346;
        c.lineWidth = 0.003 + 0.007 * random();
        c.strokeStyle = j % 3 === 0 ? '#ffd99873' : '#a765331a';
        c.beginPath();
        c.moveTo(u, v);
        c.quadraticCurveTo(u + 0.48, v + 0.024, u + 1.12 * random(), v - random() * 0.018);
        c.stroke();
      }
      for (const edge of [0.06, 3.76]) {
        for (const inset of [0.085, 0.315]) {
          c.fillStyle = '#936646aa';
          c.beginPath();
          c.arc(x + edge, z + inset, 0.016, 0, 2 * Math.PI);
          c.fill();
        }
      }
    }
  }
  c.save();
  c.translate(HERO_X, HERO_Z);
  c.globalAlpha = 0.3;
  c.strokeStyle = '#fff0b2';
  c.lineWidth = 0.024;
  for (let i = 0; i < 8; ++i) {
    const cardinal = i % 2 === 0;
    c.beginPath();
    c.arc(0, 0, 0.77, 0.09, Math.PI / 4 - 0.09);
    c.stroke();
    for (const side of [-1, 1]) {
      c.fillStyle = side < 0 ? '#fff0b2' : '#304f67';
      c.beginPath();
      c.moveTo(0.19, 0);
      c.lineTo(0.49, side * (cardinal ? 0.092 : 0.058));
      c.lineTo(cardinal ? 0.9 : 0.68, 0);
      c.fill();
    }
    c.rotate(Math.PI / 4);
  }
  c.restore();
  for (const [x, z, radius] of [[HERO_X, HERO_Z, 0.68], [BENCH_X, BENCH_Z, 0.9]]) {
    const shadow = c.createRadialGradient(x, z, 0, x, z, radius);
    shadow.addColorStop(0, '#5f311f61');
    shadow.addColorStop(1, '#65362000');
    c.fillStyle = shadow;
    c.fillRect(x - radius, z - radius, 2 * radius, 2 * radius);
  }
  return deckMaterial(c, 5);
}

function deckEdge(props: HarborProps) {
  const edge = DEPTH / 2;
  props.put('box', 0, -0.22, 0, WIDTH, 0.426, DEPTH, '#875736');
  props.put('box', 0, -0.054, edge, WIDTH, 0.116, 0.094, '#e7ad6e');
  props.put('box', 0, -0.171, edge, WIDTH, 0.094, 0.066, '#bd7545');
  props.put('box', 0, -0.257, edge, WIDTH, 0.08, 0.102, '#205773');
  for (let i = -4; i <= 4; ++i) {
    const x = i * 1.37;
    props.put('rounded', x, -0.144, edge + 0.044, 0.214, 0.31, 0.081, '#314862');
    props.put('rounded', x, -0.012, edge - 0.061, 0.214, 0.049, 0.209, '#486883');
    for (const y of [-0.062, -0.18]) {
      props.put('cylinder', x, y, edge + 0.09, 0.052, 0.021, 0.052, '#ffd27c', 0, 0, Math.PI / 2);
    }
  }
}

// A single colored cloth mesh carries the pennants along the slack rope.
function bunting(props: HarborProps) {
  const cloth = new THREE.BufferGeometry();
  const positions: number[] = [];
  const colors: number[] = [];
  const palette = ['#ff6d40', '#ffc436', '#10c8bf', '#fff6d4', '#ef5441'];
  const arch = (x: number) => 2.925 + x * x * 0.046;
  const spacing = 0.47;
  for (let i = -8; i <= 8; ++i) {
    const x = spacing * i;
    const z = -2.25;
    const y = arch(x);
    const color = new THREE.Color(palette[(i + 8) % palette.length]);
    const dy = arch(x + spacing / 2) - arch(x - spacing / 2);
    props.put('box', x, y, z, Math.hypot(spacing, dy) + 0.016, 0.019, 0.024, '#9f7859', 0, Math.atan2(dy, spacing));
    positions.push(x - 0.157, arch(x - 0.157), z, x + 0.044, y - 0.261, z + 0.06, x + 0.157, arch(x + 0.157), z);
    for (let j = 0; j < 3; ++j) colors.push(color.r, color.g, color.b);
  }
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cloth.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  cloth.computeVertexNormals();
  return new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

function scenery(scene: THREE.Scene) {
  const props = new HarborProps();
  const random = mulberry32(1604);
  for (const [x, width, z] of [[-16, 18, -38], [21, 19, -42], [-1, 11, -45]]) {
    for (let i = -2; i <= 2; ++i) {
      props.put('ball', x + i * 2.7, -0.45, z + random() * 4, width * 0.58,
        2.4 + random() * 1.9, 9.7, i % 2 === 0 ? '#8ccbd6' : '#a4e2db');
    }
  }
  for (const [x, y, z, size, drift] of [[-6, 3.65, -19, 1.15, 1], [11, 3.37, -18, 1.2, -1], [0.91, 3.79, -23, 0.74, 0.8]]) {
    const spread = size * drift;
    props.put('ball', x - 1.33 * spread, y + 0.23 * size, z, 3.16 * size, 0.78 * size, 1.1, '#ffecc9');
    props.put('ball', x - 0.26 * spread, y + 0.41 * size, z + 0.08, 2.85 * size, 1.16 * size, 1.34, '#fff4dc');
    props.put('ball', x + 1.25 * spread, y + 0.19 * size, z + 0.18, 3.25 * size, 0.68 * size, 1.05, '#fff4dc');
    props.put('ball', x, y, z + 0.46, 6.24 * size, 0.41 * size, 1.13, '#ffecc9');
  }
  const towerX = 7.5;
  const towerZ = -16.2;
  for (let i = -2; i <= 2; ++i) {
    const x = towerX + 0.87 * i;
    props.put('ball', x, -0.38, towerZ + 0.13 * i, 3.8, 1.38 + 0.5 * random(), 3.4, '#a9b9a3');
    props.put('ball', x, 0.041, towerZ + 0.18 * i, 2.55, 0.82 + random() * 0.46, 2.2, '#64bd85');
  }
  for (let i = 0; i < 5; ++i) {
    props.put('cylinder', towerX, 0.809 + i * 0.473, towerZ,
      1.25 - 0.106 * i, 0.48, 1.25 - 0.106 * i, i % 2 ? '#ef5844' : '#fff8d8');
  }
  props.put('cylinder', towerX, 3.03, towerZ, 1.26, 0.14, 1.26, '#33516b');
  props.put('cylinder', towerX, 3.37, towerZ, 0.67, 0.58, 0.67, '#ffde72');
  props.put('ball', towerX, 3.64, towerZ, 1.11, 0.48, 1.11, '#ef5544');
  props.put('cylinder', towerX, 4.02, towerZ, 0.061, 0.55, 0.061, '#304d62');
  props.put('rounded', towerX + 0.31, 4.17, towerZ, 0.62, 0.27, 0.054, '#ff7c36');
  props.build(scene, false);
}

function sailboat() {
  const boat = new THREE.Group();
  const parts = new HarborProps();
  parts.put('rounded', 0, 0, 0, 2.48, 0.34, 0.72, '#e85836');
  parts.put('rounded', 0, 0.16, 0, 2.5, 0.12, 0.75, '#fff4d8');
  parts.put('cylinder', 0, 1.16, 0, 0.046, 2.32, 0.046, '#3d607d');
  parts.build(boat, false);
  const sail = new THREE.BufferGeometry();
  sail.setAttribute('position', new THREE.Float32BufferAttribute([
    -1.16, 0.35, 0, -0.073, 0.35, 0.02, -0.073, 2.2, 0,
    0.074, 0.35, 0, 1.03, 0.35, 0.08, 0.074, 1.87, 0,
  ], 3));
  sail.setAttribute('color', new THREE.Float32BufferAttribute([
    0.97, 0.95, 0.78, 1, 1, 0.91, 1, 1, 0.94,
    0.97, 0.51, 0.063, 1, 0.31, 0.06, 0.99, 0.58, 0.054,
  ], 3));
  sail.computeVertexNormals();
  boat.add(new THREE.Mesh(sail, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  return boat;
}

export class DockHideout {
  readonly scene = new THREE.Scene();
  readonly cameraPosition = new THREE.Vector3(0, 2.02, 5.05);
  readonly cameraTarget = new THREE.Vector3(0, 1.15, 0);
  readonly workshopCameraPosition = new THREE.Vector3(1.9, 2.26, 7.24);
  readonly workshopCameraTarget = new THREE.Vector3(1.9, 1.06, 0);
  readonly workbench: THREE.Group;
  private readonly light = new HarborLight(this.scene, WIDTH / 2, DEPTH / 2, true);
  private readonly hero = new THREE.Group();
  private readonly weapon: EquippedWeapon;
  private readonly rig: ShibaRig;
  private preview: WeaponId = 'blaster';
  private progress = 1;
  private readonly showcase: Showcase;
  private readonly ship = sailboat();

  get heroRenderPos(): THREE.Vector3 { return this.hero.position; }
  get heroFacing(): number { return this.hero.rotation.y; }
  get workshopWeapon(): WeaponId { return this.preview; }
  get workshopSwitchProgress(): number { return this.progress; }
  get weaponGrip() { return this.rig.getWeaponGrip(this.hero); }

  constructor(models: ModelLibrary) {
    const props = new HarborProps();
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, DEPTH), planking());
    deck.rotation.x = -Math.PI / 2;
    deck.position.y = deckHeight(0, 0);
    deck.receiveShadow = true;
    deckEdge(props);
    props.container(-4.36, -1.67, 2.94, 1.42, 1.38, '#119bdb');
    props.container(-4.68, -1.67, 2.48, 1.35, 1.17, '#ff9135', 1.415);
    props.container(4.86, -1.65, 2.94, 1.49, 1.47, '#20c297');
    for (const x of [-2.67, 0.09, 3.29]) props.bollard(x, -2.29, 0.82);
    for (const x of [-4, 4]) {
      props.put('cylinder', x, 1.89, -2.25, 0.085, 3.78, 0.085, '#fbd18a');
      props.put('ball', x, 3.817, -2.25, 0.142, 0.17, 0.142, '#ffc858');
    }
    this.scene.add(deck, bunting(props), this.ship);
    scenery(this.scene);

    this.workbench = models.instantiate('dock_workbench');
    this.workbench.position.set(BENCH_X, deckHeight(BENCH_X, BENCH_Z), BENCH_Z);
    this.workbench.rotation.y = 0.34;
    this.weapon = new EquippedWeapon(models);
    const body = models.instantiate('shiba_operator');
    this.hero.add(body, this.weapon.root);
    this.rig = new ShibaRig(body, this.weapon.root);
    this.scene.add(this.hero, this.workbench);
    this.showcase = new Showcase(this.scene, props);
    props.build(this.scene);
    this.update(0, []);
  }

  previewWeapon(id: WeaponId, elapsed: number): void {
    this.preview = id;
    this.progress = THREE.MathUtils.clamp(elapsed / WEAPONS[id].switchDuration, 0, 1);
  }

  update(time: number, codex: readonly BigGoldId[], dt = 0) {
    this.light.update(time, 0, 0);
    const breath = Math.sin(time * 3.45);
    const greeting = Math.max(0, Math.sin(time * 1.34)) ** 12;
    this.hero.position.set(HERO_X, deckHeight(HERO_X, HERO_Z) + greeting * 0.078, HERO_Z);
    this.hero.rotation.set(0.018 * breath, -0.091 + 0.145 * Math.sin(time * 1.18), 0.037 * Math.sin(2.7 * time));
    this.hero.scale.set(1 - breath * 0.009, 1 + breath * 0.021 + greeting * 0.028, 1);
    this.progress = Math.min(1, this.progress + dt / WEAPONS[this.preview].switchDuration);
    this.weapon.apply(this.preview, this.progress);
    this.rig.pose({ weapon: this.preview, time, switchProgress: this.progress, lowReady: 1 });
    this.ship.position.set(1.12 + Math.sin(time * 0.163) * 1.7, -0.223 + Math.sin(time * 2) * 0.051, -12.9);
    this.ship.rotation.set(0, -0.264, 0.033 * Math.cos(time * 1.58));
    this.showcase.update(time, codex);
  }
}
