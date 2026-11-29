/**
 * 《第404号档案馆》主展厅空间音频引擎（基于共享 ArchiveSFX 扩展）
 * - 冷白展厅：极微弱规律心电监护仪滴声 + 纯白美术馆空气底噪 + 靠近未修复画作时的 CRT 雪花静电沙沙声
 * - 尾声暖木：心电声平滑淡出，渐入舒缓治愈的立式钢琴旋律
 * - 全套交互拟音：脚步声、准星聚焦、贴掌入画、噪点化开修复、戈尔康达八音盒圆舞曲、展台升起、三件专属信物落槽、三光汇聚、尾声断联
 */
import { ArchiveSFX } from '../vendor/vr-kit/sfx.js';

const PIANO_SEQUENCE = [
  [174.61, 261.63, 329.63, 440.0],
  [196.0, 293.66, 392.0, 493.88],
  [164.81, 246.94, 329.63, 392.0],
  [220.0, 261.63, 329.63, 493.88],
  [146.83, 220.0, 329.63, 349.23],
  [196.0, 246.94, 329.63, 392.0],
  [130.81, 196.0, 246.94, 329.63],
  [130.81, 246.94, 293.66, 392.0]
];

export class GalleryAudio extends ArchiveSFX {
  constructor() {
    super('gallery');
    this.ecgGain = null;
    this.pianoGain = null;
    this.airGain = null;
    this.staticGain = null;
    this.started = false;
    this.warmRatio = 0;
    this.restoredCount = 0;
    this.ecgTimer = 0;
    this.pianoTimer = 0;
    this.pianoBar = 0;
    this.pianoStep = 0;
  }

  unlock() {
    const ctx = super.unlock();
    if (!ctx) return null;

    if (!this.started) {
      this.ecgGain = ctx.createGain();
      this.ecgGain.gain.value = Math.max(0, 1 - this.warmRatio);
      this.ecgGain.connect(this.master);
      this.ecgGain.connect(this.reverbIn);

      this.pianoGain = ctx.createGain();
      this.pianoGain.gain.value = this.warmRatio;
      this.pianoGain.connect(this.master);
      this.pianoGain.connect(this.reverbIn);

      this._startGalleryAir();
      this._startPaintingStatic();
      this.started = true;
    }
    return ctx;
  }

  _startGalleryAir() {
    const len = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2) * 0.14;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 260;
    filter.Q.value = 0.7;

    this.airGain = this.ctx.createGain();
    this.airGain.gain.value = 0.048;

