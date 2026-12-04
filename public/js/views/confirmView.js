// SCR-03: 開始前確認・音声設定画面
import {
  AMBIENT_SOUNDS,
  STEP_TYPES,
  calcRoutineTotalSeconds,
  calcWaitRemainderSeconds,
  escapeHtml,
  formatDuration,
} from "../models.js";
import { VOICE_RATES, resolvePreferredVoice } from "../speech.js";

/** 開始前確認・音声設定画面の描画 */
export function renderConfirmView(container, routine, voiceSettings, speech, actions, audio = null) {
  const totalSec = calcRoutineTotalSeconds(routine);
  let currentSettings = { ...voiceSettings };
  let isPreviewingAmbient = false;
  let isAccordionOpen = !currentSettings.hasStartedOnce;

  const formatSummaryText = () => {
    const voiceShort = (currentSettings.voiceName || "既定音声").split(" ")[0];
    const rate = Number(currentSettings.rate) || 1.0;
    const voiceVol = Math.round((currentSettings.voiceVolume ?? 1.0) * 100);
    const ambientId = currentSettings.ambientSound || "none";
    const ambientLabel = AMBIENT_SOUNDS.find((a) => a.id === ambientId)?.label || "無音";
    const ambientVol = Math.round((currentSettings.ambientVolume ?? 0.35) * 100);
    const ambientPart = ambientId === "none" ? ambientLabel : `${ambientLabel} (${ambientVol}%)`;
    return `音声: ${voiceShort} (${rate}x・${voiceVol}%) ／ 環境音: ${ambientPart}`;
  };

  const stopAmbientPreview = () => {
    if (!isPreviewingAmbient) return;
    isPreviewingAmbient = false;
    audio?.stopAmbient();
    const btn = container.querySelector("#btn-test-ambient");
    if (btn) btn.textContent = "試聴";
  };

  const renderContent = () => {
    const voices = speech.getVoices();
    const resolvedVoice = resolvePreferredVoice(voices, currentSettings.voiceName);
    const activeVoiceName = resolvedVoice ? resolvedVoice.name : currentSettings.voiceName;

    const voiceOptionsHtml = voices.length
      ? voices
          .map(
            (v) =>
              `<option value="${escapeHtml(v.name)}" ${v.name === activeVoiceName ? "selected" : ""}>${escapeHtml(
                v.name
              )} (${escapeHtml(v.lang)})</option>`
          )
          .join("")
      : `<option value="">音声合成が利用できません（効果音＋画面通知で動作）</option>`;

    const ratesHtml = VOICE_RATES.map(
      (r) => `
        <button
          type="button"
          class="btn ${Number(currentSettings.rate) === r.value ? "btn-primary" : "btn-secondary"}"
          data-rate="${r.value}"
        >${escapeHtml(r.label)}</button>
      `
    ).join("");

    container.innerHTML = `
      <div class="view-header">
        <div class="view-header-top">
          <button type="button" class="btn btn-secondary" id="btn-back-list">← 一覧へ</button>
        </div>
        <h1>開始前確認</h1>
      </div>

      <section class="card">
        <h2 style="margin-top:0;">${escapeHtml(routine.name)}</h2>
        <p>合計予定時間: <strong>${escapeHtml(formatDuration(totalSec))}</strong></p>
        <ol class="confirm-med-list">
          ${routine.medications
            .map((m) => {
              const remainderSec = calcWaitRemainderSeconds(m);
              const stepsText = m.steps
                .filter((s) => Number(s.durationSec) > 0)
                .map((s) => {
                  if (s.type === STEP_TYPES.WAIT) {
                    return `${escapeHtml(s.label)}（${escapeHtml(formatDuration(s.durationSec))} / 残り待機 ${escapeHtml(formatDuration(remainderSec))}）`;
                  }
                  return `${escapeHtml(s.label)}（${escapeHtml(formatDuration(s.durationSec))}）`;
                })
                .join(" → ");
              const noteHtml = m.note
                ? `<div class="muted-text med-note-text">備考: ${escapeHtml(m.note)}</div>`
                : "";
              return `<li><strong>${escapeHtml(m.name)}</strong>: ${stepsText || "実行工程なし"}${noteHtml}</li>`;
            })
            .join("")}
        </ol>
        <p class="muted-text" style="margin:10px 0 0; font-size:0.84rem;">※ 点眼方法や間隔について医師・薬剤師の指示がある場合は、そちらを優先してください。</p>
      </section>

      <details class="card confirm-accordion" id="confirm-audio-accordion" ${isAccordionOpen ? "open" : ""}>
        <summary class="confirm-accordion-summary">
          <span class="confirm-accordion-title">音声ガイド・環境音設定</span>
          <span class="confirm-summary-text" id="summary-voice-ambient">${escapeHtml(formatSummaryText())}</span>
        </summary>
        <div class="confirm-accordion-body">
          <div class="form-group">
            <label class="field-label" for="voice-select">音声</label>
            <select id="voice-select" class="select-input" ${voices.length === 0 ? "disabled" : ""}>
              ${voiceOptionsHtml}
            </select>
          </div>

          <div class="form-group">
            <span class="field-label">読み上げ速度</span>
            <div class="rate-btn-group">${ratesHtml}</div>
          </div>

          <div class="form-group">
            <label class="field-label" for="rng-voice-vol">ガイド音声音量 (${Math.round((currentSettings.voiceVolume ?? 1.0) * 100)}%)</label>
            <input type="range" id="rng-voice-vol" min="0" max="1" step="0.05" value="${currentSettings.voiceVolume ?? 1.0}">
          </div>

          <div class="form-group">
            <label class="field-label" for="sel-ambient-sound">環境音（BGM）</label>
            <div style="display:flex; gap:8px; align-items:center;">
              <select id="sel-ambient-sound" class="select-input" style="flex:1;">
                ${AMBIENT_SOUNDS.map(
                  (a) => `<option value="${a.id}" ${(currentSettings.ambientSound || "none") === a.id ? "selected" : ""}>${escapeHtml(a.label)}</option>`
                ).join("")}
              </select>
              <button type="button" class="btn btn-secondary" id="btn-test-ambient" ${(currentSettings.ambientSound || "none") === "none" ? "disabled" : ""}>${isPreviewingAmbient ? "停止" : "試聴"}</button>
            </div>
          </div>

          <div class="form-group">
            <label class="field-label" for="rng-ambient-vol">環境音音量 (${Math.round((currentSettings.ambientVolume ?? 0.35) * 100)}%)</label>
            <input type="range" id="rng-ambient-vol" min="0" max="1" step="0.05" value="${currentSettings.ambientVolume ?? 0.35}">
          </div>

          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary" id="btn-voice-test">🔊 音声テスト</button>
            <span class="muted-text" id="voice-test-status"></span>
          </div>
        </div>
      </details>

      <div class="primary-cta-wrap sticky-cta">
        <button type="button" class="btn btn-primary btn-block" id="btn-start-timer">タイマーを開始する</button>
      </div>
    `;

    bindEvents(voices);
  };

  const updateSummary = () => {
    const el = container.querySelector("#summary-voice-ambient");
    if (el) el.textContent = formatSummaryText();
  };

  const bindEvents = (voices) => {
    const accordion = container.querySelector("#confirm-audio-accordion");
    accordion?.addEventListener("toggle", () => {
      isAccordionOpen = accordion.open;
    });

    container.querySelector("#btn-back-list")?.addEventListener("click", () => {
      stopAmbientPreview();
      speech.cancel();
      actions.onBack();
    });

    const voiceSelect = container.querySelector("#voice-select");
    voiceSelect?.addEventListener("change", () => {
      const selected = voiceSelect.value;
      currentSettings = { ...currentSettings, voiceName: selected };
      updateSummary();
      actions.onUpdateVoiceSettings({ voiceName: selected });
    });

    container.querySelectorAll("[data-rate]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rate = Number(btn.dataset.rate);
        currentSettings = { ...currentSettings, rate };
        actions.onUpdateVoiceSettings({ rate });
        renderContent();
      });
    });

    container.querySelector("#rng-voice-vol")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      currentSettings = { ...currentSettings, voiceVolume: val };
      const label = container.querySelector("label[for='rng-voice-vol']");
      if (label) label.textContent = `ガイド音声音量 (${Math.round(val * 100)}%)`;
      updateSummary();
      actions.onUpdateVoiceSettings({ voiceVolume: val });
    });

    const btnTestAmbient = container.querySelector("#btn-test-ambient");
    container.querySelector("#sel-ambient-sound")?.addEventListener("change", (e) => {
      const val = e.target.value;
      if (btnTestAmbient) btnTestAmbient.disabled = val === "none";
      if (val === "none") stopAmbientPreview();
      currentSettings = { ...currentSettings, ambientSound: val };
      updateSummary();
      actions.onUpdateVoiceSettings({ ambientSound: val });
    });

    btnTestAmbient?.addEventListener("click", () => {
      if (isPreviewingAmbient) {
        stopAmbientPreview();
        return;
      }
      audio?.unlock();
      audio?.startAmbient();
      isPreviewingAmbient = true;
      btnTestAmbient.textContent = "停止";
    });

    container.querySelector("#rng-ambient-vol")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      currentSettings = { ...currentSettings, ambientVolume: val };
      const label = container.querySelector("label[for='rng-ambient-vol']");
      if (label) label.textContent = `環境音音量 (${Math.round(val * 100)}%)`;
      updateSummary();
      actions.onUpdateVoiceSettings({ ambientVolume: val });
    });

    container.querySelector("#btn-voice-test")?.addEventListener("click", () => {
      speech.unlock();
      const firstMed = routine.medications?.[0]?.name || "ヒアルロン酸";
      const sampleText = `${firstMed}、準備、20秒、開始します。`;
      speech.speak(sampleText, { interrupt: true, fallbackTone: "start" });
      const statusEl = container.querySelector("#voice-test-status");
      if (statusEl) {
        statusEl.textContent =
          voices.length > 0 ? `再生中: 「${sampleText}」` : "音声非対応のため効果音を再生しました";
      }
    });

    container.querySelector("#btn-start-timer")?.addEventListener("click", () => {
      // 開始クリックイベント内で音声合成をアンロック
      speech.unlock();
      actions.onStart();
    });
  };

  renderContent();

  // 非同期で音声リストが読み込まれるブラウザーに対応
  const handleVoicesChanged = () => {
    renderContent();
  };
  if (speech.isSpeechSupported && "addEventListener" in window.speechSynthesis) {
    window.speechSynthesis.addEventListener("voiceschanged", handleVoicesChanged);
  }

  return () => {
    stopAmbientPreview();
    if (speech.isSpeechSupported && "removeEventListener" in window.speechSynthesis) {
      window.speechSynthesis.removeEventListener("voiceschanged", handleVoicesChanged);
    }
  };
}
