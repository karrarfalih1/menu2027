const numberFormat = new Intl.NumberFormat("ar-IQ");

export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

export function formatElapsed(fromMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - fromMs) / 60_000));
  if (minutes < 1) return "الآن";
  if (minutes < 60) return `منذ ${formatNumber(minutes)} د`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `منذ ${formatNumber(hours)} س ${formatNumber(rest)} د` : `منذ ${formatNumber(hours)} س`;
}
