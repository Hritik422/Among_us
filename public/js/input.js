export class InputController {
  constructor() {
    this.keys = new Set();
    this.joyVec = { x: 0, y: 0 };
    this.joyActive = false;
    this.joyOrigin = { x: 0, y: 0 };
    this.onActionKey = null;

    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.keys.add(k);
        e.preventDefault();
      }
      if (this.onActionKey && !e.repeat) {
        if (k === 'e' || k === ' ') {
          e.preventDefault();
          this.onActionKey('use');
        } else if (k === 'r') {
          this.onActionKey('report');
        } else if (k === 'q' || k === 'k') {
          this.onActionKey('kill');
        } else if (k === 'v') {
          this.onActionKey('vent');
        } else if (k === 'tab' || k === 'm') {
          e.preventDefault();
          this.onActionKey('map');
        } else if (k === 'escape') {
          this.onActionKey('escape');
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.joyVec = { x: 0, y: 0 };
      this.joyActive = false;
    });

    this._setupTouchJoystick();
  }

  _setupTouchJoystick() {
    const zone = document.getElementById('touch-joystick');
    const knob = document.getElementById('joystick-knob');
    if (!zone || !knob) return;

    let touchId = null;
    const maxR = 42;

    const updateStick = (clientX, clientY) => {
      const dx = clientX - this.joyOrigin.x;
      const dy = clientY - this.joyOrigin.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(maxR, dist);
      const angle = Math.atan2(dy, dx);
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;
      knob.style.transform = `translate(${kx}px, ${ky}px)`;
      this.joyVec = dist > 6 ? { x: kx / maxR, y: ky / maxR } : { x: 0, y: 0 };
    };

    zone.addEventListener('touchstart', (e) => {
      if (touchId !== null) return;
      const t = e.changedTouches[0];
      touchId = t.identifier;
      const rect = zone.getBoundingClientRect();
      this.joyOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      this.joyActive = true;
      updateStick(t.clientX, t.clientY);
      e.preventDefault();
    }, { passive: false });

    zone.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === touchId) {
          updateStick(t.clientX, t.clientY);
          e.preventDefault();
          break;
        }
      }
    }, { passive: false });

    const endTouch = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === touchId) {
          touchId = null;
          this.joyActive = false;
          this.joyVec = { x: 0, y: 0 };
          knob.style.transform = 'translate(0px, 0px)';
          break;
        }
      }
    };
    zone.addEventListener('touchend', endTouch);
    zone.addEventListener('touchcancel', endTouch);
  }

  getMoveVector() {
    let x = 0;
    let y = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;

    if (x === 0 && y === 0 && (this.joyVec.x !== 0 || this.joyVec.y !== 0)) {
      x = this.joyVec.x;
      y = this.joyVec.y;
    }

    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }
}
