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
function calcAmbientTargetGain(soundId, volume) {
  const safeVol = clampVolume(volume, 0.35);
  const scale = AMBIENT_GAIN_MAP[soundId] ?? 0.9;
  return safeVol * scale;
}

/** 点眼タイマー用環境音コントローラー */
export class AmbientAudioController {
  constructor(initialSettings = {}) {
    this.audioCtx = null;
    this.ambientSound = initialSettings.ambientSound || "none";
    this.ambientVolume = clampVolume(initialSettings.ambientVolume, 0.35);
    this._ambientNodes = null;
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
          calcAmbientTargetGain(this.ambientSound, this.ambientVolume),
          this.audioCtx.currentTime,
          0.1
        );
      }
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

    const filter = ctx.createBiquadFilter();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const masterGain = ctx.createGain();

    if (soundId === "rain") {
      filter.type = "bandpass";
      filter.frequency.value = 1100;
      filter.Q.value = 0.6;
      lfo.frequency.value = 0.12;
      lfoGain.gain.value = 150;
    } else if (soundId === "bonfire") {
      filter.type = "lowpass";
      filter.frequency.value = 420;
      filter.Q.value = 1.2;
      lfo.frequency.value = 0.45;
      lfoGain.gain.value = 120;
    } else if (soundId === "forest") {
      filter.type = "bandpass";
      filter.frequency.value = 520;
      filter.Q.value = 0.9;
      lfo.frequency.value = 0.08;
      lfoGain.gain.value = 220;
    } else if (soundId === "stream") {
      filter.type = "bandpass";
      filter.frequency.value = 850;
      filter.Q.value = 0.8;
      lfo.frequency.value = 0.25;
      lfoGain.gain.value = 180;
    } else {
      // whitenoise
      filter.type = "lowpass";
      filter.frequency.value = 2800;
      lfo.frequency.value = 0.05;
      lfoGain.gain.value = 20;
    }

    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const targetGain = calcAmbientTargetGain(soundId, volume);
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + 0.8);

    source.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    source.start();
    lfo.start();

    this._ambientNodes = { source, lfo, masterGain };
  }

  /** 環境音を停止 */
  stopAmbient() {
    if (!this._ambientNodes) return;
    const { source, lfo, masterGain } = this._ambientNodes;
    this._ambientNodes = null;
    try {
      if (this.audioCtx) {
        masterGain.gain.setTargetAtTime(0.0001, this.audioCtx.currentTime, 0.15);
      }
      source.stop(this.audioCtx ? this.audioCtx.currentTime + 0.35 : 0);
      lfo.stop(this.audioCtx ? this.audioCtx.currentTime + 0.35 : 0);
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
