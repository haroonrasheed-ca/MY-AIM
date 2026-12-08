/**
 * time.js — PKT (Asia/Karachi) date/time helpers. Never uses the device timezone.
 * Logical day rolls over at 3:00 AM PKT.
 * Exports: TZ, ROLLOVER_HOUR, EVENING_CTA_MINUTES, pktParts, getLogicalDate, isValidDate,
 *   addDays, daysBetween, daysUntil, pktMinutes, isEveningMode, nowIso, clampToNow, lastNDates,
 *   formatDayLabel, dayOfMonth, minutesToHM, timeToMinutes, minutesToTime, formatClock12, formatPktClock
 */

export const TZ = 'Asia/Karachi';
export const ROLLOVER_HOUR = 3;
export const EVENING_CTA_MINUTES = 20 * 60 + 30; // 8:30 PM PKT

let partsFormatter = null;
function getPartsFormatter() {
  if (!partsFormatter) {
    partsFormatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
  }
  return partsFormatter;
}

/** PKT wall-clock parts for an instant. */
export function pktParts(date = new Date()) {
  const o = {};
  for (const p of getPartsFormatter().formatToParts(date)) {
    if (p.type !== 'literal') o[p.type] = p.value;
  }
  return { y: o.year, m: o.month, d: o.day, h: Number(o.hour) % 24, min: Number(o.minute), s: Number(o.second) };
}

/** "yyyy-MM-dd" of the logical day (rolls over at 03:00 PKT). Mirrors logicalDate_() in Code.gs. */
export function getLogicalDate(now = new Date()) {
  const p = pktParts(new Date(now.getTime() - ROLLOVER_HOUR * 3600 * 1000));
  return `${p.y}-${p.m}-${p.d}`;
}

export function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a, b) {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

export function daysUntil(dateStr, today = getLogicalDate()) {
  return daysBetween(today, dateStr);
}

/** Minutes since PKT midnight. */
export function pktMinutes(now = new Date()) {
  const p = pktParts(now);
  return p.h * 60 + p.min;
}

/** True from 8:30 PM until the 3 AM rollover (late-night audit still belongs to the same logical day). */
export function isEveningMode(now = new Date()) {
  const m = pktMinutes(now);
  return m >= EVENING_CTA_MINUTES || m < ROLLOVER_HOUR * 60;
}

export function nowIso() {
  return new Date().toISOString();
}

/** Future timestamps are clamped to now (wrong phone clock protection). */
export function clampToNow(iso, nowMs = Date.now()) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms) || ms > nowMs) return new Date(nowMs).toISOString();
  return new Date(ms).toISOString();
}

/** n consecutive dates ending at `end` (inclusive), oldest first. */
export function lastNDates(end, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDays(end, -i));
  return out;
}

let dayFormatter = null;
/** "Mon, 12 Jan" for a yyyy-MM-dd string. */
export function formatDayLabel(dateStr) {
  if (!isValidDate(dateStr)) return String(dateStr || '');
  if (!dayFormatter) {
    dayFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  return dayFormatter.format(new Date(Date.UTC(y, m - 1, d, 12)));
}

export function dayOfMonth(dateStr) {
  return Number(dateStr.slice(8, 10));
}

/** 95 -> "1h 35m" */
export function minutesToHM(min) {
  const total = Math.max(0, Math.round(Number(min) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}m`;
  if (!m) return `${h}h`;
  return `${h}h ${m}m`;
}

/** "06:30" -> 390 (null if invalid) */
export function timeToMinutes(t) {
  const m = /^(\d{2}):(\d{2})$/.exec(t || '');
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

export function minutesToTime(min) {
  const t = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** "18:05" -> "6:05 PM" */
export function formatClock12(t) {
  const mins = timeToMinutes(t);
  if (mins === null) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

let clockFormatter = null;
/** PKT clock for a timestamp (ms), e.g. "9:41 PM". */
export function formatPktClock(ms) {
  if (!clockFormatter) {
    clockFormatter = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
  }
  return clockFormatter.format(new Date(ms));
}
