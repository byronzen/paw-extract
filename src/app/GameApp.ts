import { AudioManager } from '../audio/AudioManager';
import { cameraRelativeMove, DEFAULT_CAMERA_YAW, DEFAULT_TPS_PITCH } from '../game/cameraMath';
import type { CameraView } from '../game/cameraMath';
import { DT } from '../game/combat';
import { getZone } from '../game/map';
import { Simulation } from '../game/simulation';
import type { RunState, SimEvent, SimInput, TacticalChipId, UpgradeTrackId, Vec2 } from '../game/types';
import { WEAPON_IDS } from '../game/weapons';
import type { WeaponId } from '../game/weapons';
import { GameRenderer } from '../render/GameRenderer';
import type { ActorPose, ActorSnapshot } from '../render/RaidActors';
import { Hud } from '../ui/Hud';
import { arrangeScenario, SCENARIOS, TPS_STAGE_CAMERA } from './scenarios';
import type { InputSource, ScenarioName } from './scenarios';
import { loadProfile, saveProfile } from './storage';
import { formatFeedbackReport, Telemetry } from './telemetry';

const RAID_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space', 'KeyE', 'KeyQ', 'KeyR', 'KeyV']);
const KEY_LOOK_SPEED = 1.9;
const MOUSE_LOOK_SPEED = 0.0038;
const TOUCH_LOOK_SPEED = 0.007;
const WEAPON_KEYS = new Map(WEAPON_IDS.map((weapon, index) => [`Digit${index + 1}`, weapon]));
const WEAPON_WHEEL_INTERVAL = 120;

function snapshotActors(state: RunState): ActorSnapshot {
  const pose = ({ x, z, facing }: ActorPose): ActorPose => ({ x, z, facing });
  return { player: pose(state.player), enemies: new Map(state.enemies.map((enemy) => [enemy.id, pose(enemy)])) };
}

export class GameApp {
  private readonly audio = new AudioManager();
  private readonly telemetry = new Telemetry();
  private readonly hud: Hud;
  private readonly coarsePointer = matchMedia('(pointer: coarse)');
  private readonly keys = new Set<string>();
  private readonly contact: Vec2 = { x: 0, z: 0 };
  private readonly liveProfile = loadProfile();
  private sim = new Simulation(this.liveProfile);
  private previous = snapshotActors(this.sim.state);
  private snapActors = true;
  private renderer: GameRenderer | undefined;

  private ready = false;
  private failed = false;
  private scenario: ScenarioName | undefined;
  private scenarioInput: (() => SimInput) | undefined;
  private aimPointer: { x: number; y: number } | undefined;
  private mousePointer: number | undefined;
  private mouseFire = false;
  private pointerLockPending = false;
  private touchFire = false;
  private firePulse = false;
  private rollPulse = false;
  private interactPulse = false;
  private weaponPulse: SimInput['switchWeapon'];
  private lastWeaponWheel = -Infinity;
  private touchCrate: string | undefined;
  private touchInteraction = false;
  private time = 0;
  private accumulator = 0;
  private hitstop = 0;
  private lastFrame = 0;
  private shotsFired = 0;
  private enemyHits = 0;

  constructor(private readonly canvas: HTMLCanvasElement, root: HTMLElement) {
    this.hud = new Hud(root, {
      start: () => this.start(),
      retry: () => this.start(true),
      feedback: () => formatFeedbackReport(this.sim.state, this.mobile),
      dock: () => this.openDock(),
      closeDock: () => this.closeDock(),
      upgrade: (id) => this.upgrade(id),
      previewWeapon: (id) => this.previewWeapon(id),
      switchWeapon: (id) => this.queueWeaponSwitch(id),
      chooseChip: (id) => this.chooseChip(id),
      toggleMute: () => { this.audio.toggleMute(); this.updateHud(); },
      toggleCamera: () => this.toggleCamera(),
      touchMove: (x, z) => { this.contact.x = x; this.contact.z = z; },
      touchFire: (active) => { this.touchFire = active; this.firePulse ||= active; },
      touchRoll: () => { this.rollPulse = true; },
      touchInteract: () => { this.touchInteraction = true; },
      touchLook: (x, y) => this.look(x, y, TOUCH_LOOK_SPEED),
    });
    this.telemetry.record({ type: 'session_start' });
    this.connectControls();
    this.updateHud();
    void this.load();
    requestAnimationFrame(this.onFrame);
  }

