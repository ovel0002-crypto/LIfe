import { DateTime } from "luxon";

export function ms(iso: string): number {
  const t = DateTime.fromISO(iso, { setZone: true }).toMillis();
  if (Number.isNaN(t)) throw new Error(`Invalid ISO datetime: ${iso}`);
  return t;
}

export function localDate(t: number, zone: string): string {
  return DateTime.fromMillis(t, { zone }).toISODate()!;
}

export function endOfLocalDay(t: number, zone: string): number {
  return DateTime.fromMillis(t, { zone }).endOf("day").toMillis();
}

export function startOfLocalDay(t: number, zone: string): number {
  return DateTime.fromMillis(t, { zone }).startOf("day").toMillis();
}

export function formatTime(t: number, zone: string): string {
  return DateTime.fromMillis(t, { zone }).toFormat("h:mma").toLowerCase();
}

export function formatDay(t: number, zone: string, now: number): string {
  const d = DateTime.fromMillis(t, { zone }).startOf("day");
  const n = DateTime.fromMillis(now, { zone }).startOf("day");
  const diff = Math.round(d.diff(n, "days").days);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff === -1) return "yesterday";
  if (diff > 1 && diff < 7) return d.toFormat("ccc");
  return d.toFormat("ccc d LLL");
}

export function fmtMins(m: number): string {
  if (m < 60) return `${Math.round(m)}m`;
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return r ? `${h}h ${r}m` : `${h}h`;
}
