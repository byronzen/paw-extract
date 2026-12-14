import * as THREE from 'three';
import { WEAPONS, type WeaponId } from '../game/weapons';

const PALM = 0.045;
const UP = new THREE.Vector3(0, 1, 0);
const MOUNTS = {
  blaster: {
    position: new THREE.Vector3(-0.21, 0.59, 0.48), pitch: 0, torsoYaw: -0.46,
    grip: new THREE.Vector3(0, -0.095, -0.16), forend: new THREE.Vector3(0, -0.035, 0.12),
  },
  shotgun: {
    position: new THREE.Vector3(-0.20, 0.57, 0.47), pitch: 0.02, torsoYaw: -0.49,
    grip: new THREE.Vector3(0, -0.085, -0.21), forend: new THREE.Vector3(0, -0.040, 0.14),
  },
  volt_smg: {
    position: new THREE.Vector3(-0.30, 0.60, 0.50), pitch: 0, torsoYaw: 0,
    grip: new THREE.Vector3(0, -0.095, -0.17), forend: null,
  },
  rail_sniper: {
    position: new THREE.Vector3(-0.22, 0.60, 0.55), pitch: 0, torsoYaw: -0.49,
    grip: new THREE.Vector3(0, -0.110, -0.26), forend: new THREE.Vector3(0, -0.050, 0.08),
  },
};

interface Pose {
  weapon: WeaponId;
  time: number;
  switchProgress?: number;
  recoil?: number;
  shotAge?: number;
  gait?: number;
  stride?: number;
  sprint?: number;
  lowReady?: number;
  rollTuck?: number;
}

function bone(skeleton: THREE.Skeleton, name: string): THREE.Bone {
  const joint = skeleton.getBoneByName(name);
  if (!joint) throw new Error('阿柴骨骼缺失 ' + name);
  return joint;
}

// Solve in Torso space so a roll, camera-facing turn or non-uniform gait scale
// shared by the weapon and skin never changes either arm's reach.
class Arm {
  readonly upper: THREE.Bone;
  readonly hand: THREE.Bone;
  private readonly fore: THREE.Bone;
  private readonly shoulder: THREE.Vector3;
  private readonly upperLength: number;
  private readonly foreLength: number;
  private readonly upperBind: THREE.Quaternion;
  private readonly foreBind: THREE.Quaternion;
  private readonly upperAxis: THREE.Vector3;
  private readonly foreAxis: THREE.Vector3;
  private readonly pole: THREE.Vector3;
  private readonly axis = new THREE.Vector3();
  private readonly elbow = new THREE.Vector3();
  private readonly lower = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();

  constructor(skeleton: THREE.Skeleton, side: 'R' | 'L') {
    this.upper = bone(skeleton, 'UpperArm_' + side);
    this.fore = bone(skeleton, 'ForeArm_' + side);
    this.hand = bone(skeleton, 'Hand_' + side);
    this.shoulder = this.upper.position.clone();
    this.upperLength = this.fore.position.y;
    this.foreLength = this.hand.position.y;
    this.upperBind = this.upper.quaternion.clone();
    this.foreBind = this.fore.quaternion.clone();
    this.upperAxis = UP.clone().applyQuaternion(this.upperBind);
    this.foreAxis = UP.clone().applyQuaternion(this.foreBind);
    this.pole = new THREE.Vector3(0.2, -1, side === 'R' ? 1.25 : -1.25);
  }

