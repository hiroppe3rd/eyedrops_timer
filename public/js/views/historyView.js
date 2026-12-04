// SCR-06: 実施履歴・点眼回数統計画面
import { mountViewAds } from "../ads.js";
import {
  calcRoutineStats,
  escapeHtml,
  formatDateTime,
  formatDuration,
  getLocalDateKey,
} from "../models.js";

/** 過去28日間の日付キー配列を生成 */
function buildRecentDayKeys(days = 28) {
  const keys = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    keys.push(getLocalDateKey(dt));
  }
  return keys;
}

/** 実施履歴・統計画面の描画 */
export function renderHistoryView(container, state, actions) {
  const logs = [...(state.data.routineLogs || [])].sort((a, b) =>
    String(b.completedAt || "").localeCompare(String(a.completedAt || ""))
  );
  const stats = calcRoutineStats(logs);
  const dayKeys = buildRecentDayKeys(28);

  const heatmapHtml = dayKeys
    .map((key) => {
      const entry = stats.dailyMap.get(key);
      const count = entry?.count || 0;
      const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : 3;
      const title = entry ? `${key}: ${count}回実施` : `${key}: 記録なし`;
      return `<div class="heatmap-cell level-${level}" title="${escapeHtml(title)}"></div>`;
    })
    .join("");

  const logsHtml = logs.length
    ? `<div class="history-log-list">
        ${logs
          .map((log) => {
            const elapsedSec =
              log.startedAt && log.completedAt
                ? Math.max(
                    0,
                    Math.round(
                      (new Date(log.completedAt).getTime() - new Date(log.startedAt).getTime()) / 1000
                    )
                  )
                : Number(log.actualSec ?? log.plannedSec) || 0;
            return `
              <article class="card history-log-card">
                <div class="history-log-head">
                  <div>
                    <h3 class="history-log-title">${escapeHtml(log.routineName || "点眼ルーティン")}</h3>
                    <div class="muted-text history-log-date">${escapeHtml(formatDateTime(log.completedAt || log.startedAt))}</div>
                  </div>
                  <div class="history-log-badges">
                    ${elapsedSec > 0 ? `<span class="badge-duration">${escapeHtml(formatDuration(elapsedSec))}</span>` : ""}
                  </div>
                </div>
                <div class="history-log-actions">
                  ${
                    log.calendarStatus === "saved"
                      ? `<span class="muted-text">カレンダー登録済</span>`
                      : `<button type="button" class="btn btn-secondary btn-sm" data-log-action="calendar" data-id="${escapeHtml(log.executionId)}">カレンダーに登録</button>`
                  }
                  <button type="button" class="btn btn-danger btn-sm" data-log-action="delete" data-id="${escapeHtml(log.executionId)}">削除</button>
                </div>
              </article>
            `;
          })
          .join("")}
      </div>`
    : `<div class="card empty-state">
        <p>まだ点眼の記録がありません。</p>
        <p class="muted-text">ルーティンを完了すると、ここに実施回数や履歴が記録されます。</p>
      </div>`;

  container.innerHTML = `
    <div class="view-header">
      <div class="view-header-top">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-history-back">← 一覧へ</button>
      </div>
      <h1>点眼履歴・統計</h1>
    </div>

    <section class="stats-summary-grid stats-4" aria-label="点眼統計">
      <div class="stat-card">
        <div class="stat-value">${stats.todayCount}回</div>
        <div class="stat-label">今日の点眼</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.totalCount}回</div>
        <div class="stat-label">総実施回数</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.currentStreak}日</div>
        <div class="stat-label">現在の連続</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.bestStreak}日</div>
        <div class="stat-label">最長連続</div>
      </div>
    </section>

    <div class="card">
      <h2 class="section-title" style="margin-top:0;">直近28日間の点眼記録</h2>
      <div class="heatmap-grid" aria-label="直近28日間の点眼ヒートマップ">
        ${heatmapHtml}
      </div>
    </div>

    <div class="ad-slot-card" data-ad-placement="history" hidden></div>

    <h2 class="section-title">実施ログ (${logs.length}件)</h2>
    ${logsHtml}
  `;

  container.querySelector("#btn-history-back")?.addEventListener("click", () => {
    actions.onBackHome?.();
  });

  container.querySelectorAll("[data-log-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.logAction;
      const id = btn.dataset.id;
      const target = logs.find((item) => item.executionId === id);
      if (!target) return;
      if (action === "calendar") {
        actions.onOpenCalendar?.(target);
      } else if (action === "delete") {
        actions.onDeleteLog?.(target);
      }
    });
  });

  mountViewAds(container, "SCR-06");
}
