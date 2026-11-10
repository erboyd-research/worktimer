'use strict';

// IIFE keeps helpers out of global scope when loaded via <script> in the renderer
(function () {

const SECONDS_PER_DAY = 86400;

/** Local date key for a timestamp, e.g. "2026-07-01". */
function dateKey(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Timestamp of the next local midnight after ms. */
function nextMidnight(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/**
 * Split an elapsed interval into whole-second chunks per local day.
 * Returns [{ key, seconds }] in chronological order; empty if endMs <= startMs.
 */
function splitElapsed(startMs, endMs) {
  if (endMs <= startMs) return [];
  const chunks = [];
  let cursor = startMs;
  let carryMs = 0;
  while (cursor < endMs) {
    const boundary = Math.min(nextMidnight(cursor), endMs);
    const isLast = boundary >= endMs;
    const spanMs = boundary - cursor + (isLast ? carryMs : 0);
    let seconds;
    if (isLast) {
      seconds = Math.round(spanMs / 1000);
    } else {
      seconds = Math.floor(spanMs / 1000);
      carryMs += spanMs - seconds * 1000;
    }
    if (seconds > 0) chunks.push({ key: dateKey(cursor), seconds });
    cursor = boundary;
  }
  return chunks;
}

/** Sum of the last n local days (including today) from a days map. */
function lastNDaysTotal(days, n, nowMs) {
  let total = 0;
  const d = new Date(nowMs);
  for (let i = 0; i < n; i++) {
    const key = dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i).getTime());
    total += days[key] || 0;
  }
  return total;
}

/**
 * Calendar grid for a month (1-based), Monday-first.
 * Returns an array of weeks; each week is 7 cells of { key, day } or null padding.
 */
function monthGrid(year, month) {
  const first = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const leadBlanks = (first.getDay() + 6) % 7; // Mon=0 ... Sun=6
  const cells = new Array(leadBlanks).fill(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ key: dateKey(new Date(year, month - 1, day).getTime()), day });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Human duration: "15m", "1h 31m", "59s", "0m". */
function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s === 0) return '0m';
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Clock-style duration: "00:00", "01:15", "1:00:00". */
function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const timelogic = {
  SECONDS_PER_DAY,
  dateKey,
  splitElapsed,
  lastNDaysTotal,
  monthGrid,
  formatDuration,
  formatClock,
};

// Node (tests) and sandboxed renderer (script tag) both load this file
if (typeof module !== 'undefined' && module.exports) {
  module.exports = timelogic;
} else {
  window.timelogic = timelogic;
}

})();
