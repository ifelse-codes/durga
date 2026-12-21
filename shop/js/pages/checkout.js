import { getBasket, clearBasket } from '../basket.js';
import { getProduct } from '../products.js';
import { applyDiscount, discountAmount } from '../discount.js';
import { deliveryFee } from '../delivery.js';
import { validatePostcode } from '../postcode.js';
import { formatMoney } from '../format.js';
import { initPageChrome, updateBasketCount } from './common.js';

const form = document.querySelector('#checkout-form');
const emptyNotice = document.querySelector('#checkout-empty');
const nameInput = document.querySelector('#name');
const emailInput = document.querySelector('#email');
const addressInput = document.querySelector('#address');
const postcodeInput = document.querySelector('[data-testid="postcode-input"]');
const postcodeMessage = document.querySelector('[data-testid="postcode-message"]');
const confirmation = document.querySelector('[data-testid="order-confirmation"]');
const confirmationLead = document.querySelector('#confirmation-lead');
const confirmationAddress = document.querySelector('#confirmation-address');
const confirmationTotal = document.querySelector('#confirmation-total');

function setFieldMessage(element, text) {
  if (!element) return;
  element.textContent = text;
  element.classList.toggle('is-error', Boolean(text));
}

function checkField(input, messageElement, valid, message) {
  setFieldMessage(messageElement, valid ? '' : message);
  input.setAttribute('aria-invalid', valid ? 'false' : 'true');
  return valid;
}

function checkPostcode() {
  const result = validatePostcode(postcodeInput.value);
  setFieldMessage(postcodeMessage, result.valid ? '' : result.message);
  postcodeInput.setAttribute('aria-invalid', result.valid ? 'false' : 'true');
  return result;
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function calculateTotal() {
  const basket = getBasket();
  const subtotal = basket.items.reduce((sum, item) => {
    const product = getProduct(item.productId);
    return product ? sum + product.price * item.quantity : sum;
  }, 0);

  let percent = 0;
  if (basket.discountCode) {
    const applied = applyDiscount(basket.discountCode);
    if (applied.valid) percent = applied.percent;
  }

  const discount = discountAmount(subtotal, percent);
  return subtotal - discount + deliveryFee(subtotal - discount);
}

if (postcodeInput) {
  postcodeInput.addEventListener('blur', () => {
    if (postcodeInput.value.trim() !== '') checkPostcode();
  });
  postcodeInput.addEventListener('input', () => {
    const value = postcodeInput.value.trim();
    if (value === '') {
      setFieldMessage(postcodeMessage, '');
      postcodeInput.setAttribute('aria-invalid', 'false');
    } else if (postcodeMessage.textContent !== '' || value.length >= 5) {
      checkPostcode();
    }
  });
}

if (form && getBasket().items.length === 0) {
  form.hidden = true;
  emptyNotice.hidden = false;
}

if (form) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const nameValid = checkField(
      nameInput,
      document.querySelector('#name-error'),
      nameInput.value.trim().length > 0,
      'Enter your name'
    );
    const emailValid = checkField(
      emailInput,
      document.querySelector('#email-error'),
      isEmail(emailInput.value),
      'Enter a valid email address'
    );
    const addressValid = checkField(
      addressInput,
      document.querySelector('#address-error'),
      addressInput.value.trim().length > 0,
      'Enter your address'
    );
    const postcodeResult = checkPostcode();

    if (!nameValid || !emailValid || !addressValid || !postcodeResult.valid) {
      const firstInvalid = [!nameValid && nameInput, !emailValid && emailInput, !addressValid && addressInput]
        .find(Boolean);
      if (firstInvalid) firstInvalid.focus();
      else postcodeInput.focus();
      return;
    }

    const total = calculateTotal();
    const reference = `FP-${Math.floor(100000 + Math.random() * 900000)}`;

    confirmationLead.textContent = `Thank you, ${nameInput.value.trim()}. Your order reference is ${reference}.`;
    confirmationAddress.textContent = `Delivery address: ${addressInput.value.trim()}, ${postcodeResult.postcode}.`;
    confirmationTotal.textContent = `Order total: ${formatMoney(total)}.`;

    form.hidden = true;
    confirmation.hidden = false;
    clearBasket();
    updateBasketCount();
    confirmation.focus();
  });
}

initPageChrome();
