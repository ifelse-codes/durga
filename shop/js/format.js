export function formatMoney(pence) {
  const value = Math.round(Number(pence) || 0);
  const sign = value < 0 ? '-' : '';
  const absolute = Math.abs(value);
  const pounds = Math.floor(absolute / 100);
  const remainder = String(absolute % 100).padStart(2, '0');
  return `${sign}£${pounds}.${remainder}`;
}
