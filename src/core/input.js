/** Action-based input. Modules query actions, never raw keys. See TECH.md section 7. */
export const BINDINGS = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft'], crouch: ['ControlLeft', 'KeyC'], jump: ['Space'], interact: ['KeyE'],
  toggleView: ['KeyV'], reload: ['KeyR'], goggles: ['KeyG'], compass: ['KeyQ'], camera: ['KeyF'], lantern: ['KeyL'],
  grenade: ['KeyX'], journal: ['Tab'], map: ['KeyM'], weapon1: ['Digit1'], weapon2: ['Digit2'], weapon3: ['Digit3'], weapon4: ['Digit4'],
  pause: ['Escape'], debug: ['Backquote'],
  shoulder: ['KeyT'], ammoType: ['KeyB'], holster: ['KeyH'], // added by player/combat
};
export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.down = new Set(); this.pressed = new Set(); this.mouse = { dx: 0, dy: 0, left: false, right: false, wheel: 0 };
    this.locked = false; this._rev = {};
    for (const [a, ks] of Object.entries(BINDINGS)) for (const k of ks) (this._rev[k] ||= []).push(a);
    addEventListener('keydown', (e) => { if (e.repeat) return; for (const a of this._rev[e.code] || []) { this.down.add(a); this.pressed.add(a); } if (this.locked && e.code === 'Tab') e.preventDefault(); });
    addEventListener('keyup', (e) => { for (const a of this._rev[e.code] || []) this.down.delete(a); });
    addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('click', () => { if (!this.locked) canvas.requestPointerLock?.(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
    addEventListener('mousemove', (e) => { if (this.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } });
    addEventListener('mousedown', (e) => { if (e.button === 0) this.mouse.left = true; if (e.button === 2) this.mouse.right = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.left = false; if (e.button === 2) this.mouse.right = false; });
    addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }
  isDown(a) { return this.down.has(a); }
  wasPressed(a) { return this.pressed.has(a); }
  /** Call once at the END of each frame. */
  endFrame() { this.pressed.clear(); this.mouse.dx = this.mouse.dy = this.mouse.wheel = 0; }
}
