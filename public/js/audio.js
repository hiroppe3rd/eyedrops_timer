// Web Audio API による環境音生成・再生コントローラー

/** 環境音ごとのゲイン補正係数（フィルタ減衰の補正） */
const AMBIENT_GAIN_MAP = {
  rain: 0.9,
  bonfire: 1.25,
  forest: 1.15,
  stream: 0.95,
  whitenoise: 0.65,
};

/** 環境音の実効ゲインを算出 */
function calcAmbientTargetGain(soundId, volume, isDucking = false) {
  const safeVol = clampVolume(volume, 0.35);
  const scale = AMBIENT_GAIN_MAP[soundId] ?? 0.9;
  const duckScale = isDucking ? 0.38 : 1.0;
  return safeVol * scale * duckScale;
}

/** 点眼タイマー用環境音コントローラー */
export class AmbientAudioController {
  constructor(initialSettings = {}) {
    this.audioCtx = null;
    this.ambientSound = initialSettings.ambientSound || "none";
    this.ambientVolume = clampVolume(initialSettings.ambientVolume, 0.35);
    this._ambientNodes = null;
    this._isDucking = false;
  }

  updateSettings(patch = {}) {
    if (patch.ambientSound !== undefined) {
      const changed = this.ambientSound !== patch.ambientSound;
      this.ambientSound = patch.ambientSound;
      if (changed && this._ambientNodes) {
        this.startAmbient();
      }
    }
    if (patch.ambientVolume !== undefined) {
      this.ambientVolume = clampVolume(patch.ambientVolume, 0.35);
      if (this._ambientNodes?.masterGain && this.audioCtx) {
        this._ambientNodes.masterGain.gain.setTargetAtTime(
          calcAmbientTargetGain(this.ambientSound, this.ambientVolume, this._isDucking),
          this.audioCtx.currentTime,
          0.1
        );
      }
    }
  }

  /** ガイド音声発話中の環境音ダッキング制御 */
  setDucking(isDucking) {
    const next = Boolean(isDucking);
    if (this._isDucking === next) return;
    this._isDucking = next;
    if (this._ambientNodes?.masterGain && this.audioCtx) {
      this._ambientNodes.masterGain.gain.setTargetAtTime(
        calcAmbientTargetGain(this.ambientSound, this.ambientVolume, this._isDucking),
        this.audioCtx.currentTime,
        next ? 0.12 : 0.35
      );
    }
  }

  /** AudioContext の初期化とアンロック */
  unlock() {
    if (typeof window === "undefined") return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.audioCtx) {
      try {
        this.audioCtx = new AudioCtx();
      } catch {
        return false;
      }
    }
    if (this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
    return true;
  }

  /** 環境音のループ再生を開始 */
  startAmbient(soundId = this.ambientSound, volume = this.ambientVolume) {
    this.stopAmbient();
    if (!soundId || soundId === "none") return;
    if (!this.unlock() || !this.audioCtx) return;

    const ctx = this.audioCtx;
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);

