/** Global constants. 1 unit = 1 metre, +Y up, north = -Z, east = +X. */
export const WORLD = { size: 2000, half: 1000, chunk: 100, seaLevel: 0 };
export const TIME = { dayLengthSec: 1440, startHour: 8.0, maxSunElevDeg: 70 }; // 24 real min = 24 h
export const PLAYER = { height: 1.75, eye: 1.62, walk: 3.2, run: 6.0, crouch: 1.6, hp: 100 };

/** Quality presets. See docs/TECH.md section 9 for budgets. */
export const QUALITY = {
  low:    { scale: 0.67, shadowMap: 1024, cascades: 1, viewDist: 300,  cloudRes: 0.25, cloudSteps: 24, grass: 0.25, post: false, godrays: false, maxDpr: 1 },
  medium: { scale: 0.85, shadowMap: 2048, cascades: 2, viewDist: 600,  cloudRes: 0.25, cloudSteps: 32, grass: 0.5,  post: true,  godrays: false, maxDpr: 1.25 },
  high:   { scale: 1.0,  shadowMap: 2048, cascades: 3, viewDist: 1000, cloudRes: 0.5,  cloudSteps: 48, grass: 1.0,  post: true,  godrays: true,  maxDpr: 1.5 },
  balanced: { scale: 0.85, shadowMap: 2048, cascades: 3, viewDist: 1000, cloudRes: 0.5, cloudSteps: 48, grass: 1.0, post: true, godrays: true, maxDpr: 1.5 },   // High at 85% render resolution
  ultra:  { scale: 1.0,  shadowMap: 4096, cascades: 4, viewDist: 1500, cloudRes: 0.5,  cloudSteps: 64, grass: 1.5,  post: true,  godrays: true,  maxDpr: 2 },
};
export const SAVE_KEYS = { main: 'noontide.save.v1', yellow: 'noontide.yellow', settings: 'noontide.settings.v1' };
export const ASSET_BASE = 'assets/';
