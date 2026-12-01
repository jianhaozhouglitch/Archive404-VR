/**
 * 《第404号档案馆》统一 Web Audio API 程序化拟音引擎
 * 零外部音频文件依赖，支持展厅 / 梵高的房间 / 夜游者酒馆全场景物理交互拟音与全局静音同步。
 */
import { loadState, saveState } from './archiveState.js';

export class ArchiveSFX {
  constructor(profile = 'gallery') {
    this.profile = profile; // 'gallery' | 'room' | 'cafe'
    this.ctx = null;
    this.master = null;
    this.reverbIn = null;
    this.noiseBuffer = null;
    this.muted = Boolean(loadState().muted);
    this.stepAccum = 0.48;
    this.nextStepStride = 0.66;
    this.stepParity = 0;
    this.lastMoveAt = 0;
    this.lastStepAt = 0;
    this.lastVariant = { stone: -1, wood: -1, pavement: -1 };
    this.footstepBank = null;
    this.lastFocusAt = 0;
    this.ambientNodes = null;
    this.ambientGain = null;
    this.ambientFilter = null;
    this.mbFilter = null;
    this.mbGain = null;
    this.mbTimer = null;
    this.mbClear = false;
    this.mbStep = 0;
    this.mbBurstLeft = 3;
    this.disposed = false;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.88;
      this.master.connect(this.ctx.destination);

      // 根据场景定制空间延迟混响参数
      const revCfg =
        this.profile === 'gallery'
          ? { send: 0.3, delay: 0.31, fb: 0.35, damp: 2200 }
          : this.profile === 'golconda'
          ? { send: 0.34, delay: 0.36, fb: 0.38, damp: 2600 }
          : this.profile === 'cafe'
          ? { send: 0.24, delay: 0.22, fb: 0.28, damp: 1650 }
          : { send: 0.16, delay: 0.14, fb: 0.2, damp: 1850 };

      this.reverbIn = this.ctx.createGain();
      this.reverbIn.gain.value = revCfg.send;

      const delay = this.ctx.createDelay(1.0);
      delay.delayTime.value = revCfg.delay;

      const fb = this.ctx.createGain();
      fb.gain.value = revCfg.fb;

      const damp = this.ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = revCfg.damp;

      this.reverbIn.connect(delay);
      delay.connect(damp);
      damp.connect(fb);
      fb.connect(delay);
      damp.connect(this.master);

      this.noiseBuffer = this._createNoiseBuffer(3.0);
      this.footstepBank = {
        stone: this._bakeFootstepSet('stone', 6),
        wood: this._bakeFootstepSet('wood', 6),
        pavement: this._bakeFootstepSet('pavement', 6)
      };
      if (this.profile === 'room' || this.profile === 'cafe' || this.profile === 'golconda') {
        this._startSceneAmbient();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _createNoiseBuffer(seconds = 2.0) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  // 双二阶数字滤波器（RBJ），用于在纯噪声上雕琢真实材质声学共振峰（完全不含振荡器电子音）
  _makeBiquad(sr, type, freq, q) {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cosW = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * Math.max(0.2, q));
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lowpass') {
      b0 = (1 - cosW) * 0.5;
      b1 = 1 - cosW;
      b2 = (1 - cosW) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
    } else {
      // constant 0 dB peak gain bandpass
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosW;
      a2 = 1 - alpha;
    }
    const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b2 / a0;
    const na1 = a1 / a0, na2 = a2 / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return x => {
      const y = nb0 * x + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
      x2 = x1; x1 = x;
      y2 = y1; y1 = y;
      return y;
    };
  }

