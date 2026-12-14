import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mulberry32 } from '../game/rng';

export function createHarborEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const room = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    return pmrem.fromScene(room, 0.04);
  } finally {
    room.dispose();
    pmrem.dispose();
  }
}

export function paintedCanvas(size: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法绘制码头纹理');
  return context;
}

export function paintTexture(context: CanvasRenderingContext2D): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(context.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function deckMaterial(context: CanvasRenderingContext2D, repeat: number): THREE.MeshStandardMaterial {
  const roughness = paintedCanvas(256);
  const random = mulberry32(830);
  const paper = roughness.createImageData(256, 256);
  for (let i = 0; i < paper.data.length; i += 4) {
    const grit = 183 + random() * 62;
    paper.data[i] = paper.data[i + 1] = paper.data[i + 2] = grit;
    paper.data[i + 3] = 255;
  }
  roughness.putImageData(paper, 0, 0);
  const grain = new THREE.CanvasTexture(roughness.canvas);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(repeat, repeat);
  return new THREE.MeshStandardMaterial({
    map: paintTexture(context),
    roughnessMap: grain,
    bumpMap: grain,
    bumpScale: 0.038,
    roughness: 1,
    metalness: 0.025,
    envMapIntensity: 0.22,
  });
}

const worldVertex = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vWorld = (modelMatrix * vec4(position, 1.)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  }
`;

const horizonShader = /* glsl */ `
  uniform vec3 uSky;
  uniform vec3 uAzure;
  uniform vec3 uSun;
  varying vec3 vWorld;
  void main() {
    vec3 viewRay = normalize(vWorld - cameraPosition + vec3(1e-5));
    float height = max(0., viewRay.y);
    vec3 sky = mix(uAzure, uSky, smoothstep(0., .185, height));
    float rim = 1. - smoothstep(0., .048, height);
    float light = pow(max(0.0001, dot(viewRay, normalize(vec3(-.44, .22, -1.) + vec3(1e-5)))), 21.);
    gl_FragColor = vec4(mix(sky, uSun, .76 * rim) + light * .16, 1.);
  }
`;

const seaShader = /* glsl */ `
  uniform float uTime;
  uniform vec2 uCenter;
  uniform vec2 uHalfSize;
  uniform vec3 uDeep;
  uniform vec3 uTeal;
  varying vec3 vWorld;

  float ripple(vec2 p, float time) {
    return sin(p.x * 2.7 + sin(p.y * 3.7) + time) * .3
         + sin(p.y * 6.3 + sin(p.x * 1.7 - time) * 1.6 + time * 1.3) * .5
         + cos(p.x * 4.2 - p.y * 5.6 + time * .7) * .2;
  }
  void main() {
    vec2 p = vWorld.xz;
    vec2 q = abs(p - uCenter) - uHalfSize;
    float shore = length(max(q, vec2(0.))) + min(0., max(q.x, q.y));
    float wave = ripple(p, uTime);
    float fine = ripple(p * 2.25, -uTime * .82);
    float viewDistance = length(cameraPosition - vWorld);
    float bank = 1. - smoothstep(.1, 7.2, shore + .7 * wave);
    float distFade = 1. - smoothstep(10., 75., viewDistance);
    float swell = ripple(p * .32, uTime * .51);
    vec3 water = mix(uDeep, uTeal, clamp(.21 + .58 * bank + .09 * swell + .12 * wave, 0., 1.));
    float sparkles = smoothstep(.81, .93, .7 * wave + .3 * fine);
    float shoal = .11 * smoothstep(.4, .73, wave);
    float crest = shore - .33 * wave - .15 * sin(uTime * 1.7 + p.x + p.y);
    float edge = 1. - smoothstep(.05, .21, abs(crest - .22));
    float wash = (1. - smoothstep(.02, .12, abs(crest - .8))) * smoothstep(-.12, .42, fine);
    float foam = (1. - smoothstep(.08, .49, shore + .09 * fine)) * .56 + edge + wash;
    float lace = smoothstep(.12, .76, fine + wave * .27);
    foam *= .71 + .39 * lace;
    water *= .74 + .26 * smoothstep(0., .42, shore);
    water += vec3(.12, .26, .21) * lace * bank * distFade;
    water += (vec3(.65, 1., 1.) * shoal + vec3(2.9, 2.9, 2.3) * sparkles) * distFade;
    water = mix(water, vec3(.93, 1.23, 1.15), min(1., foam * .88));
    water = mix(water, vec3(.23, .58, .83), smoothstep(17., 95., viewDistance));
    gl_FragColor = vec4(water, 1.);
  }
`;

// The sky sphere moves with the camera's focus. The sea stays in world space so
// that foam and highlights never drift with camera movement.
export class HarborLight {
  private readonly sky: THREE.Mesh;
  private readonly sun = new THREE.DirectionalLight('#fff3d6', 1.55);
  private readonly clock = { value: 0 };

  constructor(scene: THREE.Scene, halfWidth: number, halfDepth: number, dock = false) {
    scene.background = new THREE.Color('#b8ecff');
    const skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSky: { value: new THREE.Color('#5ec7ff') },
        uAzure: { value: new THREE.Color('#b8ecff') },
        uSun: { value: new THREE.Color('#fff2d6') },
      },
      vertexShader: worldVertex,
      fragmentShader: horizonShader,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(85, 32, 15), skyMaterial);
    this.sky.renderOrder = -10;
    const seaMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.clock,
        uCenter: { value: new THREE.Vector2(0, 0) },
        uHalfSize: { value: new THREE.Vector2(halfWidth, halfDepth) },
        uDeep: { value: new THREE.Color('#1497c6') },
        uTeal: { value: new THREE.Color('#2ec4d6') },
      },
      vertexShader: worldVertex,
      fragmentShader: seaShader,
    });
    const ocean = new THREE.Mesh(new THREE.PlaneGeometry(290, 290), seaMaterial);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.y = dock ? -0.25 : -0.58;
    const sun = this.sun;
    sun.castShadow = true;
    const span = dock ? 6.5 : 19;
    const ortho = sun.shadow.camera;
    ortho.left = ortho.bottom = -span;
    ortho.right = ortho.top = span;
    ortho.near = 0.5;
    ortho.far = 64;
    ortho.updateProjectionMatrix();
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.radius = 2.0;
    sun.shadow.normalBias = dock ? 0.009 : 0.022;
    sun.shadow.bias = -0.00013;
    const skyLight = new THREE.HemisphereLight('#8ad8ff', '#d4b892', 0.42);
    const fill = new THREE.DirectionalLight('#ffe7b5', dock ? 0.22 : 0.30);
    fill.position.set(5, 3, -6);
    if (dock) {
      const bounce = new THREE.DirectionalLight('#fff0cf', 0.22);
      bounce.position.set(6, 5, 10);
      scene.add(bounce);
    }
    scene.add(this.sky, ocean, sun, sun.target, skyLight, fill);
    this.update(0, 0, 0);
  }

  update(time: number, x: number, z: number): void {
    this.clock.value = time;
    this.sky.position.set(x, 0, z);
    const snapX = Math.round(x * 16) / 16;
    const snapZ = Math.round(z * 16) / 16;
    this.sun.target.position.set(snapX, 0, snapZ);
    this.sun.position.set(snapX - 10, 19, snapZ + 9);
  }
}
