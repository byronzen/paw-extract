import type { SimEvent } from '../game/types';
import type { WeaponId } from '../game/weapons';

const BGM_ID = 'bgm_harbor_sunny';
const SHOTS = ['sfx_blaster_shot', 'sfx_blaster_shot_alt'] as const;
const WEAPON_SHOTS = {
  shotgun: 'sfx_shotgun_blast',
  volt_smg: 'sfx_smg_shot',
  rail_sniper: 'sfx_sniper_shot',
} as const satisfies Record<Exclude<WeaponId, 'blaster'>, string>;
const CUES = {
  enemy_hit: 'sfx_enemy_hit',
  armor_break: 'sfx_armor_break',
  player_armor_break: 'sfx_armor_break',
  enemy_ko: 'sfx_enemy_ko',
  dodge: 'sfx_dodge_roll',
  crate_channel: 'sfx_crate_channel',
  loot_open: 'sfx_loot_pop',
  weapon_switch: 'sfx_weapon_switch',
  jackpot: 'sfx_big_gold_jackpot',
  chip_select: 'sfx_chip_select',
  boss_telegraph: 'sfx_boss_telegraph',
  boss_slam: 'sfx_boss_slam',
  extract_start: 'sfx_extract_alarm',
  chopper: 'sfx_chopper_inbound',
  victory: 'sfx_victory_coins',
  upgrade: 'sfx_workshop_upgrade',
  defeat: 'sfx_defeat_safebox',
  click: 'sfx_ui_click',
} as const;

type Cue = (typeof CUES)[keyof typeof CUES] | (typeof SHOTS)[number] | (typeof WEAPON_SHOTS)[keyof typeof WEAPON_SHOTS];

interface Track {
  id: string;
  file: string;
}

function readTracks(manifest: unknown): Track[] {
  if (!manifest || typeof manifest !== 'object' || !('bgm' in manifest) || !('sfx' in manifest)
    || !Array.isArray(manifest.sfx)) {
    throw new Error('港湾音频清单格式无效');
  }
  const tracks: unknown[] = [manifest.bgm, ...manifest.sfx];
  const expected = new Set<string>([BGM_ID, ...SHOTS, ...Object.values(WEAPON_SHOTS), ...Object.values(CUES)]);
  const verified: Track[] = [];
  for (const track of tracks) {
    if (!track || typeof track !== 'object' || !('id' in track) || !('file' in track)
      || typeof track.id !== 'string' || typeof track.file !== 'string'
      || track.file !== `assets/audio/${track.id}.mp3` || !expected.delete(track.id)) {
      throw new Error('港湾音频清单含无效音轨');
    }
    verified.push({ id: track.id, file: track.file });
  }
  if (expected.size !== 0) throw new Error('港湾音频清单缺少音轨');
  return verified;
}

export class AudioManager {
  readonly decodedCache = new Map<string, AudioBuffer>();
  readonly context = new AudioContext();

  private readonly master = this.context.createGain();
  private readonly bgmBus = this.context.createGain();
  private readonly sfxBus = this.context.createGain();
  private readonly earliestCue = new Map<Cue, number>();
  private loading: Promise<void> | undefined;
  private resuming: Promise<void> | undefined;
  private bgm: AudioBufferSourceNode | undefined;
  private alternatingShot = 0;
  private isMuted = false;

  constructor() {
    const low = this.context.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 95;
    low.gain.value = 2.4;

    const presence = this.context.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2600;
    presence.Q.value = 0.85;
    presence.gain.value = 1.1;

    const high = this.context.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 3600;
    high.gain.value = 1.8;

    const compressor = this.context.createDynamicsCompressor();
    compressor.threshold.value = -4;
    compressor.ratio.value = 8;
    this.bgmBus.gain.value = 0.36;
    this.sfxBus.gain.value = 0.94;
    this.master.gain.value = 0.84;
    this.bgmBus.connect(low).connect(presence).connect(this.master);
    this.sfxBus.connect(high).connect(this.master);
    this.master.connect(compressor).connect(this.context.destination);
  }

  get muted(): boolean { return this.isMuted; }