  // 离线烘焙真实人类 Foley 脚步采样库（每种材质 6 个有机变体）
  _bakeFootstepSet(surface, count = 6) {
    const sr = this.ctx.sampleRate;
    const duration = 0.27;
    const len = Math.floor(sr * duration);
    const buffers = [];

    for (let v = 0; v < count; v++) {
      const buf = this.ctx.createBuffer(1, len, sr);
      const out = buf.getChannelData(0);

      // 稳定确定性伪随机，保证每次打开都是细腻自然的真实质感
      let seed = (surface.charCodeAt(0) * 9973 + (v + 1) * 4099) >>> 0;
      const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);

      // 1. 生成柔和自然频谱的粉红噪声底料
      const pink = new Float32Array(len);
      let p0 = 0, p1 = 0, p2 = 0, p3 = 0, p4 = 0, p5 = 0, p6 = 0;
      for (let i = 0; i < len; i++) {
        const w = rand() * 2 - 1;
        p0 = 0.99886 * p0 + w * 0.0555179;
        p1 = 0.99332 * p1 + w * 0.0750759;
        p2 = 0.96900 * p2 + w * 0.1538520;
        p3 = 0.86650 * p3 + w * 0.3104856;
        p4 = 0.55000 * p4 + w * 0.5329522;
        p5 = -0.7616 * p5 - w * 0.0168980;
        pink[i] = (p0 + p1 + p2 + p3 + p4 + p5 + p6 + w * 0.5362) * 0.14;
        p6 = w * 0.115926;
      }

      // 2. 步态微时间结构：鞋跟落地 tHeel -> 脚掌自然滚压 tToe
      const isLeft = v % 2 === 0;
      const tHeel = 0.014 + rand() * 0.008;
      const tToe = tHeel + 0.056 + rand() * 0.026;
      const spread = 0.9 + rand() * 0.22;

      // 3. 按地面材质配置多共振峰滤波器组（全部宽带柔和 Q 值，拒绝尖锐合成哨声）
      const thudLP = this._makeBiquad(sr, 'lowpass', (surface === 'wood' ? 148 : 132) * spread, 0.85);
      const bodyBP = this._makeBiquad(
        sr,
        'bandpass',
        (surface === 'wood' ? 255 : surface === 'stone' ? 680 : 520) * spread,
        surface === 'wood' ? 1.55 : 0.95
      );
      const surfBP = this._makeBiquad(
        sr,
        'bandpass',
        (surface === 'wood' ? 920 : surface === 'stone' ? 1680 : 1850) * spread,
        surface === 'stone' ? 1.05 : 0.9
      );
      const toeBP = this._makeBiquad(
        sr,
        'bandpass',
        (surface === 'wood' ? 390 : surface === 'stone' ? 760 : 940) * spread,
        0.85
      );
      const clothBP = this._makeBiquad(sr, 'bandpass', 1050 + rand() * 350, 0.75);
      const gritBP = this._makeBiquad(sr, 'bandpass', 2950 + rand() * 900, 1.15);

      // 户外人行道专属：稀疏真实微砂砾颗粒脉冲时间表
      const gritEvents = [];
      if (surface === 'pavement') {
        const gCount = 16 + Math.floor(rand() * 12);
        for (let g = 0; g < gCount; g++) {
          gritEvents.push({
            t: tHeel + rand() * 0.115,
            amp: 0.25 + rand() * 0.75,
            decay: 0.0009 + rand() * 0.0014
          });
        }
      } else if (surface === 'stone') {
        // 美术馆光滑地面极轻微的微尘摩擦颗粒（数量极少且轻）
        for (let g = 0; g < 4; g++) {
          gritEvents.push({
            t: tToe + rand() * 0.035,
            amp: 0.12 + rand() * 0.2,
            decay: 0.0012
          });
        }
      }

      // 平滑自然起落的伽马包络（零突兀方波阶跃）
      const gammaEnv = (dt, attack, decay) => {
        if (dt <= 0) return 0;
        const rise = 1 - Math.exp(-dt / Math.max(0.0008, attack));
        const fall = Math.exp(-dt / Math.max(0.002, decay));
        return rise * fall;
      };

      const heelWeight = isLeft ? 1.0 : 0.92;
      const toeWeight = isLeft ? 0.62 : 0.68;

      let peakVal = 0.0001;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const n = pink[i];

        // A. 重心沉降低频闷响（Heel + Toe 连续重心转移）
        const envThud =
          gammaEnv(t - tHeel, 0.0045, surface === 'wood' ? 0.036 : 0.025) * heelWeight +
          gammaEnv(t - tToe, 0.011, 0.034) * toeWeight * 0.65;
        const sThud = thudLP(n) * envThud * (surface === 'wood' ? 2.4 : 1.9);

        // B. 材质主体声学响应（木板空腔 / 石面轻叩 / 地面压实）
        const envBody = gammaEnv(t - tHeel, 0.0028, surface === 'wood' ? 0.028 : 0.017) * heelWeight;
        const sBody = bodyBP(n) * envBody * (surface === 'wood' ? 1.75 : surface === 'stone' ? 1.35 : 1.15);

        // C. 鞋底表层轻触瞬态（去刺耳，真实皮鞋/胶底触面感）
        const envSurf = gammaEnv(t - tHeel, 0.0018, surface === 'stone' ? 0.013 : 0.018) * heelWeight;
        const sSurf = surfBP(n) * envSurf * (surface === 'stone' ? 1.15 : surface === 'pavement' ? 1.1 : 0.68);

        // D. 脚掌滚转前掌着地（更柔和、略带鞋底摩擦的肉感收尾）
        const envToe = gammaEnv(t - tToe, 0.012, 0.036) * toeWeight;
        const sToe = toeBP(n) * envToe * (surface === 'stone' ? 0.95 : 1.05);

        // E. 迈步前后极其微弱的裤脚/大衣布料掠风感（消除机械孤立点感）
        const envCloth = Math.sin(Math.min(1, t / 0.14) * Math.PI) * (t < 0.14 ? 1 : 0);
        const sCloth = clothBP(n) * envCloth * 0.085;

        // F. 细砂砾微粒（主要用于户外人行道）
        let sGrit = 0;
        if (gritEvents.length) {
          let gEnv = 0;
          for (let g = 0; g < gritEvents.length; g++) {
            const ev = gritEvents[g];
            const dtg = t - ev.t;
            if (dtg > 0 && dtg < ev.decay * 5) {
              gEnv += Math.exp(-dtg / ev.decay) * ev.amp;
            }
          }
          if (gEnv > 0.001) {
            sGrit = gritBP(rand() * 2 - 1) * gEnv * (surface === 'pavement' ? 0.42 : 0.14);
          }
        }

        let sample = sThud + sBody + sSurf + sToe + sCloth + sGrit;

        // 末尾 18ms 平滑淡出至 0，保证绝无切尾爆音
        if (t > duration - 0.018) {
          sample *= Math.max(0, (duration - t) / 0.018);
        }

        // 温润模拟饱和压限
        sample = Math.tanh(sample * 1.45);
        out[i] = sample;
        const abs = Math.abs(sample);
        if (abs > peakVal) peakVal = abs;
      }

