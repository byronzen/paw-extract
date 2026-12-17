import { DT } from '../game/combat';
import type { RunState, ZoneId } from '../game/types';

declare global {
  interface Window {
    __PAW_TELEMETRY_URL__?: string;
  }
}

const STORAGE_KEY = 'paw-extract-telemetry-v1';
const EMPTY_FUNNEL = {
  sessions: 0,
  raidsStarted: 0,
  victories: 0,
  defeats: 0,
  replays: 0,
  totalRaidSec: 0,
  avgRaidSec: 0,
  mobileRuns: 0,
  desktopRuns: 0,
  weaponPickups: 0,
};

type FunnelSummary = typeof EMPTY_FUNNEL;
type TelemetryEvent =
  | { type: 'session_start' | 'replay_click' | 'weapon_pickup' }
  | { type: 'raid_start'; mobile: boolean }
  | { type: 'raid_victory' | 'raid_defeat'; durationSec: number; earnedGold: number; zone: ZoneId };

function averageRaidSec({ totalRaidSec, victories, defeats }: FunnelSummary): number {
  const completed = victories + defeats;
  return completed ? totalRaidSec / completed : 0;
}

function decodeSummary(json: string | null): FunnelSummary {
  const summary = { ...EMPTY_FUNNEL };
  let saved: unknown;
  try {
    saved = JSON.parse(json ?? 'null');
  } catch {
    return summary;
  }
  if (typeof saved !== 'object' || saved === null) return summary;
  for (const key of Object.keys(summary) as (keyof FunnelSummary)[]) {
    const value: unknown = Reflect.get(saved, key);
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) summary[key] = value;
  }
  summary.avgRaidSec = averageRaidSec(summary);
  return summary;
}

function httpsEndpoint(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value.trim())) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    return;
  }
}

export class Telemetry {
  private summary = { ...EMPTY_FUNNEL };
  private storageBlocked = false;

  getFunnelSummary(): FunnelSummary {
    if (!this.storageBlocked) {
      try {
        this.summary = decodeSummary(window.localStorage.getItem(STORAGE_KEY));
      } catch {
        this.storageBlocked = true;
      }
    }
    return { ...this.summary };
  }

  record(event: TelemetryEvent): void {
    const summary = this.getFunnelSummary();
    const payload: Record<string, string | number | boolean> = { type: event.type };
    switch (event.type) {
      case 'session_start':
        summary.sessions++;
        break;
      case 'raid_start':
        summary.raidsStarted++;
        summary[event.mobile ? 'mobileRuns' : 'desktopRuns']++;
        payload.mobile = event.mobile;
        break;
      case 'weapon_pickup':
        summary.weaponPickups++;
        break;
      case 'replay_click':
        summary.replays++;
        break;
      case 'raid_victory':
      case 'raid_defeat':
        summary[event.type === 'raid_victory' ? 'victories' : 'defeats']++;
        summary.totalRaidSec += event.durationSec;
        summary.avgRaidSec = averageRaidSec(summary);
        payload.durationSec = event.durationSec;
        payload.earnedGold = event.earnedGold;
        payload.zone = event.zone;
        break;
    }
    this.summary = summary;
    if (!this.storageBlocked) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(summary));
      } catch {
        this.storageBlocked = true;
      }
    }
    try {
      const url = httpsEndpoint(window.__PAW_TELEMETRY_URL__)
        ?? httpsEndpoint(new URLSearchParams(window.location.search).get('telemetry'));
      if (!url) return;
      window.navigator.sendBeacon(url, JSON.stringify(payload));
    } catch {
      // Delivery is best effort and does not affect the local funnel.
    }
  }
}

export function formatFeedbackReport(state: Pick<RunState, 'tick' | 'phase' | 'result'>, mobile: boolean): string {
  const seconds = Math.floor(state.tick * DT);
  const minutes = Math.floor(seconds / 60);
  const remainder = String(seconds % 60).padStart(2, '0');
  const outcome = state.phase === 'victory' ? '撤离成功' : '行动失利';
  const earned = state.result?.earned ?? 0;
  return `【金港柴兵试玩反馈】${mobile ? '手机端' : '桌面端'} | 耗时 ${minutes}分${remainder}秒 | ${outcome}(+${earned}G) | 最爽/最想吐槽的地方：`;
}
