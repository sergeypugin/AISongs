export function formatTime(value: number): string {
  const s = Math.max(0, Math.ceil(value));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