      // 归一化到统一舒适动态范围
      const norm = 0.82 / peakVal;
      for (let i = 0; i < len; i++) {
        out[i] *= norm;
      }
      buffers.push(buf);
    }
    return buffers;
  }

  _startSceneAmbient() {
    if (!this.ctx || this.ambientNodes) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = this.profile === 'room' ? 360 : this.profile === 'golconda' ? 480 : 280;
    filter.Q.value = this.profile === 'room' ? 1.1 : this.profile === 'golconda' ? 0.72 : 0.85;

    const gain = this.ctx.createGain();
    gain.gain.value = this.profile === 'room' ? 0.022 : this.profile === 'golconda' ? 0.028 : 0.032;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();

    this.ambientFilter = filter;
    this.ambientGain = gain;
    this.ambientNodes = [src];

    // 酒馆微弱低频暖灯管嗡鸣（进门后略微增强）
    if (this.profile === 'cafe') {
      const hum = this.ctx.createOscillator();
      hum.type = 'sine';
      hum.frequency.value = 100;
      const humGain = this.ctx.createGain();
      humGain.gain.value = 0.004;
      hum.connect(humGain);
      humGain.connect(this.master);
      hum.start();
      this.cafeHumGain = humGain;
      this.ambientNodes.push(hum);
    }

    // 《戈尔康达》老旧八音盒：初始断断续续、低通模糊，找到咖啡票后瞬间转为清晰连贯
    if (this.profile === 'golconda') {
      this._startGolcondaMusicBox();
    }
  }

  _startGolcondaMusicBox() {
    if (!this.ctx || this.mbFilter || this.disposed) return;
    this.mbFilter = this.ctx.createBiquadFilter();
    this.mbFilter.type = 'lowpass';
    this.mbFilter.frequency.value = this.mbClear ? 9600 : 840;
    this.mbFilter.Q.value = this.mbClear ? 0.6 : 1.5;

    this.mbGain = this.ctx.createGain();
    this.mbGain.gain.value = this.mbClear ? 1.08 : 0.72;

    this.mbFilter.connect(this.mbGain);
    this.mbGain.connect(this.master);
    this.mbGain.connect(this.reverbIn);

    this.mbStep = 0;
    this.mbBurstLeft = 3;
    this._scheduleGolcondaMusicBox(420);
  }

  _playGolcondaMusicBoxNote(freq, clear) {
    if (!this.ctx || !this.mbFilter || this.disposed) return;
    const now = this.ctx.currentTime;
    const detune = clear ? 0 : (Math.random() - 0.5) * 44;
    const fadedDrop = !clear && Math.random() < 0.22;
    const peak = clear ? 0.095 : fadedDrop ? 0.028 : 0.068;
    const attack = clear ? 0.005 : 0.022;
    const duration = clear ? 1.42 : 0.72;

    const osc1 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    if (detune) osc1.detune.setValueAtTime(detune, now);
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(peak, now + attack);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc1.connect(g1);
    g1.connect(this.mbFilter);
    osc1.start(now);
    osc1.stop(now + duration + 0.04);

    // 清晰态叠加晶莹八度泛音与钢片瞬态泛音；模糊态仅保留极微弱二次泛音
    const osc2 = this.ctx.createOscillator();
    const g2 = this.ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.0, now);
    if (detune) osc2.detune.setValueAtTime(detune * 1.15, now);
    const overPeak = clear ? peak * 0.38 : peak * 0.12;
    const overDur = clear ? 0.68 : 0.26;
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(overPeak, now + (clear ? 0.004 : 0.018));
    g2.gain.exponentialRampToValueAtTime(0.0001, now + overDur);
    osc2.connect(g2);
    g2.connect(this.mbFilter);
    osc2.start(now);
    osc2.stop(now + overDur + 0.03);

    if (clear) {
      const tine = this.ctx.createOscillator();
      const gt = this.ctx.createGain();
      tine.type = 'sine';
      tine.frequency.setValueAtTime(freq * 3.01, now);
      gt.gain.setValueAtTime(0.0001, now);
      gt.gain.linearRampToValueAtTime(peak * 0.16, now + 0.003);
      gt.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      tine.connect(gt);
      gt.connect(this.mbFilter);
      tine.start(now);
      tine.stop(now + 0.28);
    }
  }

  _scheduleGolcondaMusicBox(delayMs = 400) {
    if (this.mbTimer) {
      clearTimeout(this.mbTimer);
      this.mbTimer = null;
    }
    if (this.disposed || this.profile !== 'golconda') return;

    const waltz = [
      587.33, 739.99, 880.0, 987.77,
      880.0, 739.99, 659.25, 587.33,
      493.88, 587.33, 739.99, 880.0,
      783.99, 739.99, 659.25, 587.33
    ];

    this.mbTimer = setTimeout(() => {
      this.mbTimer = null;
      if (this.disposed) return;
      if (!this.ctx || this.ctx.state !== 'running') {
        this._scheduleGolcondaMusicBox(360);
        return;
      }

      const idx = this.mbStep % waltz.length;
      const freq = waltz[idx];
      this.mbStep++;
      this._playGolcondaMusicBoxNote(freq, this.mbClear);

      let nextDelay;
      if (this.mbClear) {
        // 找到咖啡票后：连贯、平稳、清澈的圆舞曲节拍
        nextDelay = idx % 8 === 7 ? 500 : 355;
      } else {
        // 未找到前：断断续续、偶有卡顿停顿的模糊记忆片段
        this.mbBurstLeft--;
        if (this.mbBurstLeft <= 0) {
          this.mbBurstLeft = 2 + Math.floor(Math.random() * 4);
          nextDelay = 1350 + Math.random() * 1450;
        } else {
          nextDelay = 420 + Math.random() * 240;
        }
      }
      this._scheduleGolcondaMusicBox(nextDelay);
    }, delayMs);
  }

  /**
   * 切换《戈尔康达》八音盒清晰度：false = 断断续续且模糊；true = 清晰清脆连贯
   */
  setGolcondaMusicBoxClear(clear = true) {
    this.mbClear = Boolean(clear);
    if (this.ctx && this.mbFilter && this.mbGain) {
      const now = this.ctx.currentTime;
      this.mbFilter.frequency.setTargetAtTime(this.mbClear ? 9600 : 840, now, 0.35);
      this.mbFilter.Q.setTargetAtTime(this.mbClear ? 0.6 : 1.5, now, 0.35);
      this.mbGain.gain.setTargetAtTime(this.mbClear ? 1.08 : 0.72, now, 0.32);
      if (this.mbClear) {
        // 立刻打断模糊期的停顿空窗，迅速转为清脆连贯旋律
        this._scheduleGolcondaMusicBox(120);
      }
    }
  }

  setCafeIndoor(indoor) {
    if (!this.ctx || !this.ambientFilter || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    this.ambientFilter.frequency.setTargetAtTime(indoor ? 190 : 300, now, 0.45);
    this.ambientGain.gain.setTargetAtTime(indoor ? 0.016 : 0.032, now, 0.45);
    if (this.cafeHumGain) {
      this.cafeHumGain.gain.setTargetAtTime(indoor ? 0.014 : 0.004, now, 0.55);
    }
  }

  /**
   * 戈尔康达高空风声与飞行气流随高度/速度动态变化
   */
  setGolcondaFlight(altitudeRatio = 0, speedRatio = 0) {
    if (!this.ctx || !this.ambientFilter || !this.ambientGain) return;
    const alt = Math.max(0, Math.min(1, altitudeRatio));
    const spd = Math.max(0, Math.min(1, speedRatio));
    const now = this.ctx.currentTime;
    this.ambientFilter.frequency.setTargetAtTime(420 + alt * 520 + spd * 380, now, 0.18);
    this.ambientGain.gain.setTargetAtTime(0.024 + alt * 0.03 + spd * 0.036, now, 0.18);
  }

  setMuted(muted, persist = true) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.88, this.ctx.currentTime, 0.06);
    }
    if (persist) {
      const st = loadState();
      st.muted = this.muted;
      saveState(st);
    }
    return this.muted;
  }

  toggleMute() {
    this.unlock();
    return this.setMuted(!this.muted, true);
  }

  // ================= 底层波形/噪声快捷器 =================
  _tone(freq, {
    type = 'sine',
    start = 0,
    attack = 0.008,
    duration = 0.25,
    peak = 0.08,
    endFreq = null,
    detune = 0,
    reverb = true
  } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + start;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    }
    if (detune) osc.detune.setValueAtTime(detune, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(gain);
    gain.connect(this.master);
    if (reverb && this.reverbIn) gain.connect(this.reverbIn);
    osc.start(t);
    osc.stop(t + duration + 0.04);
  }

  _noiseBurst({
    start = 0,
    duration = 0.14,
    peak = 0.06,
    filterType = 'bandpass',
    freq = 1000,
    endFreq = null,
    q = 1.2,
    attack = 0.01,
    reverb = false
  } = {}) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) return;
    const t = this.ctx.currentTime + start;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + duration);
    }
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    if (reverb && this.reverbIn) gain.connect(this.reverbIn);

    const offset = Math.random() * 1.5;
    src.start(t, offset, duration + 0.05);
  }

  // ================= 通用 UI / 交互反馈音效 =================

  playUiClick() {
    this.unlock();
    this._tone(620, { type: 'triangle', duration: 0.065, peak: 0.055, endFreq: 480, reverb: false });
    this._noiseBurst({ duration: 0.025, peak: 0.02, freq: 2400, q: 2.0 });
  }

  playUiHover() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._tone(880, { type: 'sine', duration: 0.038, peak: 0.018, endFreq: 960, reverb: false });
  }

  playPause(isPaused) {
    this.unlock();
    if (isPaused) {
      this._tone(440, { type: 'sine', duration: 0.22, peak: 0.05, endFreq: 310 });
      this._tone(330, { type: 'triangle', start: 0.05, duration: 0.24, peak: 0.035, endFreq: 246 });
    } else {
      this._tone(330, { type: 'sine', duration: 0.16, peak: 0.045, endFreq: 440 });
      this._tone(494, { type: 'triangle', start: 0.05, duration: 0.22, peak: 0.04, endFreq: 587 });
    }
  }

  playFocusLock() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - this.lastFocusAt < 260) return;
    this.lastFocusAt = now;
    this._tone(1046.5, { type: 'sine', duration: 0.075, peak: 0.022, endFreq: 1174.6, reverb: true });
  }

  playDialogueAdvance() {
    this.unlock();
    this._tone(523.25, { type: 'sine', duration: 0.09, peak: 0.03, endFreq: 587.33 });
    this._noiseBurst({ duration: 0.04, peak: 0.014, freq: 1800, q: 1.5 });
  }

  /**
   * 步距驱动真人 Foley 脚步声（无振荡器电子音 · 6变体有机轮换 · 自然微不均步态 · 左右脚微声像）
   * @param {number} distMoved 本帧行走距离（米）
   * @param {'stone'|'wood'|'pavement'} surface 地面材质
   */
  accumulateStep(distMoved, surface = 'wood') {
    if (distMoved <= 0.0001) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running' || !this.footstepBank) return;

    const now = performance.now();
    // 停步片刻再重新迈步时，走约 0.16m 即自然踏出第一步
    if (now - this.lastMoveAt > 420) {
      this.stepAccum = Math.max(this.stepAccum, this.nextStepStride - 0.16);
    }
    this.lastMoveAt = now;

    this.stepAccum += distMoved;
    if (this.stepAccum < this.nextStepStride) return;
    // 防抖最小时间间隔（正常步行/小跑都不会连响）
    if (now - this.lastStepAt < 230) return;

    this.stepAccum = 0;
    this.lastStepAt = now;
    this.stepParity = 1 - this.stepParity;

    // 模拟真人左右脚天然微不均匀步幅与呼吸起伏（消除机械节拍器感）
    const baseStride = this.stepParity ? 0.65 : 0.70;
    this.nextStepStride = baseStride + (Math.random() - 0.5) * 0.08;

    const bank = this.footstepBank[surface] || this.footstepBank.wood;
    const prevIdx = this.lastVariant[surface] ?? -1;
    // 按左右脚倾向优先选对应奇偶变体，并绝不与上一步重复
    const candidates = [];
    for (let i = 0; i < bank.length; i++) {
      if (i !== prevIdx && i % 2 === this.stepParity) candidates.push(i);
    }
    const idx = candidates.length
      ? candidates[Math.floor(Math.random() * candidates.length)]
      : (prevIdx + 1) % bank.length;
    this.lastVariant[surface] = idx;

    const src = this.ctx.createBufferSource();
    src.buffer = bank[idx];
    // 极细微的脚步语速与音色随机变化
    src.playbackRate.value = (this.stepParity ? 1.015 : 0.985) * (0.95 + Math.random() * 0.1);

    // 柔和低通进一步去除数字锐边，让脚感更温润真实
    const toneFilter = this.ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    const baseCut = surface === 'stone' ? 3200 : surface === 'pavement' ? 3800 : 2400;
    toneFilter.frequency.value = baseCut * (0.86 + Math.random() * 0.28);

    const gain = this.ctx.createGain();
    const baseVol = surface === 'stone' ? 0.24 : surface === 'pavement' ? 0.28 : 0.26;
    gain.gain.value = baseVol * (this.stepParity ? 1.0 : 0.91) * (0.9 + Math.random() * 0.2);

    src.connect(toneFilter);
    toneFilter.connect(gain);

    // 左右脚轻微立体声声像偏移（极具真实临场感）
    let outNode = gain;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = this.stepParity ? 0.12 : -0.12;
      gain.connect(panner);
      outNode = panner;
    }

    outNode.connect(this.master);
    if (surface !== 'pavement' && this.reverbIn) {
      // 室内美术馆与木屋送入克制的自然空间反射
      const revSend = this.ctx.createGain();
      revSend.gain.value = surface === 'stone' ? 0.42 : 0.22;
      outNode.connect(revSend);
      revSend.connect(this.reverbIn);
    }

    src.start();
  }

  // ================= 第一阶段：《阿尔勒的卧室》专属交互拟音 =================

  playBrassKeyPickup() {
    this.unlock();
    // 轻柔红毯布料摩擦 + 清脆黄铜双声叮当
    this._noiseBurst({ duration: 0.11, peak: 0.025, freq: 950, endFreq: 1600, q: 1.1 });
    this._tone(2180, { type: 'sine', start: 0.02, duration: 0.32, peak: 0.065 });
    this._tone(3290, { type: 'sine', start: 0.02, duration: 0.24, peak: 0.035 });
    this._tone(2640, { type: 'triangle', start: 0.09, duration: 0.28, peak: 0.048 });
  }

  playDrawerUnlockAndSlide() {
    this.unlock();
    // 1. 钥匙插锁旋转咔嗒
    this._tone(1480, { type: 'triangle', start: 0.0, duration: 0.05, peak: 0.065, endFreq: 980, reverb: false });
    this._tone(1920, { type: 'sine', start: 0.075, duration: 0.07, peak: 0.07, endFreq: 1220, reverb: false });
    this._noiseBurst({ start: 0.06, duration: 0.04, peak: 0.04, freq: 2600, q: 2.2 });

    // 2. 实木抽屉滑轨拉开摩擦声（约 0.72 秒）
    this._noiseBurst({ start: 0.14, duration: 0.68, attack: 0.08, peak: 0.055, filterType: 'bandpass', freq: 340, endFreq: 520, q: 1.8, reverb: true });
    this._tone(135, { type: 'triangle', start: 0.16, duration: 0.58, peak: 0.028, endFreq: 162, reverb: false });

    // 3. 拉到位轻叩止挡声
    this._tone(110, { type: 'sine', start: 0.80, duration: 0.11, peak: 0.06, endFreq: 55 });
    this._noiseBurst({ start: 0.80, duration: 0.06, peak: 0.035, freq: 420, q: 1.5 });
  }

  playBouquetPickup() {
    this.unlock();
    // 清新花叶沙沙摩挲 + 温柔明黄弦音
    this._noiseBurst({ start: 0.0, duration: 0.18, attack: 0.03, peak: 0.042, filterType: 'highpass', freq: 2100, q: 0.8 });
    this._noiseBurst({ start: 0.09, duration: 0.16, attack: 0.02, peak: 0.032, filterType: 'bandpass', freq: 3400, endFreq: 1900, q: 1.4 });
    this._tone(523.25, { type: 'sine', start: 0.06, duration: 0.45, peak: 0.04 });
    this._tone(659.25, { type: 'sine', start: 0.13, duration: 0.55, peak: 0.038 });
  }

  playFlowersInVase() {
    this.unlock();
    // 花茎轻碰蓝瓷瓶口 + 轻微清水晃动 + 阳光治愈和弦
    this._tone(1380, { type: 'sine', start: 0.0, duration: 0.26, peak: 0.065 });
    this._tone(2760, { type: 'sine', start: 0.0, duration: 0.16, peak: 0.026 });
    this._noiseBurst({ start: 0.05, duration: 0.22, attack: 0.04, peak: 0.034, freq: 1450, endFreq: 900, q: 1.8 });
    // 治愈明黄和弦
    [392.0, 493.88, 587.33, 783.99].forEach((f, i) => {
      this._tone(f, { type: 'triangle', start: 0.18 + i * 0.09, duration: 1.55, peak: 0.055 });
    });
  }

  playRoomShatterReturn() {
    this.unlock();
    // 油彩碎裂颗粒 + 失重拉回展厅低频回拉
    for (let i = 0; i < 6; i++) {
      this._tone(1400 + Math.random() * 1800, {
        type: 'sine',
        start: i * 0.055,
        duration: 0.14,
        peak: 0.026,
        endFreq: 520 + Math.random() * 400
      });
    }
    this._noiseBurst({ start: 0.02, duration: 0.55, attack: 0.04, peak: 0.045, freq: 1800, endFreq: 320, q: 1.1, reverb: true });
    this._tone(220, { type: 'sine', start: 0.12, duration: 1.2, attack: 0.15, peak: 0.08, endFreq: 78 });
  }

  // ================= 第三阶段：《夜游者 · 最后一杯咖啡》专属交互拟音 =================

  playCafeDoorOpen() {
    this.unlock();
    // 门把咔嗒 + 玻璃木门推开 + 复古黄铜店门风铃叮当
    this._tone(780, { type: 'triangle', start: 0.0, duration: 0.05, peak: 0.06, endFreq: 420, reverb: false });
    this._noiseBurst({ start: 0.04, duration: 0.55, attack: 0.08, peak: 0.038, freq: 380, endFreq: 220, q: 1.6, reverb: true });
    // 清脆店门铜铃双响
    this._tone(1567.98, { type: 'sine', start: 0.14, duration: 0.95, peak: 0.065 });
    this._tone(3135.96, { type: 'sine', start: 0.14, duration: 0.55, peak: 0.025 });
    this._tone(2093.0, { type: 'sine', start: 0.30, duration: 1.1, peak: 0.055 });
  }

  playCoffeePotPickup() {
    this.unlock();
    // 玻璃壶轻离木吧台 + 液体微晃
    this._tone(1120, { type: 'sine', start: 0.0, duration: 0.16, peak: 0.052 });
    this._tone(1760, { type: 'sine', start: 0.01, duration: 0.11, peak: 0.025 });
    this._noiseBurst({ start: 0.05, duration: 0.18, attack: 0.03, peak: 0.028, freq: 720, endFreq: 1120, q: 2.0 });
  }

  playCoffeePour() {
    this.unlock();
    // 1.65s 连续热咖啡倒入白瓷杯（随液面升高共振峰平滑上扬！）
    this._noiseBurst({
      start: 0.08,
      duration: 1.48,
      attack: 0.14,
      peak: 0.068,
      filterType: 'bandpass',
      freq: 520,
      endFreq: 1280,
      q: 3.4,
      reverb: true
    });
    // 柔和冒泡细声叠加
    for (let i = 0; i < 8; i++) {
      const t = 0.22 + i * 0.155;
      const baseF = 420 + i * 75;
      this._tone(baseF, { type: 'sine', start: t, duration: 0.09, peak: 0.018, endFreq: baseF * 1.38, reverb: false });
    }
    // 倒毕玻璃壶放回吧台一声轻叩
    this._tone(920, { type: 'sine', start: 1.58, duration: 0.12, peak: 0.045, endFreq: 760 });
    this._tone(150, { type: 'triangle', start: 1.58, duration: 0.09, peak: 0.04, endFreq: 80 });
  }

  playHoldOneHand() {
    this.unlock();
    // 掌心相触温暖心跳单音
    this._tone(261.63, { type: 'sine', start: 0.0, duration: 0.9, attack: 0.08, peak: 0.065 });
    this._tone(392.0, { type: 'triangle', start: 0.06, duration: 1.0, attack: 0.1, peak: 0.042 });
  }

  playWarmthRestore() {
    this.unlock();
    // 暖黄灯光重新点亮整片街角：饱满琥珀暖流大七和弦
    const chord = [174.61, 261.63, 329.63, 440.0, 523.25, 659.25];
    chord.forEach((f, i) => {
      this._tone(f, { type: 'triangle', start: i * 0.11, attack: 0.12, duration: 2.8, peak: 0.052 });
    });
  }

  playSilverRingPickup() {
    this.unlock();
    // 纯银素圈戒指清澈高音叮铃
    this._tone(2793.8, { type: 'sine', start: 0.0, duration: 0.65, peak: 0.055 });
    this._tone(4186.0, { type: 'sine', start: 0.0, duration: 0.42, peak: 0.028 });
    this._tone(3520.0, { type: 'sine', start: 0.09, duration: 0.58, peak: 0.036 });
  }

  playInkTideFade() {
    this.unlock();
    // 墨色如潮水般温柔合拢
    this._noiseBurst({ start: 0.0, duration: 1.6, attack: 0.35, peak: 0.045, filterType: 'lowpass', freq: 720, endFreq: 140, q: 0.9, reverb: true });
    this._tone(196.0, { type: 'sine', start: 0.08, attack: 0.25, duration: 1.8, peak: 0.06, endFreq: 98.0 });
  }

  // ================= 展厅专属细化交互拟音 =================

  playMirrorTouch() {
    this.unlock();
    // 触碰《戈尔康达》空白镜面扇区的空灵玻璃回响
    this._tone(783.99, { type: 'sine', duration: 0.7, peak: 0.048, endFreq: 775 });
    this._tone(1174.66, { type: 'sine', start: 0.06, duration: 0.85, peak: 0.034 });
  }

  playPaintingRestored() {
    this.unlock();
    // 画作噪点褪去恢复清晰原作时的温暖竖琴泛音
    [329.63, 392.0, 493.88, 659.25, 783.99].forEach((f, i) => {
      this._tone(f, { type: 'sine', start: i * 0.09, duration: 1.65, peak: 0.048 });
    });
  }

  playPedestalRise() {
    this.unlock();
    // 中央木质展台自地面升起：沉稳实木机械微声 + 暖光渐亮
    this._noiseBurst({ start: 0.0, duration: 1.75, attack: 0.25, peak: 0.036, filterType: 'bandpass', freq: 190, endFreq: 280, q: 2.2, reverb: true });
    this._tone(92, { type: 'triangle', start: 0.0, attack: 0.25, duration: 1.8, peak: 0.048, endFreq: 130 });
    this._tone(196, { type: 'sine', start: 1.65, duration: 0.22, peak: 0.045, endFreq: 120 });
  }

  playRelicSlotMaterial(relicId) {
    this.unlock();
    if (relicId === 'key') {
      // 黄铜旧钥匙落入木槽
      this._tone(2100, { type: 'sine', duration: 0.28, peak: 0.055 });
      this._tone(3120, { type: 'sine', start: 0.03, duration: 0.2, peak: 0.03 });
      this._tone(160, { type: 'triangle', duration: 0.09, peak: 0.05, endFreq: 90 });
    } else if (relicId === 'musicbox') {
      // 八音盒机芯落槽 + 轻拨三声机芯齿音
      this._tone(180, { type: 'triangle', duration: 0.08, peak: 0.048, endFreq: 105 });
      [880, 1108.73, 1318.51].forEach((f, i) => {
        this._tone(f, { type: 'sine', start: 0.04 + i * 0.07, duration: 0.55, peak: 0.045, detune: i % 2 ? -6 : 5 });
      });
    } else {
      // 素圈银戒指轻落槽位清脆叮声
      this._tone(2793.8, { type: 'sine', duration: 0.52, peak: 0.052 });
      this._tone(4186.0, { type: 'sine', start: 0.02, duration: 0.35, peak: 0.025 });
    }
  }

  playDisconnect() {
    this.unlock();
    // 尾声「修复流程完毕，神经连接断开」柔和安宁下行音
    [523.25, 440.0, 392.0, 261.63].forEach((f, i) => {
      this._tone(f, { type: 'sine', start: i * 0.22, attack: 0.06, duration: 1.5, peak: 0.045 });
    });
  }

  // ================= 第二阶段：《戈尔康达》专属交互拟音 =================

  playGolcondaGateEnter() {
    this.unlock();
    // 步入红屋顶庭院的空灵超现实和弦与微风
    this._noiseBurst({ start: 0, duration: 0.85, attack: 0.16, peak: 0.036, filterType: 'bandpass', freq: 620, endFreq: 1120, q: 1.0, reverb: true });
    [293.66, 440.0, 587.33].forEach((f, i) => {
      this._tone(f, { type: 'sine', start: 0.08 + i * 0.12, attack: 0.12, duration: 1.6, peak: 0.04 });
    });
  }

  playGolcondaTakeoff() {
    this.unlock();
    // 听完贺波先生说明、解锁浮空飞行时的轻盈气流上扬音
    this._noiseBurst({ start: 0, duration: 0.55, attack: 0.08, peak: 0.048, filterType: 'bandpass', freq: 420, endFreq: 1450, q: 1.2, reverb: true });
    this._tone(392.0, { type: 'sine', start: 0.03, duration: 0.65, peak: 0.045, endFreq: 587.33 });
    this._tone(587.33, { type: 'triangle', start: 0.12, duration: 0.85, peak: 0.035, endFreq: 783.99 });
  }

  playBowlerVanish() {
    this.unlock();
    // 点选错人：礼帽绅士化作暗影/群鸟飞散的振翅与空灵消散音
    for (let i = 0; i < 4; i++) {
      this._noiseBurst({
        start: i * 0.055,
        duration: 0.11,
        attack: 0.015,
        peak: 0.055 * (1 - i * 0.16),
        filterType: 'bandpass',
        freq: 920 + i * 240,
        endFreq: 480 + i * 110,
        q: 1.4,
        reverb: true
      });
    }
    this._tone(370, { type: 'sine', start: 0, duration: 0.42, peak: 0.042, endFreq: 210 });
  }

  playGolcondaTrueFind() {
    this.unlock();
    // 找到带着金光的真身：璀璨暖金共鸣 + 略微走音的怀旧八音盒闪现
    const notes = [
      [587.33, 0.0, 5],
      [739.99, 0.14, -7],
      [880.0, 0.28, 4],
      [1174.66, 0.44, -6]
    ];
    for (const [f, st, det] of notes) {
      this._tone(f, { type: 'sine', start: st, attack: 0.01, duration: 1.25, peak: 0.075, detune: det });
    }
    this._tone(293.66, { type: 'triangle', start: 0.06, attack: 0.1, duration: 1.8, peak: 0.05 });
  }

  playTicketCollect() {
    this.unlock();
    // 纸质咖啡票清脆拿取声 + 与清晰八音盒同调 (D大调) 的温柔和弦余韵
    this._noiseBurst({ start: 0, duration: 0.12, attack: 0.01, peak: 0.055, filterType: 'highpass', freq: 1900, q: 0.9, reverb: false });
    const shimmer = [
      [587.33, 0.04],
      [739.99, 0.11],
      [880.0, 0.18],
      [1174.66, 0.26]
    ];
    for (const [f, st] of shimmer) {
      this._tone(f, { type: 'sine', start: st, attack: 0.008, duration: 1.1, peak: 0.068 });
    }
  }
  setSuspended(paused) {
    if (!this.ctx) return;
    if (paused) {
      if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    } else {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }
  }

  dispose() {
    this.disposed = true;
    if (this.mbTimer) {
      clearTimeout(this.mbTimer);
      this.mbTimer = null;
    }
    if (this.mbFilter) {
      try { this.mbFilter.disconnect(); } catch {}
      this.mbFilter = null;
    }
    if (this.mbGain) {
      try { this.mbGain.disconnect(); } catch {}
      this.mbGain = null;
    }
    if (this.ambientNodes) {
      for (const node of this.ambientNodes) {
        try { node.stop?.(); } catch {}
        try { node.disconnect?.(); } catch {}
      }
      this.ambientNodes = null;
    }
    if (this.master) {
      try { this.master.disconnect(); } catch {}
    }
    if (this.ctx) {
      try { this.ctx.close(); } catch {}
      this.ctx = null;
    }
  }
}

/**
 * 为页面中所有可点击按钮自动挂载轻量 UI 点击音效（避免遗漏任何按钮）
 */
export function bindButtonClicks(sfx, root = document) {
  root.addEventListener(
    'click',
    event => {
      const btn = event.target?.closest?.('button, summary');
      if (!btn || btn.disabled) return;
      if (btn.id === 'muteBtn' || btn.id === 'pauseMuteBtn' || btn.id === 'sfxBtn') return;
      sfx.playUiClick();
    },
    true
  );
}
