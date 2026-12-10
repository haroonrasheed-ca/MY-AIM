/**
 * Time helpers. Everything is computed in Asia/Karachi, never the device timezone.
 * Exports: TZ, setClockOffset, now, nowIso, getPktParts, getLogicalDate, addDays,
 * diffDays, isDateStr, isEveningTime, formatDateLabel, formatShortDay,
 * formatMinutes, formatClock.
 */
export const TZ = 'Asia/Karachi';
const ROLLOVER = 23 * 60; // minutes after midnight PKT when a new day starts (23:00)
const EVENING_START = 20 * 60 + 30;

let offsetMs = 0;

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

/** Correction for a wrong phone clock, learned from the server. */
export function setClockOffset(ms) {
  offsetMs = Number.isFinite(ms) ? ms : 0;
}

export function now() {
  return new Date(Date.now() + offsetMs);
}

export function nowIso() {
  return now().toISOString();
}

export function getPktParts(date = now()) {
  const out = {};
  for (const part of partsFormat.formatToParts(date)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  out.hour %= 24;
  return out;
}

/** The day rolls over at 23:00 PKT: from 11 PM the Plan tab already belongs to tomorrow. */
export function getLogicalDate(date = now()) {
  const p = getPktParts(new Date(date.getTime() + (1440 - ROLLOVER) * 60000));
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function toUtc(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(dateStr, n) {
  return new Date(toUtc(dateStr) + n * 86400000).toISOString().slice(0, 10);
}

export function diffDays(from, to) {
  return Math.round((toUtc(to) - toUtc(from)) / 86400000);
}

export function isDateStr(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
}

/** True from 20:30 PKT until the 23:00 rollover. */
export function isEveningTime(date = now()) {
  const { hour, minute } = getPktParts(date);
  const minutes = hour * 60 + minute;
  return minutes >= EVENING_START && minutes < ROLLOVER;
}

const labelFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const shortFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'narrow' });

export function formatDateLabel(dateStr) {
  return labelFormat.format(new Date(toUtc(dateStr)));
}

export function formatShortDay(dateStr) {
  return shortFormat.format(new Date(toUtc(dateStr)));
}

export function formatMinutes(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** "05:30" -> "5:30 AM" */
export function formatClock(hhmm) {
  if (!hhmm) return '—';
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
