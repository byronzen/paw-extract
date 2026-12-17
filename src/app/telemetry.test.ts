import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatFeedbackReport, Telemetry } from './telemetry';

const key = 'paw-extract-telemetry-v1';

function stubBrowser() {
  const values = new Map<string, string>();
  const sendBeacon = vi.fn(() => true);
  const localStorage = {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: vi.fn((name: string, value: string) => { values.set(name, value); }),
  };
  const browser = {
    localStorage, navigator: { sendBeacon },
    location: { search: '' },
    __PAW_TELEMETRY_URL__: '',
  };
  vi.stubGlobal('window', browser);
  return { browser, values, sendBeacon };
}

afterEach(() => vi.unstubAllGlobals());

describe('anonymous raid telemetry', () => {
  it('persists aggregate outcomes across instances and sends zero default beacons', () => {
    const { values, sendBeacon } = stubBrowser();
    const first = new Telemetry();
    first.record({ type: 'session_start' });
    first.record({ type: 'raid_start', mobile: false });
    first.record({ type: 'weapon_pickup' });
    first.record({ type: 'raid_victory', durationSec: 61.5, earnedGold: 450, zone: 'extract_east' });

    const next = new Telemetry();
    next.record({ type: 'session_start' });
    next.record({ type: 'replay_click' });
    next.record({ type: 'raid_start', mobile: true });
    next.record({ type: 'raid_defeat', durationSec: 35.5, earnedGold: 80, zone: 'central_vault' });
    next.record({ type: 'raid_start', mobile: true }); // An unfinished run is excluded from the average.

    const summary = next.getFunnelSummary();
    expect(summary).toEqual({
      sessions: 2, raidsStarted: 3, victories: 1, defeats: 1, replays: 1,
      totalRaidSec: 97, avgRaidSec: 48.5, mobileRuns: 2, desktopRuns: 1, weaponPickups: 1,
    });
    expect(JSON.parse(values.get(key)!)).toEqual(summary);
    expect(first.getFunnelSummary()).toEqual(summary);
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it.each(['http://reports.example/collect', '//reports.example/collect', 'https://', 'https://name@reports.example/'])(
    'rejects a beacon endpoint of %s',
    endpoint => {
      const { browser, sendBeacon } = stubBrowser();
      browser.__PAW_TELEMETRY_URL__ = endpoint;
      browser.location.search = '?' + new URLSearchParams({ telemetry: endpoint });
      new Telemetry().record({ type: 'session_start' });
      expect(sendBeacon).not.toHaveBeenCalled();
    },
  );

  it('uses HTTPS configuration precedence and sends only the expected fields', () => {
    const { browser, sendBeacon } = stubBrowser();
    browser.__PAW_TELEMETRY_URL__ = 'https://reports.example/direct';
    browser.location.search = '?telemetry=https%3A%2F%2Freports.example%2Fquery';
    const telemetry = new Telemetry();
    const event = {
      type: 'raid_defeat', durationSec: 45, earnedGold: 12, zone: 'boss_pad', ignored: 'extra',
    } as const;
    telemetry.record(event);
    expect(sendBeacon).toHaveBeenLastCalledWith('https://reports.example/direct',
      JSON.stringify({ type: 'raid_defeat', durationSec: 45, earnedGold: 12, zone: 'boss_pad' }));

    browser.__PAW_TELEMETRY_URL__ = '';
    telemetry.record({ type: 'raid_start', mobile: true });
    expect(sendBeacon).toHaveBeenLastCalledWith('https://reports.example/query',
      JSON.stringify({ type: 'raid_start', mobile: true }));
  });

  it('keeps counting when storage and the opt-in beacon throw', () => {
    const { browser, values, sendBeacon } = stubBrowser();
    browser.localStorage.setItem.mockImplementation(() => { throw new Error('storage blocked'); });
    sendBeacon.mockImplementation(() => { throw new Error('beacon blocked'); });
    browser.__PAW_TELEMETRY_URL__ = 'https://reports.example/collect';
    values.set(key, '{truncated');
    const telemetry = new Telemetry();
    telemetry.record({ type: 'session_start' });
    telemetry.record({ type: 'raid_start', mobile: false });
    expect(telemetry.getFunnelSummary()).toMatchObject({ sessions: 1, raidsStarted: 1, desktopRuns: 1 });
    expect(sendBeacon).toHaveBeenCalledTimes(2);
  });
});

it('formats the one-line settlement report for both devices and outcomes', () => {
  const result = { earned: 75, multiplier: 1.5, baseValue: 50, unlocked: [], items: [] };
  expect(formatFeedbackReport({ tick: 4157, phase: 'victory', result }, true)).toBe(
    '【金港柴兵试玩反馈】手机端 | 耗时 1分09秒 | 撤离成功(+75G) | 最爽/最想吐槽的地方：',
  );
  expect(formatFeedbackReport({ tick: 540, phase: 'defeat', result: { ...result, earned: 0 } }, false)).toBe(
    '【金港柴兵试玩反馈】桌面端 | 耗时 0分09秒 | 行动失利(+0G) | 最爽/最想吐槽的地方：',
  );
});
