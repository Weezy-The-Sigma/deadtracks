// ============================================================
// Dead Tracks — tiny synthesized sound effects (Web Audio, no files)
// ============================================================
export class AudioFX {
  constructor() {
    this.ctx = null;
    this.volume = 0.5;
    try { const v = parseFloat(localStorage.getItem('deadtracks_volume')); if (!isNaN(v)) this.volume = v; } catch (e) { /* ignore */ }
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
    try { localStorage.setItem('deadtracks_volume', String(v)); } catch (e) { /* ignore */ }
  }

  noise(dur, freq, gain, type = 'lowpass', q = 0.8, delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  tone(freq, dur, type, gain, slideTo, delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  shot(id) {
    if (id === 'shotgun') { this.noise(0.45, 900, 1.0); this.tone(90, 0.25, 'square', 0.25, 35); }
    else if (id === 'rifle') { this.noise(0.4, 1400, 0.9); this.tone(140, 0.2, 'square', 0.22, 40); }
    else if (id === 'repeater') { this.noise(0.25, 1600, 0.7); this.tone(160, 0.12, 'square', 0.18, 50); this.noise(0.05, 3000, 0.15, 'bandpass', 2, 0.12); }
    else { this.noise(0.2, 2000, 0.7); this.tone(180, 0.1, 'square', 0.15, 60); }
  }
  swing() { this.noise(0.16, 1800, 0.35, 'bandpass', 1.5); }
  hit() { this.tone(160, 0.1, 'square', 0.18, 70); this.noise(0.08, 600, 0.3); }
  click() { this.tone(1100, 0.03, 'square', 0.06); }
  reload() { this.noise(0.05, 3000, 0.2, 'bandpass', 3); this.noise(0.05, 2500, 0.2, 'bandpass', 3, 0.25); }
  pickup() { this.tone(660, 0.08, 'sine', 0.15, 990); }
  cash() { this.tone(1320, 0.07, 'triangle', 0.15); this.tone(1760, 0.12, 'triangle', 0.15, null, 0.07); }
  hurt() { this.tone(240, 0.18, 'sawtooth', 0.18, 110); }
  boom() { this.noise(1.1, 350, 1.2); this.tone(70, 0.6, 'sine', 0.5, 30); }
  furnace() { this.noise(0.7, 500, 0.5); }
  chug(k) { this.noise(0.14, 500 + k * 300, 0.18 + k * 0.12); }
  groan() {
    const f = 70 + Math.random() * 50;
    this.tone(f, 0.9, 'sawtooth', 0.045, f * 0.7);
    this.tone(f * 1.5, 0.8, 'triangle', 0.03, f);
  }
  whistle() {
    this.tone(587, 0.9, 'sine', 0.12); this.tone(740, 0.9, 'sine', 0.1); this.tone(880, 0.9, 'sine', 0.06);
    this.noise(0.9, 2500, 0.08, 'bandpass', 4);
  }
}
