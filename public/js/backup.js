// 点眼タイマー バックアップ・復元（JSON ファイル & QR コード共有）
import { escapeHtml } from "./models.js";
import { renderQrSvg } from "./qr.js";

export const QR_MAX_URL_LENGTH = 1800;

/** Uint8Array を Base64URL へ変換 */
function toBase64Url(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** Base64URL を Uint8Array へ変換 */
function fromBase64Url(base64url) {
  const normalized = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** 日付文字列 YYYYMMDD */
function formatDateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

/** JSON バックアップ文字列の生成 */
export function buildBackupJson(data, now = new Date()) {
  return JSON.stringify(
    {
      app: "eyedrops_timer",
      schemaVersion: data?.schemaVersion ?? 3,
      exportedAt: now.toISOString(),
      data: {
        schemaVersion: data?.schemaVersion ?? 3,
        routines: Array.isArray(data?.routines) ? data.routines : [],
        voiceSettings: data?.voiceSettings || {},
        routineLogs: Array.isArray(data?.routineLogs) ? data.routineLogs : [],
        pendingResults: Array.isArray(data?.pendingResults) ? data.pendingResults : [],
      },
    },
    null,
    2
  );
}

/** JSON バックアップ文字列の解析と検証 */
export function parseBackupJson(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("JSON ファイルの形式が正しくありません。");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("バックアップデータの形式が不正です。");
  }
  if (parsed.app && parsed.app !== "eyedrops_timer") {
    throw new Error("点眼タイマー以外のバックアップファイルです。");
  }
  const body = parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
  if (!Array.isArray(body.routines)) {
    throw new Error("ルーティンデータが見つかりません。");
  }
  return body;
}

/** QR 共有用の軽量データ抽出（未送信履歴は除外） */
export function extractShareableData(data) {
  return {
    app: "eyedrops_timer",
    v: 1,
    schemaVersion: data?.schemaVersion ?? 3,
    routines: Array.isArray(data?.routines) ? data.routines : [],
    voiceSettings: data?.voiceSettings || {},
  };
}

/** 共有ペイロードの圧縮エンコード */
export async function encodeSharePayload(data) {
  const json = JSON.stringify(extractShareableData(data));
  const utf8 = new TextEncoder().encode(json);

  if (typeof CompressionStream === "function") {
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    writer.write(utf8);
    writer.close();
    const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    return `gz.${toBase64Url(compressed)}`;
  }
  return `raw.${toBase64Url(utf8)}`;
}

/** 共有ペイロードのデコード */
export async function decodeSharePayload(token) {
  if (typeof token !== "string" || !token.includes(".")) {
    throw new Error("共有データの形式が不正です。");
  }
  const dotIdx = token.indexOf(".");
  const mode = token.slice(0, dotIdx);
  const body = token.slice(dotIdx + 1);
  const bytes = fromBase64Url(body);

  let jsonBytes = bytes;
  if (mode === "gz") {
    if (typeof DecompressionStream !== "function") {
      throw new Error("お使いのブラウザは gzip 解凍に対応していません。");
    }
    const ds = new DecompressionStream("gzip");
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    jsonBytes = new Uint8Array(await new Response(ds.readable).arrayBuffer());
  } else if (mode !== "raw") {
    throw new Error("未対応の共有データ形式です。");
  }

  const parsed = JSON.parse(new TextDecoder().decode(jsonBytes));
  if (!parsed || typeof parsed !== "object" || parsed.app !== "eyedrops_timer" || !Array.isArray(parsed.routines)) {
    throw new Error("点眼タイマーの共有データではありません。");
  }
  return {
    schemaVersion: parsed.schemaVersion ?? 3,
    routines: parsed.routines,
    voiceSettings: parsed.voiceSettings || {},
  };
}

/** QR コード用 URL の生成（上限チェック付き） */
export async function buildShareUrl(data, baseUrl) {
  const token = await encodeSharePayload(data);
  const cleanBase = baseUrl.split("#")[0];
  const url = `${cleanBase}#import=${encodeURIComponent(token)}`;
  if (url.length > QR_MAX_URL_LENGTH) {
    return {
      ok: false,
      url: null,
      length: url.length,
      reason: "データ量が大きいため QR コードの上限を超えています。JSON ファイル保存をご利用ください。",
    };
  }
  return { ok: true, url, length: url.length, reason: null };
}

/** URL ハッシュから #import=... を抽出 */
export function extractImportTokenFromHash(hash) {
  if (typeof hash !== "string" || !hash.includes("import=")) return null;
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);
  return params.get("import");
}

