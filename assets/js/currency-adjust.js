/* ════════════════════════════════════════════
   CURRENCY-ADJUST.JS
   Dedicated USD/INR adjustment logic for the
   Nifty 50 vs S&P 500 page.

   Needs (loaded BEFORE this file):
     - usdinr-data.js  -> const USDINR_DATA = { series: [{date, close}, ...] }
                          close = INR per 1 USD (e.g. 83.2)

   Modes:
     local -> Nifty in INR, S&P 500 in USD (as quoted, no FX)
     usd   -> Nifty converted to USD (INR close / USD-INR rate)
     inr   -> S&P 500 converted to INR (USD close * USD-INR rate)

   Exposes window.CurrencyAdjust used by compare.js:
     adjust(key, slice)  -> returns the slice in the active currency
     label(key, text)    -> "Nifty 50 (USD)" etc. for legend/tooltip
     currencyOf(key)     -> "USD" | "INR", the currency that index is shown in (picks the Sharpe risk-free rate)
   Fires a "currencychange" event on window when the mode changes.
════════════════════════════════════════════ */

(function () {
  "use strict";

  // Which currency each index is natively quoted in
  const NATIVE = { nifty50: "INR", sp500: "USD" };

  // full  = text for mobile/tablet; short = one-line text for desktop (CSS picks which one shows)
  const NOTES = {
    local: {
      full:  "Local currency mode shows the Nifty 50 in Indian rupees (INR) and the S&P 500 in U.S. dollars (USD), exactly as each index is quoted, without adjusting for exchange-rate moves.",
      short: "Local currency mode shows the Nifty 50 in INR and the S&P 500 in USD, exactly as quoted, with no exchange-rate adjustment.",
    },
    usd: {
      full:  "USD-adjusted mode converts Nifty 50 closing values using historical USD/INR rates so both benchmarks are compared in U.S. dollars, showing the true dollar return of the Nifty after rupee depreciation or appreciation.",
      short: "USD-adjusted mode converts Nifty 50 closing values using historical USD/INR rates so both benchmarks are compared in U.S. dollars.",
    },
    inr: {
      full:  "INR-adjusted mode converts S&P 500 closing values into rupees using historical USD/INR rates, showing what a U.S. S&P 500 return looks like to an investor who holds rupees.",
      short: "INR-adjusted mode converts S&P 500 closing values into rupees using historical USD/INR rates so both benchmarks are compared in Indian rupees.",
    },
  };

  const esc = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");


  const FX = (typeof USDINR_DATA !== "undefined" && USDINR_DATA && USDINR_DATA.series) ? USDINR_DATA.series : [];
  const FX_DATES = FX.map(p => p.date);
  const HAS_FX = FX.length > 1;

  let mode = "local";

  // Last FX rate on or before dateStr (covers weekends / market holidays).
  // Returns null if dateStr is before the first FX date.
  function fxAt(dateStr) {
    let lo = 0, hi = FX_DATES.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (FX_DATES[mid] <= dateStr) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans === -1 ? null : FX[ans].close;
  }

  function targetCurrency() {
    return mode === "usd" ? "USD" : mode === "inr" ? "INR" : null;
  }

  // Convert one index's slice into the active currency.
  function adjust(key, slice) {
    const target = targetCurrency();
    if (!target || !HAS_FX) return slice;          // local mode (or no FX file loaded)
    const native = NATIVE[key];
    if (!native || native === target) return slice; // already in the target currency

    const out = [];
    for (let i = 0; i < slice.length; i++) {
      const rate = fxAt(slice[i].date);
      if (rate === null) continue;                  // before FX history starts
      out.push({
        date:  slice[i].date,
        close: native === "INR" ? slice[i].close / rate   // INR -> USD
                                : slice[i].close * rate,  // USD -> INR
      });
    }
    return out;
  }

  // Currency this index's values are shown in right now (also used to pick the Sharpe risk-free rate).
  function currencyOf(key) {
    const target = HAS_FX ? targetCurrency() : null;   // no FX file -> values stay in native currency
    return target || NATIVE[key];
  }

  function label(key, text) {
    const ccy = currencyOf(key);
    return ccy ? `${text} (${ccy})` : text;
  }

  // ── UI ──
  function render() {
    document.querySelectorAll(".currency-btn").forEach(btn => {
      const on = btn.dataset.currency === mode;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });

    const note = document.getElementById("currencyNote");
    if (note) note.innerHTML =
      `<span class="note-full">${esc(NOTES[mode].full)}</span><span class="note-short">${esc(NOTES[mode].short)}</span>`;

    // Column headers in the metrics table, e.g. "Nifty 50 (USD)"
    document.querySelectorAll("#riskTable th[data-key]").forEach(th => {
      const key = th.dataset.key;
      th.textContent = label(key, th.dataset.name);
    });

    const warn = document.getElementById("currencyWarning");
    if (warn) {
      if (mode !== "local" && !HAS_FX) {
        warn.hidden = false;
        warn.textContent = "USD/INR history is not loaded yet, so currency adjustment is unavailable. Showing local currency values.";
      } else if (mode !== "local" && HAS_FX && FX_DATES[0] > MARKET_DATA.series.nifty50[0].date) {
        warn.hidden = false;
        warn.textContent = `Currency-adjusted results start from ${FX_DATES[0]}, the first date with USD/INR data.`;
      } else {
        warn.hidden = true;
        warn.textContent = "";
      }
    }
  }

  function setMode(next) {
    if (!NOTES[next] || next === mode) return;
    mode = next;
    render();
    window.dispatchEvent(new CustomEvent("currencychange", { detail: { mode } }));
  }

  // The currency bar sticks just below the sticky custom date bar (all screen sizes).
  // Measure that bar (its sticky "top" + its height) so the offset is always right,
  // even when the date bar wraps onto two lines on narrow phones.
  function syncStickyOffset() {
    let top = 0;
    const panel = document.querySelector(".custom-range-panel");
    if (panel) {
      const cs = getComputedStyle(panel);
      if (cs.position === "sticky") top = (parseFloat(cs.top) || 0) + panel.offsetHeight;
    }
    document.documentElement.style.setProperty("--currency-sticky-top", top + "px");
  }

  function init() {
    document.querySelectorAll(".currency-btn").forEach(btn => {
      btn.addEventListener("click", () => setMode(btn.dataset.currency));
    });
    render();

    syncStickyOffset();
    window.addEventListener("resize", syncStickyOffset);
    window.addEventListener("load", syncStickyOffset);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncStickyOffset);
    const panel = document.querySelector(".custom-range-panel");
    if (panel && window.ResizeObserver) new ResizeObserver(syncStickyOffset).observe(panel);
  }

  window.CurrencyAdjust = { adjust, label, currencyOf, getMode: () => mode, hasFx: () => HAS_FX };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