    src.connect(filter);
    filter.connect(this.airGain);
    this.airGain.connect(this.master);
    src.start();
  }

  _startPaintingStatic() {
    // 靠近未修复画作时的细微 CRT 雪花静电沙沙声（动态调节音量）
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 3400;
    hp.Q.value = 1.1;

    this.staticGain = this.ctx.createGain();
    this.staticGain.gain.value = 0.0001;

    src.connect(hp);
    hp.connect(this.staticGain);
    this.staticGain.connect(this.master);
    src.start();
  }

  setStaticProximity(intensity = 0) {
    if (!this.ctx || !this.staticGain) return;
    const level = Math.max(0.0001, Math.min(1, intensity) * 0.026);
    this.staticGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.12);
  }

  setProgress(restoredCount, warmRatio) {
    this.restoredCount = restoredCount;
    this.warmRatio = Math.max(0, Math.min(1, warmRatio));
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.ecgGain) {
      const ecgLevel = Math.max(0, 1 - this.warmRatio * 1.4);
      this.ecgGain.gain.setTargetAtTime(ecgLevel, now, 0.35);
    }
    if (this.pianoGain) {
      const pianoLevel = Math.max(0, (this.warmRatio - 0.12) / 0.88);
      this.pianoGain.gain.setTargetAtTime(pianoLevel, now, 0.45);
    }
  }

  update(dt) {
    if (!this.started || !this.ctx || this.ctx.state !== 'running') return;

    if (this.warmRatio < 0.75) {
      const interval = 1.12 + this.restoredCount * 0.08;
      this.ecgTimer -= dt;
      if (this.ecgTimer <= 0) {
        this.ecgTimer = interval;
        this._playEcgBeep();
      }
    }

    if (this.warmRatio > 0.18) {
      this.pianoTimer -= dt;
      if (this.pianoTimer <= 0) {
        const chord = PIANO_SEQUENCE[this.pianoBar % PIANO_SEQUENCE.length];
        const freq = chord[this.pianoStep % chord.length];
        if (this.pianoStep === 0) {
          this._playPianoNote(chord[0] * 0.5, 0.095, 2.8);
        }
        this._playPianoNote(freq, 0.075, 2.1);
        if (this.pianoStep === 3) {
          this._playPianoNote(chord[2] * 2.0, 0.045, 2.2);
        }
        this.pianoStep++;
        if (this.pianoStep >= 4) {
          this.pianoStep = 0;
          this.pianoBar++;
        }
        this.pianoTimer = 0.78;
      }
    }
  }

  _playEcgBeep() {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.034, now + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);

    osc.connect(gain);
    gain.connect(this.ecgGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  _playPianoNote(freq, peak = 0.08, duration = 2.2) {
    const now = this.ctx.currentTime;
    const out = this.ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(peak, now + 0.022);
    out.gain.exponentialRampToValueAtTime(peak * 0.35, now + 0.45);
    out.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(620, now + duration);

    const osc1 = this.ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.value = 0.22;

    osc1.connect(filter);
    osc2.connect(overtoneGain);
    overtoneGain.connect(filter);
    filter.connect(out);
    out.connect(this.pianoGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + duration + 0.05);
    osc2.stop(now + duration + 0.05);
  }

  playPortalTransition() {
    this.unlock();
    if (!this.ctx) return;

    // 1. 掌心触碰噪点瞬间：静电消散滤波扫频 + 掌心低频脉动
    this._noiseBurst({
      start: 0,
      duration: 1.15,
      attack: 0.06,
      peak: 0.055,
      filterType: 'bandpass',
      freq: 3600,
      endFreq: 240,
      q: 1.5,
      reverb: true
    });
    this._tone(110, { type: 'sine', start: 0, duration: 0.55, peak: 0.085, endFreq: 68 });

    // 2. 油画色彩涌向视野的温暖弦乐泛音
    const freqs = [196.0, 293.66, 392.0, 587.33];
    freqs.forEach((f, idx) => {
      this._tone(f * 0.94, {
        type: idx % 2 === 0 ? 'sine' : 'triangle',
        start: 0.1 + idx * 0.07,
        attack: 0.35,
        duration: 1.75,
        peak: 0.065 / (idx * 0.42 + 1),
        endFreq: f * 1.04
      });
    });
  }

  playMusicBoxWaltz() {
    this.unlock();
    if (!this.ctx) return;
    const notes = [
      [587.33, 0.0, 6],
      [739.99, 0.34, -8],
      [880.0, 0.68, 4],
      [783.99, 1.02, -11],
      [659.25, 1.36, 7],
      [587.33, 1.72, -5]
    ];
    for (const [freq, offset, detuneCents] of notes) {
      this._tone(freq, {
        type: 'sine',
        start: offset,
        attack: 0.007,
        duration: 0.95,
        peak: 0.085,
        detune: detuneCents
      });
    }
  }

  playRelicChime(slotIndex = 0, relicId = 'key') {
    this.unlock();
    this.playRelicSlotMaterial(relicId);
    const chords = [
      [261.63, 392.0, 523.25],
      [329.63, 493.88, 659.25],
      [392.0, 587.33, 783.99, 1046.5]
    ];
    const chord = chords[slotIndex % chords.length];
    chord.forEach((freq, idx) => {
      this._tone(freq, {
        type: 'triangle',
        start: 0.08 + idx * 0.09,
        attack: 0.02,
        duration: 1.9,
        peak: 0.08
      });
    });
  }

  playRevealFlourish() {
    this.unlock();
    if (!this.ctx) return;
    // 暖光光束汇聚空气共鸣
    this._noiseBurst({ start: 0.0, duration: 2.8, attack: 0.6, peak: 0.032, filterType: 'bandpass', freq: 380, endFreq: 1100, q: 1.6, reverb: true });
    const notes = [261.63, 329.63, 392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, i) => {
      setTimeout(() => {
        if (this.ctx && this.ctx.state === 'running') {
          this._playPianoNote(freq, 0.085, 3.6);
        }
      }, i * 160);
      this._tone(freq * 0.5, {
        type: 'sine',
        start: i * 0.16,
        attack: 0.3,
        duration: 3.4,
        peak: 0.048
      });
    });
  }
}
