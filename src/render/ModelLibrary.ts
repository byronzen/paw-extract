import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const MODELS = {
  shiba_operator: 'assets/models/shiba_operator.glb',
  tactical_blaster: 'assets/models/tactical_blaster.glb',
  weapon_shotgun: 'assets/models/weapon_shotgun.glb',
  weapon_volt_smg: 'assets/models/weapon_volt_smg.glb',
  weapon_rail_sniper: 'assets/models/weapon_rail_sniper.glb',
  enemy_cat_raider: 'assets/models/enemy_cat_raider.glb',
  boss_mecha_crab: 'assets/models/boss_mecha_crab.glb',
  loot_crate_gold: 'assets/models/loot_crate_gold.glb',
  extract_beacon: 'assets/models/extract_beacon.glb',
  dock_workbench: 'assets/models/dock_workbench.glb',
  harbor_crane: 'assets/models/harbor_crane.glb',
  harbor_tugboat: 'assets/models/harbor_tugboat.glb',
} as const;

export type ModelId = keyof typeof MODELS;

interface ModelOptions {
  tint?: THREE.ColorRepresentation;
  glow?: THREE.ColorRepresentation;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const hitFlashes = new WeakMap<THREE.Material, THREE.IUniform<number>>();

export function setHitFlash(model: THREE.Object3D, amount: number): void {
  const intensity = THREE.MathUtils.clamp(amount, 0, 1);
  model.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      const uniform = hitFlashes.get(material);
      if (uniform) uniform.value = intensity;
    }
  });
}

// Repaint the midtones of the baked albedo, retaining dark hardware and bright trim.
function configureSurface(material: THREE.MeshStandardMaterial, options: ModelOptions, id: ModelId) {
  const paint = options.tint === undefined ? null : new THREE.Color(options.tint);
  const actor = id === 'shiba_operator' || id === 'enemy_cat_raider' || id === 'boss_mecha_crab';
  const boss = id === 'boss_mecha_crab';
  const flash = { value: 0 };
  hitFlashes.set(material, flash);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHitFlash = flash;
    shader.fragmentShader = 'uniform float uHitFlash;\n' +
      shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.60 * uHitFlash) * vec3(1.0, 0.94, 0.84);
      `);
    if (actor) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 N = normalize(normal + vec3(1e-5));
        vec3 V = normalize(vViewPosition + vec3(1e-5));
        float rim = pow(max(0.0001, 1.0 - abs(dot(N, V))), 3.0);
        totalEmissiveRadiance += vec3(0.11, 0.068, 0.025) * rim;
      `);
    }
    if (boss) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float value = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        vec3 enamelColor = mix(vec3(value), diffuseColor.rgb, 1.12);
        diffuseColor.rgb = clamp((enamelColor - 0.12) * 1.07 + 0.12, 0.0, 1.0);
      `);
    }
    if (paint === null) return;
    shader.uniforms.uPaint = { value: paint };
    shader.uniforms.uElite = { value: id === 'enemy_cat_raider' ? 1 : 0 };
    shader.fragmentShader = 'uniform vec3 uPaint;\nuniform float uElite;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float paintLight = dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11));
        float shine = smoothstep(0.28, 0.72, paintLight);
        vec3 enamel = mix(uPaint, vec3(1.0, 0.48, 0.045), uElite * shine);
        vec3 painted = enamel * min(1.3, 0.23 + paintLight * 1.3) + shine * 0.06;
        float paintMask = smoothstep(0.012, 0.105, paintLight) * (0.93 - uElite * 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, painted, paintMask);
      `);
  };
  material.customProgramCacheKey = () => `harbor-${boss ? 'crab' : actor ? 'actor' : 'prop'}-${paint ? 'enamel' : 'albedo'}`;
}

export class ModelLibrary {
  private readonly originals = new Map<ModelId, THREE.Group>();

  get loadedModels(): ModelId[] {
    return (Object.keys(MODELS) as ModelId[]).filter((id) => this.originals.has(id));
  }

  async load(environment?: THREE.Texture): Promise<void> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const entries = await Promise.all((Object.keys(MODELS) as ModelId[]).map(async (id) => {
      const { scene } = await loader.loadAsync('./' + MODELS[id]);
      scene.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry;
        if (geometry.attributes.color) geometry.deleteAttribute('color');
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) {
          material.vertexColors = false;
          material.needsUpdate = true;
          if (material instanceof THREE.MeshStandardMaterial) {
            material.metalness *= 0.78;
            // An explicit map lets the PBR models use stronger reflections than the deck.
            if (environment) material.envMap = environment;
            material.envMapIntensity = 0.72;
          }
        }
      });
      const bounds = new THREE.Box3().setFromObject(scene, true);
      if (bounds.isEmpty()) throw new Error('模型缺少网格 ' + id);
      const center = bounds.getCenter(new THREE.Vector3());
      const weapon = id === 'tactical_blaster' || id.startsWith('weapon_');
      scene.position.set(-center.x, weapon ? -center.y : -bounds.min.y, -center.z);
      // All four frozen weapons point down native -Z. Rotate about their centred grip pivot.
      const oriented = new THREE.Group();
      oriented.add(scene);
      if (weapon) oriented.rotation.y = Math.PI;
      else if (id !== 'extract_beacon' && id !== 'harbor_crane' && id !== 'harbor_tugboat') oriented.rotation.y = -Math.PI / 2;
      const pivot = new THREE.Group();
      pivot.name = id;
      pivot.add(oriented);
      return [id, pivot] as const;
    }));
    for (const [id, model] of entries) this.originals.set(id, model);
  }

  instantiate(id: ModelId, options: ModelOptions = {}): THREE.Group {
    const original = this.originals.get(id);
    if (!original) throw new Error('模型尚未载入 ' + id);
    const model = id === 'shiba_operator' ? SkeletonUtils.clone(original) : original.clone(true);
    if (!(model instanceof THREE.Group)) throw new Error('模型根节点类型错误 ' + id);
    const cloneMaterial = (source: THREE.Material) => {
      const material = source.clone();
      if (material instanceof THREE.MeshStandardMaterial) {
        if (options.glow !== undefined) material.emissive.set(options.glow).multiplyScalar(0.14);
        configureSurface(material, options, id);
      }
      return material;
    };
    model.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      if (child instanceof THREE.SkinnedMesh) child.frustumCulled = false;
      child.castShadow = options.castShadow ?? true;
      child.receiveShadow = options.receiveShadow ?? true;
      child.material = Array.isArray(child.material)
        ? child.material.map(cloneMaterial)
        : cloneMaterial(child.material);
    });
    return model;
  }
}
