// Procedural Web Audio API synthesizer for Among Us sound effects (zero external assets required)
class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this._ensure();
  }

  _tone(freq, dur, type = 'sine', vol = 0.14, delay = 0, endFreq = null) {
    const ctx = this._ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    }
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  play(name) {
    switch (name) {
      case 'step':
        this._tone(110 + Math.random() * 25, 0.05, 'triangle', 0.04, 0, 65);
        break;
      case 'kill':
        this._tone(180, 0.18, 'sawtooth', 0.25, 0, 45);
        this._tone(95, 0.28, 'square', 0.2, 0.06, 35);
        break;
      case 'report':
        this._tone(520, 0.14, 'sawtooth', 0.22, 0, 680);
        this._tone(780, 0.35, 'sawtooth', 0.24, 0.13, 620);
        break;
      case 'emergency':
        for (let i = 0; i < 3; i++) {
          this._tone(660, 0.14, 'square', 0.18, i * 0.18, 440);
        }
        break;
      case 'task_done':
        this._tone(523.25, 0.12, 'sine', 0.16, 0);
        this._tone(659.25, 0.12, 'sine', 0.16, 0.09);
        this._tone(783.99, 0.22, 'sine', 0.18, 0.18);
        break;
      case 'vent':
        this._tone(240, 0.14, 'triangle', 0.15, 0, 90);
        this._tone(140, 0.16, 'sine', 0.12, 0.08, 320);
        break;
      case 'door':
        this._tone(150, 0.16, 'sawtooth', 0.14, 0, 60);
        break;
      case 'sabotage':
      case 'alarm':
        this._tone(420, 0.22, 'sawtooth', 0.18, 0, 290);
        this._tone(420, 0.22, 'sawtooth', 0.18, 0.28, 290);
        break;
      case 'vote':
        this._tone(600, 0.08, 'sine', 0.14, 0, 820);
        break;
      case 'eject':
        this._tone(340, 0.9, 'sine', 0.16, 0, 90);
        break;
      case 'win':
        this._tone(440, 0.16, 'triangle', 0.18, 0);
        this._tone(554.37, 0.16, 'triangle', 0.18, 0.14);
        this._tone(659.25, 0.35, 'triangle', 0.2, 0.28);
        break;
      case 'lose':
        this._tone(300, 0.24, 'sawtooth', 0.16, 0, 220);
        this._tone(210, 0.42, 'sawtooth', 0.18, 0.22, 110);
        break;
      case 'click':
        this._tone(480, 0.04, 'sine', 0.08, 0, 560);
        break;
    }
  }
}

export const soundFX = new SoundFX();