  solve(target: THREE.Vector3, advance = 0, twist = 0): void {
    this.upper.position.copy(this.shoulder);
    this.upper.position.x += advance;
    const axis = this.axis.subVectors(target, this.upper.position);
    const distance = axis.length();
    axis.normalize();
    // Lengthen the two segments without scaling the paw or widening the sleeve.
    const stretch = THREE.MathUtils.clamp((distance - PALM + 0.012) / (this.upperLength + this.foreLength), 1, 1.22);
    this.fore.position.y = this.upperLength * stretch;
    this.hand.position.y = this.foreLength * stretch;
    const a = this.fore.position.y;
    const b = this.hand.position.y + PALM;
    const reach = THREE.MathUtils.clamp(distance, Math.abs(a - b) + 0.0001, a + b - 0.0001);
    const along = (a * a - b * b + reach * reach) / (2 * reach);
    const bend = Math.sqrt(Math.max(0, a * a - along * along));
    const elbow = this.elbow.copy(this.pole).addScaledVector(axis, -axis.dot(this.pole));
    elbow.setLength(bend).addScaledVector(axis, along);
    this.lower.copy(axis).multiplyScalar(reach).sub(elbow).normalize();
    this.upper.quaternion.setFromUnitVectors(this.upperAxis, elbow.normalize()).multiply(this.upperBind);
    this.lower.applyQuaternion(this.inverse.copy(this.upper.quaternion).invert());
    this.fore.quaternion.setFromUnitVectors(this.foreAxis, this.lower).multiply(this.foreBind);
    this.hand.quaternion.setFromAxisAngle(UP, twist);
  }
}

export class ShibaRig {
  private readonly skeleton: THREE.Skeleton;
  private readonly torso: THREE.Bone;
  private readonly torsoRest: THREE.Vector3;
  private readonly head: THREE.Bone;
  private readonly right: Arm;
  private readonly left: Arm;
  private readonly toTorso = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private readonly anchor = new THREE.Vector3();
  private readonly forend = new THREE.Vector3();
  private readonly muzzle = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly angles = new THREE.Euler();
  private active: WeaponId = 'blaster';

  constructor(private readonly body: THREE.Group, private readonly weapon: THREE.Group, private readonly center = 0) {
    const mesh = body.getObjectByProperty('isSkinnedMesh', true);
    if (!(mesh instanceof THREE.SkinnedMesh)) throw new Error('阿柴模型缺少蒙皮');
    this.skeleton = mesh.skeleton;
    this.torso = bone(mesh.skeleton, 'Torso');
    this.torsoRest = this.torso.position.clone();
    this.head = bone(mesh.skeleton, 'Head');
    this.right = new Arm(mesh.skeleton, 'R');
    this.left = new Arm(mesh.skeleton, 'L');
  }