/** バックアップ・復元モーダルを開く */
export async function openBackupModal({ data, onImportData }) {
  const prevFocused = document.activeElement;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop action-sheet-backdrop";

  backdrop.innerHTML = `
    <div class="modal-dialog action-sheet-dialog" role="dialog" aria-modal="true" aria-labelledby="backup-modal-title" style="max-height:90vh; overflow-y:auto;">
      <div class="action-sheet-header">
        <h2 id="backup-modal-title" class="action-sheet-title">データ管理（バックアップ・復元）</h2>
        <p class="muted-text action-sheet-subtitle">ルーティン・設定を QR コードや JSON ファイルで保存・復元できます。</p>
      </div>

      <div style="margin: 12px 0; padding: 12px; border-radius: 12px; background: rgba(148,163,184,0.1);">
        <h3 style="margin: 0 0 6px; font-size: 0.95rem;">QRコードで共有・移行（ルーティン・設定）</h3>
        <p class="muted-text" style="margin: 0 0 10px; font-size: 0.85rem;">別端末のカメラで読み取るとそのまま復元できます。</p>
        <div id="backup-qr-container" style="display:flex; justify-content:center; align-items:center; min-height: 120px;">
          <span class="muted-text">QRコードを生成中...</span>
        </div>
        <div style="margin-top: 10px; display:flex; gap: 8px; justify-content:center;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-share-url" disabled>共有URLをコピー</button>
        </div>
      </div>

      <div style="margin: 12px 0; padding: 12px; border-radius: 12px; background: rgba(148,163,184,0.1);">
        <h3 style="margin: 0 0 6px; font-size: 0.95rem;">JSONファイルで完全バックアップ・復元</h3>
        <p class="muted-text" style="margin: 0 0 10px; font-size: 0.85rem;">未登録履歴を含むすべてのデータをファイル保存・復元します。</p>
        <div style="display:flex; flex-direction:column; gap:8px;">
          <button type="button" class="btn btn-primary btn-block" id="btn-export-json">JSONファイルを保存</button>
          <label class="btn btn-secondary btn-block" style="text-align:center; cursor:pointer; margin:0;">
            JSONファイルから復元
            <input type="file" id="input-import-json" accept=".json,application/json" hidden>
          </label>
        </div>
      </div>

      <p id="backup-modal-status" class="muted-text" style="min-height: 1.2em; font-size: 0.85rem; text-align:center;"></p>

      <div class="action-sheet-cancel">
        <button type="button" class="btn btn-secondary btn-block" id="btn-backup-close">閉じる</button>
      </div>
    </div>
  `;

  const close = () => {
    document.removeEventListener("keydown", handleKeyDown);
    backdrop.remove();
    if (prevFocused && typeof prevFocused.focus === "function") {
      prevFocused.focus();
    }
  };
  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  document.addEventListener("keydown", handleKeyDown);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector("#btn-backup-close")?.addEventListener("click", close);
  document.body.appendChild(backdrop);

  const statusEl = backdrop.querySelector("#backup-modal-status");
  const qrContainer = backdrop.querySelector("#backup-qr-container");
  const copyBtn = backdrop.querySelector("#btn-copy-share-url");

  // JSON 保存
  backdrop.querySelector("#btn-export-json")?.addEventListener("click", () => {
    const json = buildBackupJson(data);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `eyedrops-backup-${formatDateStamp()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    if (statusEl) statusEl.textContent = "JSONファイルを保存しました。";
  });

  // JSON 読み込み
  backdrop.querySelector("#input-import-json")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseBackupJson(text);
      if (!window.confirm("現在のデータをバックアップファイルの内容で上書き復元しますか？")) {
        e.target.value = "";
        return;
      }
      onImportData(imported, { preservePending: false });
      close();
    } catch (err) {
      if (statusEl) statusEl.textContent = err instanceof Error ? err.message : "復元に失敗しました。";
    }
  });

  // QR コード生成
  try {
    const baseUrl = `${location.origin}${location.pathname}`;
    const res = await buildShareUrl(data, baseUrl);
    if (res.ok && res.url) {
      const svg = renderQrSvg(res.url);
      if (qrContainer) {
        qrContainer.innerHTML = `<div style="width: 200px; max-width: 100%; background: #fff; padding: 8px; border-radius: 8px;">${svg}</div>`;
      }
      if (copyBtn) {
        copyBtn.disabled = false;
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(res.url);
            if (statusEl) statusEl.textContent = "共有URLをコピーしました。";
          } catch {
            if (statusEl) statusEl.textContent = "クリップボードへのコピーに失敗しました。";
          }
        });
      }
    } else if (qrContainer) {
      qrContainer.innerHTML = `<p class="muted-text" style="font-size:0.85rem; text-align:center;">${escapeHtml(res.reason || "QRコードを生成できません。")}</p>`;
    }
  } catch (err) {
    if (qrContainer) {
      qrContainer.innerHTML = `<p class="muted-text" style="font-size:0.85rem;">QRコードの生成に失敗しました。</p>`;
    }
  }
}