    // ピンクノイズ風の滑らかなノイズを生成
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < bufferSize; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.24;
      output[i] = Math.max(-1, Math.min(1, sample));
      b6 = white * 0.115926;
    }

    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;

    const masterGain = ctx.createGain();
    const targetGain = calcAmbientTargetGain(soundId, volume, this._isDucking);
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + 0.8);
    masterGain.connect(ctx.destination);

    const sources = [source];
    const lfos = [];

    if (soundId === "bonfire") {
      // 焚き火: 低い炎の揺らぎ + パチパチ音（クラックル）の2層構成
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 420;
      filter.Q.value = 1.2;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.45;
      lfoGain.gain.value = 120;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      source.connect(filter);
      filter.connect(masterGain);
      lfos.push(lfo);

      // パチパチ音用のスパースなインパルスバッファ
      const crackleBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const crackleData = crackleBuffer.getChannelData(0);
      const crackleCount = 14;
      for (let c = 0; c < crackleCount; c += 1) {
        const startIdx = Math.floor(Math.random() * (bufferSize - 800));
        const len = Math.floor(ctx.sampleRate * (0.006 + Math.random() * 0.015));
        const amp = 0.25 + Math.random() * 0.55;
        for (let j = 0; j < len && startIdx + j < bufferSize; j += 1) {
          const env = Math.exp(-j / (len * 0.25));
          crackleData[startIdx + j] = (Math.random() * 2 - 1) * amp * env;
        }
      }
      const crackleSrc = ctx.createBufferSource();
      crackleSrc.buffer = crackleBuffer;
      crackleSrc.loop = true;
      const crackleFilter = ctx.createBiquadFilter();
      crackleFilter.type = "highpass";
      crackleFilter.frequency.value = 1800;
      crackleFilter.Q.value = 0.7;
      const crackleGain = ctx.createGain();
      crackleGain.gain.value = 0.35;

      crackleSrc.connect(crackleFilter);
      crackleFilter.connect(crackleGain);
      crackleGain.connect(masterGain);
      sources.push(crackleSrc);
    } else if (soundId === "stream") {
      // 川のせせらぎ: 低域の水流と高域のきらめきの2層並列フィルタ
      const lowFilter = ctx.createBiquadFilter();
      lowFilter.type = "bandpass";
      lowFilter.frequency.value = 420;
      lowFilter.Q.value = 0.7;
      const lowLfo = ctx.createOscillator();
      const lowLfoGain = ctx.createGain();
      lowLfo.frequency.value = 0.14;
      lowLfoGain.gain.value = 110;
      lowLfo.connect(lowLfoGain);
      lowLfoGain.connect(lowFilter.frequency);
      const lowGain = ctx.createGain();
      lowGain.gain.value = 0.75;
      source.connect(lowFilter);
      lowFilter.connect(lowGain);
      lowGain.connect(masterGain);

      const highFilter = ctx.createBiquadFilter();
      highFilter.type = "bandpass";
      highFilter.frequency.value = 1450;
      highFilter.Q.value = 1.0;
      const highLfo = ctx.createOscillator();
      const highLfoGain = ctx.createGain();
      highLfo.frequency.value = 0.37;
      highLfoGain.gain.value = 260;
      highLfo.connect(highLfoGain);
      highLfoGain.connect(highFilter.frequency);
      const highGain = ctx.createGain();
      highGain.gain.value = 0.55;
      source.connect(highFilter);
      highFilter.connect(highGain);
      highGain.connect(masterGain);

      lfos.push(lowLfo, highLfo);
    } else {
      const filter = ctx.createBiquadFilter();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();

      if (soundId === "rain") {
        filter.type = "bandpass";
        filter.frequency.value = 1100;
        filter.Q.value = 0.6;
        lfo.frequency.value = 0.12;
        lfoGain.gain.value = 150;
      } else if (soundId === "forest") {
        filter.type = "bandpass";
        filter.frequency.value = 520;
        filter.Q.value = 0.9;
        lfo.frequency.value = 0.08;
        lfoGain.gain.value = 220;
      } else {
        // whitenoise
        filter.type = "lowpass";
        filter.frequency.value = 2800;
        lfo.frequency.value = 0.05;
        lfoGain.gain.value = 20;
      }

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      source.connect(filter);
      filter.connect(masterGain);
      lfos.push(lfo);
    }

    sources.forEach((s) => s.start());
    lfos.forEach((l) => l.start());

    this._ambientNodes = { sources, lfos, masterGain };
  }

  /** 環境音を停止 */
  stopAmbient() {
    this._isDucking = false;
    if (!this._ambientNodes) return;
    const { sources, lfos, masterGain } = this._ambientNodes;
    this._ambientNodes = null;
    try {
      if (this.audioCtx) {
        masterGain.gain.setTargetAtTime(0.0001, this.audioCtx.currentTime, 0.15);
      }
      const stopAt = this.audioCtx ? this.audioCtx.currentTime + 0.35 : 0;
      sources.forEach((s) => s.stop(stopAt));
      lfos.forEach((l) => l.stop(stopAt));
    } catch {
      // 既に停止済みの場合は無視
    }
  }
}

function clampVolume(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(1, Math.max(0, num));
}