  private get mobile(): boolean {
    return this.scenario === 'mobile_combat' || this.coarsePointer.matches
      || (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024);
  }

  private async load(): Promise<void> {
    try {
      this.renderer = new GameRenderer(this.canvas);
      await Promise.all([this.renderer.load(), this.audio.preload()]);
      this.render(0);
      this.ready = true;
    } catch (error) {
      this.failed = true;
      console.error('港口载入失败', error);
    }
    this.updateHud();
  }

  private connectControls(): void {
    window.addEventListener('pointerdown', () => this.audio.unlock(), { capture: true, passive: true });
    window.addEventListener('keydown', (event) => {
      this.audio.unlock();
      if (event.code === 'Escape' && this.sim.state.phase === 'workshop') this.closeDock();
      if (event.code === 'Escape') this.releaseLookLock();
      if (this.sim.state.phase !== 'raid') return;
      const weapon = WEAPON_KEYS.get(event.code);
      if (weapon || event.code === 'KeyF' || event.code === 'Tab') {
        event.preventDefault();
        if (!event.repeat) this.queueWeaponSwitch(weapon ?? 'next');
        return;
      }
      if (!RAID_KEYS.has(event.code)) return;
      if (event.code === 'Space' && event.target instanceof HTMLButtonElement && event.target.matches(':focus-visible')) return;
      event.preventDefault();
      if (event.code === 'KeyV') {
        if (!event.repeat) this.toggleCamera();
        return;
      }
      if (!this.keys.has(event.code)) {
        this.rollPulse ||= event.code === 'Space';
        this.interactPulse ||= event.code === 'KeyE';
      }
      this.keys.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('wheel', (event) => {
      if (this.sim.state.phase !== 'raid' || event.deltaY === 0) return;
      event.preventDefault();
      if (event.timeStamp - this.lastWeaponWheel < WEAPON_WHEEL_INTERVAL) return;
      this.lastWeaponWheel = event.timeStamp;
      this.queueWeaponSwitch('next');
    }, { passive: false });
    window.addEventListener('blur', () => this.clearControls());
    document.addEventListener('visibilitychange', () => {
      this.lastFrame = 0;
      if (document.hidden) this.clearControls();
    });
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch' || document.pointerLockElement === this.canvas) return;
      this.aimPointer = { x: event.clientX, y: event.clientY };
      if (event.pointerId !== this.mousePointer) return;
      this.updateMouseFire(event.buttons);
      if ((event.buttons & 2) !== 0) this.look(event.movementX, event.movementY, MOUSE_LOOK_SPEED);
    });
    document.addEventListener('mousemove', (event) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.updateMouseFire(event.buttons);
      this.look(event.movementX, event.movementY, MOUSE_LOOK_SPEED);
    });
    document.addEventListener('pointerlockerror', () => { this.pointerLockPending = false; });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLockPending = false;
      if (document.pointerLockElement !== this.canvas) {
        this.mousePointer = undefined;
        this.mouseFire = false;
      } else if (this.sim.state.phase !== 'raid' || this.renderer?.cameraView !== 'tps') this.releaseLookLock();
    });
    this.canvas.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch' || this.sim.state.phase !== 'raid') return;
      if (event.button !== 0 && event.button !== 2) return;
      this.aimPointer = { x: event.clientX, y: event.clientY };
      this.mousePointer = event.pointerId;
      this.updateMouseFire(event.buttons);
      if (document.pointerLockElement === this.canvas) return;
      if (event.button === 0 && this.renderer?.cameraView === 'tps') this.requestLookLock();
      else this.canvas.setPointerCapture(event.pointerId);
    });
    // Additional mouse buttons use mousedown while the first pointer is still active.
    this.canvas.addEventListener('mousedown', (event) => {
      if (this.mousePointer !== undefined || document.pointerLockElement === this.canvas) this.updateMouseFire(event.buttons);
    });
    const release = (event: PointerEvent) => {
      if (this.mousePointer !== event.pointerId) return;
      this.mousePointer = undefined;
      this.mouseFire = false;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('mouseup', (event) => {
      if (this.mousePointer !== undefined || document.pointerLockElement === this.canvas) this.updateMouseFire(event.buttons);
    });
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.addEventListener('lostpointercapture', (event) => {
      if (document.pointerLockElement !== this.canvas) release(event);
    });
    this.canvas.addEventListener('contextmenu', (event) => {
      if (this.sim.state.phase === 'raid') event.preventDefault();
    });
    this.canvas.addEventListener('click', (event) => {
      if (this.renderer?.hitsWorkbench(event.clientX, event.clientY)) this.openDock();
    });
  }

  private updateMouseFire(buttons: number): void {
    if (this.sim.state.phase !== 'raid') return;
    const active = (buttons & 1) !== 0;
    this.firePulse ||= active && !this.mouseFire;
    this.mouseFire = active;
  }

  private look(dx: number, dy: number, sensitivity: number): void {
    if (this.sim.state.phase === 'raid') this.renderer?.rotateCamera(dx * sensitivity, dy * sensitivity);
  }

  private requestLookLock(): void {
    if (!this.canvas.requestPointerLock || this.pointerLockPending) return;
    this.pointerLockPending = true;
    try {
      const request = this.canvas.requestPointerLock();
      if (request) void request.catch(() => { this.pointerLockPending = false; });
    } catch {
      // Right drag and the keyboard still provide the same look controls.
      this.pointerLockPending = false;
    }
  }

  private releaseLookLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  private toggleCamera(): void {
    if (this.sim.state.phase !== 'raid') return;
    this.setCameraView(this.renderer?.cameraView === 'tps' ? 'topdown' : 'tps');
  }

  private queueWeaponSwitch(weapon: WeaponId | 'next'): void {
    if (this.sim.state.phase === 'raid') this.weaponPulse = weapon;
  }

  setCameraView(view: CameraView, yaw?: number, pitch?: number): void {
    if (view !== 'topdown' && view !== 'tps') throw new RangeError('Unknown camera view');
    if ((yaw !== undefined && !Number.isFinite(yaw)) || (pitch !== undefined && !Number.isFinite(pitch))) {
      throw new RangeError('Camera angles must be finite');
    }
    if (view === 'topdown') this.releaseLookLock();
    this.renderer?.setCameraView(view, yaw, pitch);
    if (this.ready) this.render(0);
  }

  private clearControls(): void {
    this.keys.clear();
    const pointer = this.mousePointer;
    this.aimPointer = this.mousePointer = this.touchCrate = undefined;
    if (pointer !== undefined && this.canvas.hasPointerCapture(pointer)) this.canvas.releasePointerCapture(pointer);
    this.releaseLookLock();
    this.contact.x = this.contact.z = 0;
    this.mouseFire = this.touchFire = this.touchInteraction = this.firePulse = this.rollPulse = this.interactPulse = false;
    this.weaponPulse = undefined;
    this.lastWeaponWheel = -Infinity;
  }

  private takeInput(): SimInput {
    const key = (a: string, b: string) => Number(this.keys.has(a) || this.keys.has(b));
    const x = this.contact.x + key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft');
    const z = this.contact.z + key('KeyS', 'ArrowDown') - key('KeyW', 'ArrowUp');
    const staged = this.scenarioInput?.() ?? {};
    const fireActive = this.mouseFire || this.touchFire || this.firePulse || Boolean(staged.fire);
    const forwardHeld = Boolean(key('KeyW', 'ArrowUp') || this.contact.z < -0.55 || staged.forwardHeld);
    const tps = this.renderer?.cameraView === 'tps';
    const combatAim = fireActive || this.sim.state.player.combatAimLock > 0;
    const aim = tps
      ? (combatAim ? this.renderer?.aimForward(this.sim.state) : undefined)
      : this.aimPointer && this.renderer?.aimAt(this.aimPointer.x, this.aimPointer.y, this.sim.state);
    const move = cameraRelativeMove(x, z, this.renderer?.cameraYaw ?? DEFAULT_CAMERA_YAW);
    const moving = x !== 0 || z !== 0;
    const interaction = this.sim.getInteraction();
    if (this.touchInteraction && interaction?.type === 'crate' && !interaction.locked) this.touchCrate = interaction.id;
    if (this.touchCrate !== interaction?.id || Math.hypot(x, z) > 0.32 || this.rollPulse) this.touchCrate = undefined;
    const input: SimInput = {
      moveX: moving ? move.x : staged.moveX,
      moveZ: moving ? move.z : staged.moveZ,
      ...(aim ? { aimX: aim.x, aimZ: aim.z } : !tps ? { aimX: staged.aimX, aimZ: staged.aimZ } : {}),
      autoAim: !tps && (this.touchFire || (this.mobile && this.firePulse) || Boolean(staged.autoAim)),
      fire: fireActive,
      forwardHeld,
      switchWeapon: this.weaponPulse ?? staged.switchWeapon,
      roll: this.rollPulse || staged.roll,
      interact: this.touchInteraction || this.interactPulse || this.keys.has('KeyE') || Boolean(this.touchCrate) || staged.interact,
    };
    this.firePulse = this.rollPulse = this.interactPulse = this.touchInteraction = false;
    this.weaponPulse = undefined;
    return input;
  }

  private start(replay = false): void {
    if (!this.ready || this.sim.state.phase === 'raid' || this.sim.state.phase === 'chip_select') return;
    this.audio.click();
    if (this.scenario) this.sim = new Simulation(this.liveProfile);
    this.scenario = this.scenarioInput = undefined;
    this.resetView();
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.sim.startRaid(seed);
    if (replay) this.telemetry.record({ type: 'replay_click' });
    this.telemetry.record({ type: 'raid_start', mobile: this.mobile });
    this.syncActors();
    this.renderer?.advance(this.sim.state, [], 0, this.time, this.mobile);
    this.render(0);
  }

  private openDock(): void {
    if (!this.ready || this.sim.state.phase === 'raid' || this.sim.state.phase === 'chip_select') return;
    this.audio.click();
    this.resetView();
    this.sim.goToDock('workshop');
    this.syncActors();
    this.render(0);
  }

  private closeDock(): void {
    if (this.sim.state.phase !== 'workshop') return;
    this.audio.click();
    this.resetView();
    this.sim.goToDock('title');
    this.syncActors();
    this.render(0);
  }

  private upgrade(id: UpgradeTrackId): void {
    if (!this.sim.purchaseUpgrade(id)) return;
    this.audio.upgrade();
    this.persist();
    this.updateHud();
  }

  private previewWeapon(weapon: WeaponId): void {
    if (this.sim.state.phase !== 'workshop') return;
    this.renderer?.previewWeapon(weapon);
    if (!this.scenario) this.audio.weaponSwitch();
    this.render(0);
  }

  private chooseChip(id: TacticalChipId): void {
    if (!this.sim.chooseChip(id)) return;
    this.accumulator = 0;
    this.clearControls();
    this.syncActors();
    this.consume(this.sim.drainEvents(), 0);
    this.render(0);
  }

  private persist(): void {
    if (!this.scenario && !saveProfile(this.sim.profile)) console.warn('当前浏览器无法保存码头进度');
  }

  private resetView(): void {
    this.clearControls();
    this.hud.reset();
    this.renderer?.resetRaid();
    this.accumulator = this.hitstop = 0;
    this.shotsFired = this.enemyHits = 0;
  }

  private syncActors(): void {
    this.previous = snapshotActors(this.sim.state);
    this.snapActors = true;
  }

  private stepSimulation(input: SimInput): void {
    this.previous = snapshotActors(this.sim.state);
    this.snapActors = false;
    this.sim.step(input);
  }

  private consume(events: SimEvent[], dt: number, staging = false): void {
    this.renderer?.advance(this.sim.state, events, dt, this.time, this.mobile);
    if (events.length === 0) return;
    this.hud.onEvents(events);
    if (!staging) this.audio.react(events);
    for (const event of events) {
      if (event.type === 'shot' && event.owner === 'player') this.shotsFired++;
      if (event.type === 'enemy_hit') this.enemyHits++;
      if (staging) continue;
      if ((event.type === 'enemy_hit' && event.critical) || (event.type === 'enemy_ko' && event.kind !== 'raider')) {
        this.hitstop = 0.045;
      }
      if (this.scenario) continue;
      if (event.type === 'weapon_unlock') this.telemetry.record({ type: 'weapon_pickup' });
      if (event.type === 'victory' || event.type === 'defeat') {
        this.persist();
        this.telemetry.record({
          type: event.type === 'victory' ? 'raid_victory' : 'raid_defeat',
          durationSec: this.sim.state.tick * DT,
          earnedGold: this.sim.state.result?.earned ?? 0,
          zone: getZone(event.x, event.z),
        });
      }
    }
  }

  private readonly onFrame = (now: number): void => {
    const dt = this.lastFrame ? Math.min(0.12, (now - this.lastFrame) / 1000) : 0;
    this.lastFrame = now;
    if (this.ready && !this.scenario && !document.hidden) this.advanceFrame(dt);
    requestAnimationFrame(this.onFrame);
  };

  private advanceFrame(dt: number): void {
    this.time += dt;
    const stopped = Math.min(dt, this.hitstop);
    this.hitstop -= stopped;
    if (this.sim.state.phase === 'raid') {
      const turn = Number(this.keys.has('KeyR')) - Number(this.keys.has('KeyQ'));
      if (turn) this.renderer?.rotateCamera(turn * KEY_LOOK_SPEED * dt);
      this.accumulator += dt - stopped;
      while (this.accumulator + 1e-9 >= DT && this.sim.state.phase === 'raid') {
        this.accumulator = Math.max(0, this.accumulator - DT);
        this.stepSimulation(this.takeInput());
        this.consume(this.sim.drainEvents(), DT);
      }
      if (this.sim.state.phase !== 'raid') {
        this.accumulator = 0;
        this.clearControls();
        this.syncActors();
      }
    } else {
      this.renderer?.advance(this.sim.state, [], dt, this.time, this.mobile);
    }
    this.render(dt);
  }

  private render(dt: number): void {
    const alpha = this.snapActors ? 1 : Math.max(0, Math.min(1, this.accumulator / DT));
    this.renderer?.draw(this.sim.state, this.sim.profile, dt, this.time, this.mobile, this.previous, alpha);
    this.updateHud();
  }

  private updateHud(): void {
    this.hud.update({
      state: this.sim.state, profile: this.sim.profile, interaction: this.sim.getInteraction(),
      time: this.time, mobile: this.mobile, muted: this.audio.muted, ready: this.ready, failed: this.failed,
      cameraView: this.renderer?.cameraView ?? 'topdown',
      previewWeapon: this.renderer?.workshopWeapon,
    });
  }

  stageScenario(name: ScenarioName): void {
    if (!SCENARIOS.includes(name)) throw new RangeError(`Unknown harbor scenario: ${name}`);
    if (!this.ready) throw new Error('Harbor is still loading');
    this.scenario = name;
    this.scenarioInput = undefined;
    this.time = 0.6;
    this.resetView();
    this.sim = new Simulation();
    this.scenarioInput = arrangeScenario(name, this.sim, (ticks, input, animate) => this.stageTicks(ticks, input, animate));
    this.syncActors();
    if (name === 'workshop') this.renderer?.previewWeapon('rail_sniper', 0.33);
    const camera = TPS_STAGE_CAMERA[name];
    if (camera) this.renderer?.setCameraView('tps', camera.yaw, camera.pitch, true);
    this.renderer?.advance(this.sim.state, [], 0, this.time, this.mobile);
    this.render(0);
  }

  private stageTicks(ticks: number, input: InputSource = {}, animate = true): void {
    if (animate) this.renderer?.advance(this.sim.state, [], 0, this.time, this.mobile);
    for (let tick = 0; tick < ticks && this.sim.state.phase === 'raid'; tick++) {
      this.time += DT;
      this.stepSimulation(typeof input === 'function' ? input() : input);
      const events = this.sim.drainEvents();
      if (animate) this.consume(events, DT, true);
      if (!animate && this.sim.state.chipChoices.length > 0) this.sim.chooseChip(this.sim.state.chipChoices[0]);
    }
  }

  stepFrame(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Frame time must be finite and non-negative');
    this.advanceFrame(dt);
  }

  getCameraState(): ReturnType<GameRenderer['getCameraState']> {
    const { x, z } = this.sim.state.player;
    return this.renderer?.getCameraState() ?? {
      view: 'topdown', yaw: DEFAULT_CAMERA_YAW, pitch: DEFAULT_TPS_PITCH, heroRenderPos: { x, y: 0, z },
      position: { x, y: 0, z }, target: { x, y: 0, z }, fov: 40, armClipped: false, armLength: 0, frontFaceCosine: 0,
    };
  }

  getFunnelSummary() {
    return this.telemetry.getFunnelSummary();
  }

  getState() {
    const { renderer, ready } = this;
    const { state, profile } = this.sim;
    const matrix = renderer?.camera.projectionMatrix.elements;
    return {
      ready, failed: this.failed, phase: state.phase, tick: state.tick,
      drawCalls: renderer?.drawCalls ?? 0, peakDrawCalls: renderer?.peakDrawCalls ?? 0, triangles: renderer?.triangles ?? 0,
      loadedModels: [...(renderer?.models.loadedModels ?? [])], audioLoadedCount: this.audio.decodedCache.size,
      projectionRow4: matrix ? [matrix[3], matrix[7], matrix[11], matrix[15]] : [],
      player: { ...state.player }, enemiesCount: state.enemies.length,
      enemies: state.enemies.map(({ id, kind, squadId, role, x, z, hp, maxHp, shield, maxShield, defense, hitFlash, alerted, telegraphLeft }) =>
        ({ id, kind, squadId, role, x, z, hp, maxHp, shield, maxShield, defense, hitFlash, alerted, telegraphLeft })),
      cratesCount: state.crates.filter((crate) => !crate.opened).length, projectilesCount: state.projectiles.length,
      shotsFired: this.shotsFired, enemyHits: this.enemyHits,
      weapons: [...state.weapons], activeWeapon: state.activeWeapon,
      weaponGrip: renderer?.weaponGrip ?? null,
      weaponSwitch: state.weaponSwitch && { ...state.weaponSwitch }, overchargedWeapons: [...state.overchargedWeapons],
      workshopWeapon: renderer?.workshopWeapon, workshopSwitchProgress: renderer?.workshopSwitchProgress ?? 0,
      sprintDustCount: renderer?.sprintDustCount ?? 0,
      extraction: state.extraction && { ...state.extraction }, channel: state.channel && { ...state.channel },
      telegraph: state.telegraph && { ...state.telegraph, points: state.telegraph.points.map((point) => ({ ...point })) },
      gold: profile.gold, upgrades: { ...profile.upgrades }, codex: [...profile.codex], chips: [...state.chips],
      safebox: state.safebox && { ...state.safebox }, backpack: state.backpack.map((item) => ({ ...item })),
      nearMiss: state.nearMiss && { ...state.nearMiss },
      result: state.result && {
        ...state.result, items: state.result.items.map((item) => ({ ...item })), unlocked: [...state.result.unlocked],
      },
    };
  }
}
