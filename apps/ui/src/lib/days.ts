// Read in UTC, because the engine decides the day in UTC: the screen must not show another one.
const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** `2026-12-22`, or a full instant, as `22 December 2026`. */
export function formatDay(iso: string): string {
  return DAY.format(new Date(iso));
}

/** The clock time of an instant where the reader is. */
export function formatTime(iso: string): string {
  return TIME.format(new Date(iso));
}
