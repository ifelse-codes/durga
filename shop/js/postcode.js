const POSTCODE_PATTERN = /^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$/;

export function validatePostcode(value) {
  const postcode = String(value ?? '').trim();
  if (POSTCODE_PATTERN.test(postcode)) {
    return { valid: true, postcode, message: '' };
  }
  return {
    valid: false,
    postcode: '',
    message: 'Enter a valid postcode'
  };
}
