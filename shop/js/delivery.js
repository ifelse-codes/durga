export const FREE_DELIVERY_THRESHOLD = 4000;
export const DELIVERY_FEE = 395;

export function deliveryFee(subtotal) {
  const amount = Number.isFinite(subtotal) ? Math.round(subtotal) : 0;
  if (amount <= 0) return 0;
  if (amount > FREE_DELIVERY_THRESHOLD) return 0;
  return DELIVERY_FEE;
}
