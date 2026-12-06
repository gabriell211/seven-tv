'use strict';
const fs = require('node:fs');
const API = 'https://api.checkout.infinitepay.io';
const HOSTS = new Set(['checkout.infinitepay.io', 'checkout.infinitepay.com.br']);
const PLANS = Object.freeze({
  monthly: Object.freeze({ amount: 2500, months: 1, description: 'Seven TV - 1 mês' }),
  semiannual: Object.freeze({ amount: 13000, months: 6, description: 'Seven TV - 6 meses' }),
  annual: Object.freeze({ amount: 24000, months: 12, description: 'Seven TV - 12 meses' }),
});

function requiredText(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 255) throw new Error('Invalid ' + field);
  return value.trim();
}
function planFor(code) {
  if (!Object.hasOwn(PLANS, code)) throw new Error('Invalid plan');
  return PLANS[code];
}
function paymentCredentials(env = process.env, readFile = fs.readFileSync) {
  if (!env.INFINITEPAY_API_KEY_FILE) throw new Error('Payment credentials not available');
  const apiKey = requiredText(readFile(env.INFINITEPAY_API_KEY_FILE, 'utf8'), 'API key');
  if (apiKey.length < 16) throw new Error('Payment credentials missing');
  return { apiKey, handle: normalizeHandle(env.INFINITEPAY_HANDLE), siteUrl: env.SEVEN_TV_SITE_URL, billingSiteUrl: env.SEVEN_TV_BILLING_SITE_URL || env.SEVEN_TV_SITE_URL };
}
function normalizeHandle(handle) {
  return requiredText(requiredText(handle, 'handle').replace(/^\$/, ''), 'handle');
}
function orderRef(id) {
  if (typeof id !== 'string' || !/^seventv_[a-f0-9]{32}$/.test(id)) throw new Error('Invalid Seven TV order reference');
  return id;
}
function httpsOrigin(value) {
  const origin = new URL(requiredText(value, 'site URL'));
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || origin.port) {
    throw new Error('Invalid site URL');
  }
  return origin.origin;
}
function checkoutPayload({ handle, orderId, plan, siteUrl, billingSiteUrl = siteUrl }, now = Date.now()) {
  const selected = planFor(plan);
  const origin = httpsOrigin(siteUrl);
  const billing = httpsOrigin(billingSiteUrl);
  return {
    handle: normalizeHandle(handle), order_nsu: orderRef(orderId),
    items: [{ quantity: 1, price: selected.amount, description: selected.description }],
    options: { single_payment: true, valid_until: new Date(now + 30 * 60_000).toISOString() },
    redirect_url: billing + '/pagamento-retorno',
    webhook_url: origin + '/api/infinitepay-webhook',
  };
}
async function postJson(path, body, { fetchImpl = fetch, apiKey } = {}) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('Payment API key is required');
  const response = await fetchImpl(API + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  if (!response.ok) {
    if (path === '/links' && response.status >= 400 && response.status < 500) {
      const failure = await response.json().catch(() => null);
      if (failure?.error === 'external_checkout_not_enabled') {
        const error = new Error('Integrated checkout is disabled by payment provider');
        error.code = 'CHECKOUT_INTEGRATION_DISABLED';
        throw error;
      }
    }
    throw new Error('Payment provider unavailable');
  }
  return response.json();
}
async function createCheckout(input, options) {
  const result = await postJson('/links', checkoutPayload(input), options);
  const url = new URL(result.url);
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname) || url.port || url.username || url.password) throw new Error('Invalid checkout URL');
  return url.href;
}
async function verifyPayment({ handle, orderId, transactionId, slug, plan }, options) {
  const selected = planFor(plan);
  const result = await postJson('/payment_check', {
    handle: normalizeHandle(handle), order_nsu: orderRef(orderId),
    transaction_nsu: requiredText(transactionId, 'transaction'),
    slug: requiredText(slug, 'invoice'),
  }, options);
  return result.success === true && result.paid === true && result.amount === selected.amount;
}
module.exports = { PLANS, planFor, paymentCredentials, checkoutPayload, createCheckout, verifyPayment };
