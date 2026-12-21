const CODES = {
  FERN10: 10
};

export function applyDiscount(code) {
  const value = String(code ?? '');
  const percent = Object.prototype.hasOwnProperty.call(CODES, value) ? CODES[value] : 0;
  if (percent > 0) {
    return {
      valid: true,
      code: value,
      percent,
      message: `${value} applied: ${percent}% off.`
    };
  }
  return {
    valid: false,
    code: null,
    percent: 0,
    message: 'Enter a valid discount code.'
  };
}

export function discountAmount(subtotal, percent) {
  const safeSubtotal = Number.isFinite(subtotal) ? Math.max(0, Math.round(subtotal)) : 0;
  const safePercent = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  return Math.round((safeSubtotal * safePercent) / 100);
}
