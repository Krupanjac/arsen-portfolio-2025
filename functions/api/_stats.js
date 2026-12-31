// Shared by visit.js (writes) and stats.js (reads).

/** The day in Belgrade, `back` days ago, as YYYY-MM-DD. */
export function day(back = 0) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Belgrade' });
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - back);
  return date.toISOString().slice(0, 10);
}
