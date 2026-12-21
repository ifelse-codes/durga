// Time, money and count formatting. All times are shown in the viewer's zone.
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const whole = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

const TIME_RE = /^\d{2}:\d{2}$/;

function parseIso(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Local 24-hour clock time, e.g. "14:02". Falls back to the raw string when unreadable. */
export function formatTime(value: string | null | undefined): string {
  if (value && TIME_RE.test(value)) return value;
  const d = parseIso(value);
  if (!d) return value ?? 'Not yet';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Local date and time, e.g. "20 Dec 2026, 14:02". */
export function formatDateTime(value: string | null | undefined): string {
  const d = parseIso(value);
  if (!d) return value ?? 'Not yet';
  return d.toLocaleString([], {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

/** Local date only, e.g. "20 Dec 2026". */
export function formatDate(value: string | null | undefined): string {
  const d = parseIso(value);
  if (!d) return value ?? 'Not yet';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

const cost = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** A small per-handoff cost, keeping up to four decimal places. */
export function formatCost(usd: number): string {
  return cost.format(Number.isFinite(usd) ? usd : 0);
}

export function formatMoney(usd: number): string {
  return money.format(Number.isFinite(usd) ? usd : 0);
}

export function formatCount(n: number): string {
  return whole.format(Number.isFinite(n) ? n : 0);
}

export function formatTokens(n: number): string {
  return Number.isFinite(n) ? compact.format(n) : '0';
}

/** A short duration in seconds, e.g. "1m 20s" or "45s". */
export function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return 'Not yet';
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r}s`;
  return `${m}m ${r}s`;
}

/** A short duration in minutes, e.g. "3m" or "1h 5m". */
export function formatMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) return 'Not yet';
  const m = Math.round(minutes);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/** Elapsed wall time between two instants, as a compact "12m" label. */
export function elapsed(startedAt: string | null | undefined, endedAt: string | null | undefined, now: number = Date.now()): string {
  const start = parseIso(startedAt);
  if (!start) return 'Not yet';
  const end = endedAt ? parseIso(endedAt) : null;
  const endMs = end ? end.getTime() : now;
  const diff = Math.max(0, endMs - start.getTime());
  return formatMinutes(diff / 60000);
}
