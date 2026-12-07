// Web Audio API による環境音生成・再生コントローラー

/** 環境音ごとのゲイン補正係数（フィルタ減衰の補正） */
const AMBIENT_GAIN_MAP = {
  rain: 1.05,
  bonfire: 1.4,
  forest: 1.3,
  stream: 1.1,
  whitenoise: 0.78,
};

/** 環境音ループ長（秒）とフェード時間（秒） */
const AMBIENT_LOOP_SEC = 10;
const AMBIENT_FADE_IN_SEC = 1.8;

/** 柔らかく温かみのあるステレオノイズバッファを生成 */
function createWarmStereoNoiseBuffer(ctx, durationSec = AMBIENT_LOOP_SEC) {
  const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const noiseBuffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);
  const fadeSamples = Math.min(Math.floor(ctx.sampleRate * 0.15), Math.floor(bufferSize / 4));

  for (let ch = 0; ch < 2; ch += 1) {
    const output = noiseBuffer.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let smooth = 0;

    for (let i = 0; i < bufferSize; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.25;
      b6 = white * 0.115926;
      // 高域の硬さを抜く穏やかな平滑化
      smooth = smooth * 0.62 + pink * 0.38;
      output[i] = Math.max(-1, Math.min(1, smooth * 1.45));
    }

    // ループ繋ぎ目のクリック音を防止するクロスフェード
    for (let i = 0; i < fadeSamples; i += 1) {
      const t = i / fadeSamples;
      const tailIdx = bufferSize - fadeSamples + i;
      output[tailIdx] = output[tailIdx] * (1 - t) + output[i] * t;
    }
  }

  return noiseBuffer;
}