  preload(): Promise<void> {
    this.loading ??= this.decodeTracks();
    return this.loading;
  }

  private async decodeTracks(): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const response = await fetch(`${base}assets/audio/manifest.json`);
    if (!response.ok) throw new Error(`港湾音频清单读取失败 (${response.status})`);
    const tracks = readTracks(await response.json());
    const decoded = await Promise.all(tracks.map(async ({ id, file }) => {
      const source = await fetch(`${base}${file}`);
      if (!source.ok) throw new Error(`音轨 ${id} 读取失败 (${source.status})`);
      const buffer = await this.context.decodeAudioData(await source.arrayBuffer());
      if (buffer.duration <= 0) throw new Error(`音轨 ${id} 长度无效`);
      return [id, buffer] as const;
    }));
    for (const [id, buffer] of decoded) this.decodedCache.set(id, buffer);
    this.startMusic();
  }

  unlock(): void {
    if (this.context.state === 'running' || this.resuming) return;
    this.resuming = this.context.resume().then(() => this.startMusic()).finally(() => {
      this.resuming = undefined;
    });
    void this.resuming.catch((error: unknown) => console.error('港湾音频启动失败', error));
  }

  toggleMute(): void {
    this.isMuted = !this.isMuted;
    this.master.gain.setTargetAtTime(this.isMuted ? 0 : 0.84, this.context.currentTime, 0.018);
    this.click();
  }

  click(): void { this.play(CUES.click, 0.53); }
  upgrade(): void { this.play(CUES.upgrade, 0.84); }
  weaponSwitch(): void { this.play(CUES.weapon_switch, 0.80); }

  private startMusic(): void {
    if (this.bgm || this.context.state !== 'running') return;
    const buffer = this.decodedCache.get(BGM_ID);
    if (!buffer) return;
    this.bgm = this.context.createBufferSource();
    this.bgm.buffer = buffer;
    this.bgm.loop = true;
    this.bgm.connect(this.bgmBus);
    this.bgm.start();
  }

  private play(id: Cue, volume = 0.82, rate = 1, delay = 0, spacing = 0): void {
    if (!this.decodedCache.has(id)) return;
    if (this.context.state !== 'running') {
      if (this.resuming) void this.resuming.then(() => this.play(id, volume, rate, delay, spacing), () => undefined);
      return;
    }
    const now = this.context.currentTime;
    if (now < (this.earliestCue.get(id) ?? 0)) return;
    this.earliestCue.set(id, now + spacing);
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = this.decodedCache.get(id)!;
    source.playbackRate.value = rate;
    gain.gain.value = volume;
    source.connect(gain).connect(this.sfxBus);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(now + delay);
  }

  react(events: readonly SimEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'shot': {
          if (event.owner !== 'player') break;
          const order = this.alternatingShot++;
          const variation = ((Math.imul(order + 1, 1664525) >>> 12) % 101) / 100;
          const weapon = event.weapon ?? 'blaster';
          if (weapon === 'blaster') this.play(SHOTS[order % 2], 0.86, 0.95 + variation * 0.1);
          else if (weapon === 'volt_smg') this.play(WEAPON_SHOTS[weapon], 0.67, 0.97 + variation * 0.06);
          else this.play(WEAPON_SHOTS[weapon], 0.94, 0.98 + variation * 0.04);
          break;
        }
        case 'weapon_switch':
          this.weaponSwitch();
          break;
        case 'player_hit':
          this.play(CUES.enemy_hit, 0.47, 0.78, 0, 0.08);
          break;
        case 'enemy_hit':
          this.play(CUES.enemy_hit, 0.66, event.critical ? 0.92 : 1.06, 0, 0.05);
          break;
        case 'loot_open':
          this.play(CUES.loot_open, 0.78);
          if (event.item.bigGoldId) this.play(CUES.jackpot, 0.92, 1, 0.09);
          break;
        case 'extract_start':
          this.play(CUES.extract_start, 0.88);
          this.play(CUES.chopper, 0.78, 1, 0.68);
          break;
        default:
          if (event.type in CUES) this.play(CUES[event.type as keyof typeof CUES]);
      }
    }
  }
}
