import './style.css';
import { GameApp } from './app/GameApp';
import type { ScenarioName } from './app/scenarios';
import type { CameraView } from './game/cameraMath';

declare global {
  interface Window {
    __PAW_DEBUG__: {
      getState(): ReturnType<GameApp['getState']>;
      getFunnelSummary(): ReturnType<GameApp['getFunnelSummary']>;
      stageScenario(name: ScenarioName): void;
      stepFrame(dtSec: number): void;
      setCameraView(mode: CameraView, yaw?: number, pitch?: number): void;
      getCameraState(): ReturnType<GameApp['getCameraState']>;
    };
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('#harbor')!;
const hud = document.querySelector<HTMLElement>('#ui')!;
const app = new GameApp(canvas, hud);

window.__PAW_DEBUG__ = {
  getState: () => app.getState(),
  getFunnelSummary: () => app.getFunnelSummary(),
  stageScenario: (name) => app.stageScenario(name),
  stepFrame: (dtSec) => app.stepFrame(dtSec),
  setCameraView: (mode, yaw, pitch) => app.setCameraView(mode, yaw, pitch),
  getCameraState: () => app.getCameraState(),
};
