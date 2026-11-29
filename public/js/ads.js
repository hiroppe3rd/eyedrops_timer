// Google AdSense 広告制御モジュール
import { getRuntimeConfig } from "./config.js";

const ALLOWED_AD_SCREENS = new Set(["SCR-01", "SCR-05"]);

const PLACEMENT_TO_SLOT_KEY = {
  list: "list",
  complete: "complete",
  "guide-mid": "guide",
  "guide-bottom": "guide",
};

/** 対象画面・オンライン状態・設定有無から広告表示可否を判定 */
export function shouldShowAdsForScreen(screenId, config = getRuntimeConfig(), isOnline = isNavigatorOnline()) {
  if (!ALLOWED_AD_SCREENS.has(screenId)) return false;
  if (!isOnline) return false;
  if (!config?.adsenseClientId) return false;
  return true;
}

function isNavigatorOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

/** AdSense スクリプトを1回だけ読み込む */
export function ensureAdSenseScript(clientId, doc = document) {
  if (!clientId || !doc?.head) return false;
  const existing = doc.querySelector('script[data-adsense-loader="true"]');
  if (existing) return true;

  const script = doc.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.dataset.adsenseLoader = "true";
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
  doc.head.appendChild(script);
  return true;
}

/** 広告スロット要素へ AdSense ユニットをマウント */
function mountSlots(root, { screenId = null, isStaticGuide = false } = {}) {
  if (!root) return;
  const slots = root.querySelectorAll("[data-ad-placement]");
  if (!slots.length) return;

  const config = getRuntimeConfig();
  const isOnline = isNavigatorOnline();
  const canShow = isStaticGuide
    ? Boolean(isOnline && config?.adsenseClientId)
    : shouldShowAdsForScreen(screenId, config, isOnline);

  if (!canShow) {
    slots.forEach((el) => {
      el.hidden = true;
      el.innerHTML = "";
    });
    return;
  }

  let hasValidSlot = false;
  slots.forEach((el) => {
    const placement = el.dataset.adPlacement;
    const slotKey = PLACEMENT_TO_SLOT_KEY[placement];
    const slotId = slotKey ? config.adsenseSlots?.[slotKey] : "";
    if (!slotId) {
      el.hidden = true;
      el.innerHTML = "";
      return;
    }

    hasValidSlot = true;
    el.hidden = false;
    if (el.dataset.adLoaded === "true") return;

    const format = el.dataset.adFormat || "auto";
    el.innerHTML = "";

    const label = el.ownerDocument.createElement("span");
    label.className = "ad-label";
    label.textContent = "スポンサーリンク";

    const ins = el.ownerDocument.createElement("ins");
    ins.className = "adsbygoogle";
    ins.style.display = "block";
    ins.dataset.adClient = config.adsenseClientId;
    ins.dataset.adSlot = slotId;
    ins.dataset.adFormat = format;
    if (format === "auto") {
      ins.dataset.fullWidthResponsive = "true";
    }

    el.appendChild(label);
    el.appendChild(ins);
    el.dataset.adLoaded = "true";

    try {
      (globalThis.adsbygoogle = globalThis.adsbygoogle || []).push({});
    } catch {
      // 広告ブロック等による例外は無視
    }
  });

  if (hasValidSlot) {
    ensureAdSenseScript(config.adsenseClientId, root.ownerDocument || document);
  }
}

/** SPA ビュー内の広告枠をマウント */
export function mountViewAds(container, screenId) {
  mountSlots(container, { screenId, isStaticGuide: false });
}

/** 静的ガイドページ内の広告枠をマウント */
export function mountStaticPageAds(doc = document) {
  mountSlots(doc, { isStaticGuide: true });
}