/** 焚き火用の控えめで丸いクラックル（パチパチ音）ステレオバッファを生成 */
function createGentleCrackleBuffer(ctx, durationSec = AMBIENT_LOOP_SEC) {
  const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const crackleBuffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);
  const perChannelCount = 3;

  for (let ch = 0; ch < 2; ch += 1) {
    const data = crackleBuffer.getChannelData(ch);
    const segmentLen = Math.floor(bufferSize / perChannelCount);
    for (let c = 0; c < perChannelCount; c += 1) {
      const baseOffset = c * segmentLen;
      const margin = Math.min(1600, Math.floor(segmentLen * 0.2));
      const startIdx = baseOffset + Math.floor(Math.random() * Math.max(1, segmentLen - margin));
      const len = Math.floor(ctx.sampleRate * (0.008 + Math.random() * 0.014));
      const amp = 0.18 + Math.random() * 0.28;
      let lp = 0;
      for (let j = 0; j < len && startIdx + j < bufferSize; j += 1) {
        const attack = Math.min(1, j / Math.max(1, len * 0.12));
        const decay = Math.exp(-j / Math.max(1, len * 0.32));
        lp = lp * 0.45 + (Math.random() * 2 - 1) * 0.55;
        data[startIdx + j] = lp * amp * attack * decay;
      }
    }
  }

  return crackleBuffer;
}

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

  /** 環境音のループ再生を開始（ステレオ・10秒ループ・穏やかなトーン） */
  startAmbient(soundId = this.ambientSound, volume = this.ambientVolume) {
    this.stopAmbient();
    if (!soundId || soundId === "none") return;
    if (!this.unlock() || !this.audioCtx) return;

    const ctx = this.audioCtx;
    const noiseBuffer = createWarmStereoNoiseBuffer(ctx, AMBIENT_LOOP_SEC);

    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;

    // 仕上げに耳へ刺さる高域を丸めるトーンフィルタ
    const warmFilter = ctx.createBiquadFilter();
    warmFilter.type = "lowpass";
    warmFilter.frequency.value = 1800;
    warmFilter.Q.value = 0.5;

    const masterGain = ctx.createGain();
    const targetGain = calcAmbientTargetGain(soundId, volume, this._isDucking);
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + AMBIENT_FADE_IN_SEC);
    warmFilter.connect(masterGain);
    masterGain.connect(ctx.destination);

    const sources = [source];
    const lfos = [];

    if (soundId === "bonfire") {
      // 焚き火: 静かに燃える暖炉の深い炎 + たまに鳴る丸いパチパチ音
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 280;
      filter.Q.value = 0.55;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.12;
      lfoGain.gain.value = 45;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      source.connect(filter);
      filter.connect(warmFilter);
      lfos.push(lfo);

      const crackleSrc = ctx.createBufferSource();
      crackleSrc.buffer = createGentleCrackleBuffer(ctx, AMBIENT_LOOP_SEC);
      crackleSrc.loop = true;
      const crackleFilter = ctx.createBiquadFilter();
      crackleFilter.type = "bandpass";
      crackleFilter.frequency.value = 1350;
      crackleFilter.Q.value = 0.9;
      const crackleGain = ctx.createGain();
      crackleGain.gain.value = 0.18;

      crackleSrc.connect(crackleFilter);
      crackleFilter.connect(crackleGain);
      crackleGain.connect(warmFilter);
      sources.push(crackleSrc);
    } else if (soundId === "stream") {
      // 川のせせらぎ: 穏やかな水流と控えめなきらめきの2層並列フィルタ
      const lowFilter = ctx.createBiquadFilter();
      lowFilter.type = "bandpass";
      lowFilter.frequency.value = 300;
      lowFilter.Q.value = 0.5;
      const lowLfo = ctx.createOscillator();
      const lowLfoGain = ctx.createGain();
      lowLfo.frequency.value = 0.07;
      lowLfoGain.gain.value = 45;
      lowLfo.connect(lowLfoGain);
      lowLfoGain.connect(lowFilter.frequency);
      const lowGain = ctx.createGain();
      lowGain.gain.value = 0.85;
      source.connect(lowFilter);
      lowFilter.connect(lowGain);
      lowGain.connect(warmFilter);

      const highFilter = ctx.createBiquadFilter();
      highFilter.type = "bandpass";
      highFilter.frequency.value = 900;
      highFilter.Q.value = 0.6;
      const highLfo = ctx.createOscillator();
      const highLfoGain = ctx.createGain();
      highLfo.frequency.value = 0.13;
      highLfoGain.gain.value = 95;
      highLfo.connect(highLfoGain);
      highLfoGain.connect(highFilter.frequency);
      const highGain = ctx.createGain();
      highGain.gain.value = 0.26;
      source.connect(highFilter);
      highFilter.connect(highGain);
      highGain.connect(warmFilter);

      lfos.push(lowLfo, highLfo);
    } else if (soundId === "rain") {
      // 雨音: 軒先の静かな小雨（低域の濁りと高域の刺さりを抑える）
      const highPass = ctx.createBiquadFilter();
      highPass.type = "highpass";
      highPass.frequency.value = 140;
      highPass.Q.value = 0.5;

      const lowPass = ctx.createBiquadFilter();
      lowPass.type = "lowpass";
      lowPass.frequency.value = 820;
      lowPass.Q.value = 0.55;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.05;
      lfoGain.gain.value = 65;
      lfo.connect(lfoGain);
      lfoGain.connect(lowPass.frequency);

      source.connect(highPass);
      highPass.connect(lowPass);
      lowPass.connect(warmFilter);
      lfos.push(lfo);
    } else if (soundId === "forest") {
      // 森の風: 木立の遠くを流れる穏やかなそよ風
      const bandFilter = ctx.createBiquadFilter();
      bandFilter.type = "bandpass";
      bandFilter.frequency.value = 380;
      bandFilter.Q.value = 0.5;

      const softLow = ctx.createBiquadFilter();
      softLow.type = "lowpass";
      softLow.frequency.value = 900;
      softLow.Q.value = 0.5;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.04;
      lfoGain.gain.value = 110;
      lfo.connect(lfoGain);
      lfoGain.connect(bandFilter.frequency);

      source.connect(bandFilter);
      bandFilter.connect(softLow);
      softLow.connect(warmFilter);
      lfos.push(lfo);
    } else {
      // whitenoise: 温かみのあるソフトノイズ
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 1200;
      filter.Q.value = 0.5;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.03;
      lfoGain.gain.value = 30;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      source.connect(filter);
      filter.connect(warmFilter);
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
        masterGain.gain.setTargetAtTime(0.0001, this.audioCtx.currentTime, 0.22);
      }
      const stopAt = this.audioCtx ? this.audioCtx.currentTime + 0.55 : 0;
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
