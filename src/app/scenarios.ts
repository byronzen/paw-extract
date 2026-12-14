import { BIG_GOLD, rollLoot } from '../game/loot';
import { CRATES, EXTRACT_PADS, START } from '../game/map';
import { mulberry32 } from '../game/rng';
import type { Simulation } from '../game/simulation';
import type { SimInput, Vec2 } from '../game/types';
import { GOLDEN_WEAPON_POOL, type WeaponId } from '../game/weapons';

export const SCENARIOS = [
  'title', 'outer_pier', 'loot_open', 'combat_roll', 'chip_select', 'vault_zone',
  'boss_crab', 'extract_climax', 'victory', 'defeat', 'workshop', 'mobile_combat', 'controls',
] as const;

export type ScenarioName = (typeof SCENARIOS)[number];
export type InputSource = SimInput | (() => SimInput);
type Play = (ticks: number, input?: InputSource, animate?: boolean) => void;

export const TPS_STAGE_CAMERA: Partial<Record<ScenarioName, { yaw: number; pitch: number }>> = {
  vault_zone: { yaw: 0, pitch: 6 * Math.PI / 180 },
  boss_crab: { yaw: 0.18, pitch: 5 * Math.PI / 180 },
};

const FIRE = { autoAim: true, fire: true };
const OPEN = { interact: true };

export function arrangeScenario(name: ScenarioName, sim: Simulation, play: Play): (() => SimInput) | undefined {
  if (name === 'title' || name === 'workshop') {
    if (name === 'workshop') {
      sim.profile.gold = 6850;
      sim.profile.upgrades.weapon = 1;
      sim.profile.upgrades.shotgun = 2;
      sim.profile.upgrades.rail_sniper = 1;
      sim.profile.upgrades.armor = 2;
      sim.profile.codex.push('golden_lucky_cat', 'harbor_crown');
    }
    sim.goToDock(name);
    return;
  }

  if (name === 'extract_climax' || name === 'victory' || name === 'defeat') sim.profile.upgrades.armor = 5;
  sim.startRaid(80723);
  const { player, enemies, crates } = sim.state;
  const pose = (position: Vec2, facing: number) => Object.assign(player, position, { facing });
  const stageWeapon = (weapon: WeaponId) => {
    sim.state.weapons.push(weapon);
    sim.state.activeWeapon = weapon;
  };

  switch (name) {
    case 'controls':
      pose(START, 1.45);
      sim.state.weapons.push(...GOLDEN_WEAPON_POOL);
      play(14);
      return;
    case 'outer_pier': {
      const running = { moveZ: -1, forwardHeld: true };
      pose({ x: -25.65, z: 29 }, Math.PI);
      for (const enemy of enemies) {
        if (enemy.squadId === 'west') enemy.attackCooldown = 3.1;
      }
      play(146, running);
      return () => running;
    }
    case 'loot_open': {
      const vault = crates.find((crate) => crate.id === 'vault-gold')!;
      pose({ x: vault.x - 1.86, z: vault.z + 0.10 }, 1.62);
      play(71, OPEN);
      return () => vault.opened ? {} : OPEN;
    }
    case 'combat_roll': {
      const raider = enemies.find((enemy) => enemy.id === 'pier-1')!;
      pose({ x: -12.45, z: 25.5 }, Math.PI);
      Object.assign(raider, { x: -13.05, z: 21.45, attackCooldown: 0.13 });
      play(1, { moveZ: -1, roll: true });
      play(2);
      return () => ({ fire: true, aimX: raider.x, aimZ: raider.z });
    }
    case 'chip_select': {
      const vault = crates.find((crate) => crate.id === 'vault-1')!;
      pose({ x: vault.x + 0.61, z: vault.z + 1.31 }, -2.7);
      play(72, OPEN);
      play(36);
      return;
    }
    case 'vault_zone': {
      const elite = enemies.find((enemy) => enemy.id === 'elite-1')!;
      const flanker = enemies.find((enemy) => enemy.id === 'vault-r1')!;
      const rusher = enemies.find((enemy) => enemy.id === 'vault-r2')!;
      pose({ x: -2.73, z: 3.85 }, 0);
      stageWeapon('shotgun');
      Object.assign(elite, { x: -0.6, z: -3.9, attackCooldown: 0.15 });
      Object.assign(flanker, { x: -4.35, z: 1.95, attackCooldown: 0.65 });
      Object.assign(rusher, { x: 0.9, z: -0.8, attackCooldown: 0.55 });
      play(16);
      return;
    }
    case 'boss_crab': {
      const boss = enemies.find((enemy) => enemy.kind === 'boss')!;
      pose({ x: 20.2, z: -17.05 }, 3.04);
      stageWeapon('rail_sniper');
      boss.attackCooldown = 0;
      play(24);
      return;
    }
    case 'extract_climax':
    case 'victory':
    case 'defeat': {
      const pad = EXTRACT_PADS[name === 'victory' ? 0 : 1];
      const contents = mulberry32(7902);
      pose({ x: pad.x - 0.9, z: pad.z + 0.6 }, -0.60);
      for (const rarity of ['epic', 'rare'] as const) {
        sim.addLoot(rollLoot(CRATES.find((crate) => crate.rarity === rarity)!, contents));
      }
      sim.addLoot(BIG_GOLD.harbor_crown);
      if (name === 'victory') sim.addLoot(BIG_GOLD.golden_lucky_cat);
      if (name === 'defeat') sim.addLoot(BIG_GOLD.captain_helm);
      // The wounded east-pad operator faces the same reinforcements through last stand and defeat.
      if (name !== 'victory') player.hp = Math.ceil(player.maxHp / 3);
      play(1, OPEN);
      if (name === 'extract_climax') {
        play(270);
        play(11, FIRE);
      } else if (name === 'victory') {
        play(485, FIRE, false);
      } else {
        play(480, {}, false);
      }
      return;
    }
    case 'mobile_combat':
      pose({ x: -11.2, z: 24.45 }, 2.7);
      sim.state.weapons.push('volt_smg');
      play(4, FIRE);
      return;
  }
}
