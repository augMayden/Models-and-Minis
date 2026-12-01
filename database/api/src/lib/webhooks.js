/**
 * Sprint 5 — outbound webhook delivery for Seller warehousing services.
 *
 * When order lifecycle events happen, every matching active webhook gets an
 * HMAC-signed POST. Deliveries are best-effort: a slow or failing receiver
 * never breaks the API request that triggered the event, and the last
 * attempt's HTTP status is recorded on the webhook document.
 *
 * Signature scheme (mirrors common industry practice):
 *   X-Mm-Timestamp  unix ms when the payload was signed
 *   X-Mm-Signature  hex HMAC-SHA256( secret, `${timestamp}.${rawBody}` )
 * Receivers recompute the HMAC over the exact raw body to authenticate.
 *
 * Privacy: the order payload is filtered per recipient — a seller only
 * receives the items they own plus the shared order header.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');

const WEBHOOK_EVENTS = ['order.placed', 'order.fulfilled', 'refund.requested'];
const DELIVERY_TIMEOUT_MS = 5000;

function sign(secret, timestamp, rawBody) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
}

function orderPayload(order, sellerId) {
  const items = (order.items || [])
    .filter((i) => String(i.seller) === String(sellerId))
    .map((i) => ({
      listingId: i.listing,
      itemId: i._id,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    }));
  return {
    orderId: order._id,
    fulfillmentState: order.fulfillmentState,
    total: order.total,
    createdAt: order.createdAt,
    items,
  };
}

async function deliver(webhook, event, data) {
  const timestamp = Date.now();
  const rawBody = JSON.stringify({
    event,
    sentAt: new Date(timestamp).toISOString(),
    data,
  });
  const signature = sign(webhook.secret, timestamp, rawBody);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
  let status = 0;
  try {
    const res = await fetch(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mm-Event': event,
        'X-Mm-Timestamp': String(timestamp),
        'X-Mm-Signature': signature,
      },
      body: rawBody,
      signal: controller.signal,
    });
    status = res.status;
  } catch {
    status = 0; // network error / timeout / aborted
  } finally {
    clearTimeout(timer);
  }

  // Record the attempt without blocking the caller.
  mongoose
    .model('WarehouseWebhook')
    .findByIdAndUpdate(webhook._id, { lastStatus: status, lastAttemptAt: new Date() })
    .catch(() => {});
  return status;
}

async function activeWebhooksFor(event, sellerIds) {
  return mongoose
    .model('WarehouseWebhook')
    .find({ seller: { $in: sellerIds }, events: event, active: true })
    .select('+secret')
    .lean();
}

/**
 * Fire an order lifecycle event to every involved seller's matching
 * webhooks. Never throws; safe to call without awaiting from routes.
 */
async function fireOrderEvent(event, order) {
  try {
    const sellerIds = [
      ...new Set((order.items || []).map((i) => String(i.seller)).filter(Boolean)),
    ];
    if (!sellerIds.length) return;
    const hooks = await activeWebhooksFor(event, sellerIds);
    await Promise.allSettled(
      hooks.map((h) => deliver(h, event, orderPayload(order, h.seller)))
    );
  } catch (e) {
    console.error(`[webhooks] ${event} dispatch failed:`, e.message);
  }
}

const REPLAY_WINDOW_MS = 5 * 60 * 1000;

/**
 * Verify an inbound delivery signature (timing-safe).
 * Returns null when valid, otherwise a string reason for rejection.
 */
function verifySignature(secret, timestampHeader, signatureHeader, rawBody, now = Date.now()) {
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts)) return 'missing or malformed timestamp';
  if (Math.abs(now - ts) > REPLAY_WINDOW_MS) return 'timestamp outside replay window';
  if (typeof signatureHeader !== 'string' || !signatureHeader) return 'missing signature';
  const expected = sign(secret, ts, rawBody);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHeader, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return 'signature mismatch';
  return null;
}

/** Fire refund.requested — payload carries the buyer's reason. */
async function fireRefundEvent(order, refund) {
  try {
    const sellerIds = [
      ...new Set((order.items || []).map((i) => String(i.seller)).filter(Boolean)),
    ];
    if (!sellerIds.length) return;
    const hooks = await activeWebhooksFor('refund.requested', sellerIds);
    const data = {
      orderId: order._id,
      refundId: refund?._id,
      reason: refund?.reason || '',
      total: order.total,
    };
    await Promise.allSettled(hooks.map((h) => deliver(h, 'refund.requested', data)));
  } catch (e) {
    console.error('[webhooks] refund.requested dispatch failed:', e.message);
  }
}

module.exports = {
  WEBHOOK_EVENTS,
  sign,
  verifySignature,
  deliver,
  fireOrderEvent,
  fireRefundEvent,
  REPLAY_WINDOW_MS,
};
