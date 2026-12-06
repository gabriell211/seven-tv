'use strict';
const { randomUUID } = require('node:crypto');
const provider = require('./infinitepay.cjs');

// Repository contract: insert must persist a unique order id before provider calls;
// recordVerifiedPayment must atomically enforce UNIQUE transactionId, order ownership,
// and a single paid transition. It must not provision or charge Sigma directly.
// Authentication and request throttling belong to the eventual HTTP application.
function createPaymentService({ orders, credentials, fetchImpl = fetch }) {
  if (!orders || typeof orders.insert !== 'function' || typeof orders.find !== 'function' ||
      typeof orders.recordVerifiedPayment !== 'function') throw new Error('Payment repository required');
  if (!credentials || !credentials.apiKey || !credentials.handle || !credentials.siteUrl) throw new Error('Payment credentials required');
  const options = { apiKey: credentials.apiKey, fetchImpl };
  return {
    async checkout({ accountId, plan }) {
      if (typeof accountId !== 'string' || !accountId.trim()) throw new Error('Authenticated account required');
      const selected = provider.planFor(plan);
      const orderId = 'seventv_' + randomUUID().replace(/-/g, '');
      await orders.insert({ id: orderId, accountId, plan, amount: selected.amount, status: 'pending' });
      // On failure, keep the order for reconciliation. Never retry automatically.
      const url = await provider.createCheckout({ handle: credentials.handle, orderId, plan, siteUrl: credentials.siteUrl, billingSiteUrl: credentials.billingSiteUrl }, options);
      return { orderId, url };
    },
    async reconcile({ orderId, transactionId, slug }) {
      if (typeof orderId !== 'string' || !/^seventv_[a-f0-9]{32}$/.test(orderId)) return { verified: false };
      const order = await orders.find(orderId);
      if (!order || order.id !== orderId || !['pending', 'paid'].includes(order.status)) return { verified: false };
      if (order.amount !== provider.planFor(order.plan).amount) return { verified: false };
      // A webhook or redirect is only a notification, never evidence of payment.
      const verified = await provider.verifyPayment({ handle: credentials.handle, orderId, transactionId, slug, plan: order.plan }, options);
      if (!verified) return { verified: false };
      // Store must enforce transaction uniqueness and idempotency in one transaction.
      return { verified: await orders.recordVerifiedPayment({ orderId, transactionId, slug, expectedAmount: order.amount }) === true };
    },
  };
}
module.exports = { createPaymentService };