  pose({ weapon: id, time, switchProgress = 1, recoil = 0, shotAge = Infinity,
         gait = 0, stride = 0, sprint = 0, lowReady = 0, rollTuck = 0 }: Pose): void {
    this.active = id;
    const mount = MOUNTS[id];
    const spec = WEAPONS[id];
    const twoHanded = spec.gripStyle === 'two_handed';
    const { smoothstep } = THREE.MathUtils;
    const arc = Math.sin(Math.PI * switchProgress);
    const tuck = (0.35 * stride + 0.65 * sprint) * (0.9 + 0.1 * Math.cos(2 * gait));
    const { position, rotation } = this.weapon;
    position.copy(mount.position);
    position.x += (twoHanded ? 0.055 : -0.025) * lowReady - 0.018 * rollTuck;
    position.y += (0.555 - position.y) * lowReady - this.center - tuck * 0.018 + recoil * 0.008;
    position.z -= 0.052 * lowReady + 0.041 * tuck + 0.057 * recoil + 0.055 * rollTuck;
    rotation.set(mount.pitch + (twoHanded ? 0.25 : 0.33) * lowReady + 0.07 * tuck - 0.105 * recoil,
      spec.muzzleYaw + (twoHanded ? 0.57 : -0.12) * lowReady + 0.06 * tuck, 0, 'YXZ');
    // Convert the calibrated neutral muzzle back to the centred model's frame.
    this.angles.set(mount.pitch, spec.muzzleYaw, 0, 'YXZ');
    this.muzzle.set(spec.muzzleX, spec.muzzleY, spec.muzzleZ).sub(mount.position)
      .applyQuaternion(this.rotation.setFromEuler(this.angles).invert());

    let twist = 0;
    if (mount.forend) this.forend.copy(mount.forend);
    switch (id) {
      case 'volt_smg': {
        // Rotate around the grip. The wrist lifts and rolls with the magazine.
        const spin = Math.PI * 2 * smoothstep(switchProgress, 0, 1);
        this.point.copy(mount.grip).applyQuaternion(this.weapon.quaternion);
        rotation.z -= spin;
        position.add(this.point).sub(this.point.copy(mount.grip).applyQuaternion(this.weapon.quaternion));
        position.x -= 0.075 * arc;
        position.y += (0.077 + 0.010 * sprint) * (1 - Math.cos(spin));
        twist = -0.9 * Math.sin(spin);
        break;
      }
      case 'blaster':
        this.forend.z -= 0.055 * (smoothstep(switchProgress, 0.14, 0.4) - smoothstep(switchProgress, 0.43, 0.74));
        rotation.x -= 0.105 * arc;
        position.y += 0.019 * arc;
        break;
      case 'shotgun': {
        const rack = smoothstep(switchProgress, 0, 0.37) - smoothstep(switchProgress, 0.42, 0.74);
        const pump = smoothstep(shotAge, 0.04, 0.15) - smoothstep(shotAge, 0.17, 0.32);
        this.forend.z -= 0.075 * Math.max(rack, pump);
        rotation.x -= 0.135 * rack;
        rotation.z -= 0.09 * rack;
        break;
      }
      case 'rail_sniper':
        position.z -= 0.046 * arc;
        position.y -= 0.013 * arc;
        rotation.x += 0.025 * arc;
        break;
    }

    // In the native rig +X is forward and +Z points to the right paw.
    // Transfer weight toward the grip so even the long rail stays in reach.
    const brace = twoHanded ? 1 - 0.45 * lowReady : 0;
    this.torso.position.set(0.052, -0.015, 0.055).multiplyScalar(brace).add(this.torsoRest);
    this.torso.rotation.set(0.065 * brace, mount.torsoYaw * (1 - 0.22 * lowReady), -0.08 * brace, 'YXZ');
    const tilt = lowReady * (0.035 + Math.sin(time * 3.8) * 0.065);
    this.angles.set(tilt, -0.03 * brace, 0, 'YXZ');
    this.head.quaternion.copy(this.torso.quaternion).invert().multiply(this.rotation.setFromEuler(this.angles));
    this.torso.updateWorldMatrix(true, false);
    this.weapon.updateWorldMatrix(true, false);
    this.toTorso.copy(this.torso.matrixWorld).invert();
    this.right.solve(this.point.copy(mount.grip).applyMatrix4(this.weapon.matrixWorld).applyMatrix4(this.toTorso), 0, twist);
    if (twoHanded) {
      this.left.solve(this.point.copy(this.forend).applyMatrix4(this.weapon.matrixWorld).applyMatrix4(this.toTorso), 0.055);
    } else {
      this.point.set(0.48, 0.48 + 0.01 * Math.sin(time * 3.2), 0.16 + 0.079 * stride * Math.sin(gait));
      this.left.solve(this.point.applyMatrix4(this.body.matrixWorld).applyMatrix4(this.toTorso));
    }
  }

  copyPose(source: ShibaRig): void {
    // All five bodies are clones of the same skin, in the same joint order.
    this.skeleton.bones.forEach((joint, index) => {
      const other = source.skeleton.bones[index];
      joint.position.copy(other.position);
      joint.quaternion.copy(other.quaternion);
      joint.scale.copy(other.scale);
    });
  }

  getMuzzle(target: THREE.Vector3, direction?: THREE.Vector3): THREE.Vector3 {
    this.weapon.updateWorldMatrix(true, false);
    direction?.set(0, 0, 1).transformDirection(this.weapon.matrixWorld);
    return target.copy(this.muzzle).applyMatrix4(this.weapon.matrixWorld);
  }

  private gap(arm: Arm, grip: THREE.Vector3): number {
    arm.hand.localToWorld(this.point.set(0, PALM, 0));
    this.weapon.localToWorld(this.anchor.copy(grip));
    return this.point.distanceTo(this.anchor);
  }

  getWeaponGrip(feet: THREE.Object3D) {
    const weapon = this.active;
    const style = WEAPONS[weapon].gripStyle;
    return {
      weapon, style,
      rightHandGap: this.gap(this.right, MOUNTS[weapon].grip),
      leftHandGap: style === 'one_handed' ? null : this.gap(this.left, this.forend),
      weaponHeight: this.weapon.getWorldPosition(this.point).y - feet.getWorldPosition(this.anchor).y,
    };
  }
}
