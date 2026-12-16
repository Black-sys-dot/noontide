import * as THREE from 'three';
import { TIME } from './config.js';
/** Authoritative sun maths. Shared by sky, lighting, Sunweight, sundial puzzles. Hours are 0..24 floats. */
const D2R = Math.PI / 180;
export function sunElevation(hour) { // radians, <=0 at night
  const s = Math.sin(Math.PI * (hour - 6) / 12);
  return s > 0 ? TIME.maxSunElevDeg * D2R * s : s * 40 * D2R;
}
export function sunAzimuthDeg(hour) { return (90 + 15 * (hour - 6) + 360) % 360; } // compass: 0=N,90=E,180=S
export function shadowBearingDeg(hour) { return (sunAzimuthDeg(hour) + 180) % 360; }
/** Unit vector pointing FROM the world TOWARD the sun. north=-Z, east=+X. */
export function sunDirection(hour, out = new THREE.Vector3()) {
  const el = sunElevation(hour), az = sunAzimuthDeg(hour) * D2R, c = Math.cos(el);
  return out.set(Math.sin(az) * c, Math.sin(el), -Math.cos(az) * c).normalize();
}
/** Global Sunweight 0..1 from sun height only (no shade). Bands: <.25 calm, <.6 tense, <.9 dread, >=.9 zenith. */
export function sunweight(hour) {
  const h = Math.max(0, Math.sin(sunElevation(hour)) / Math.sin(TIME.maxSunElevDeg * D2R));
  const t = Math.min(1, Math.max(0, (h - 0.15) / 0.85));
  return Math.pow(t * t * (3 - 2 * t), 1.6);
}
export function sunBand(w) { return w < 0.25 ? 'calm' : w < 0.6 ? 'tense' : w < 0.9 ? 'dread' : 'zenith'; }
