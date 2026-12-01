/**
 * Sprint 5 — Seller warehouse webhook management.
 *
 * "Somewhat protected and private to each seller": every route requires an
 * authenticated Seller, and every query is scoped to req.user._id, so a
 * seller can only ever see/touch their own registrations. Secrets are never
 * returned after creation.
 */
const express = require('express');
const mongoose = require('mongoose');
const WarehouseWebhook = require('../models/WarehouseWebhook');
const { WEBHOOK_EVENTS } = WarehouseWebhook;
const { auth, requireRole } = require('../middleware/auth');
const { deliver, verifySignature, fireOrderEvent } = require('../lib/webhooks');
const rateLimit = require('../middleware/rateLimit');

// Inbound warehouse deliveries are HMAC-verified; the limiter just keeps
// unauthenticated garbage from burning CPU on signature checks.
const inboundLimiter = rateLimit({ windowMs: 60_000, max: 60 });

const router = express.Router();

const HTTP_URL_RE = /^https?:\/\/[^\s]+$/i;

// POST /api/webhooks  { name, url, events? }  -> returns secret ONCE
router.post('/', auth, requireRole('Seller'), async (req, res, next) => {
  try {
    const { name, url, events } = req.body || {};
    if (typeof name !== 'string' || !name.trim())
      return res.status(400).json({ error: 'name is required' });
    if (typeof url !== 'string' || !HTTP_URL_RE.test(url.trim()))
      return res.status(400).json({ error: 'url must be a valid http(s) URL' });
    let evts = WEBHOOK_EVENTS;
    if (events !== undefined) {
      if (!Array.isArray(events) || !events.length || events.some((e) => !WEBHOOK_EVENTS.includes(e)))
        return res.status(400).json({ error: `events must be a non-empty subset of ${WEBHOOK_EVENTS.join(', ')}` });
      evts = [...new Set(events)];
    }

    const webhook = await WarehouseWebhook.create({
      seller: req.user._id,
      name: name.trim(),
      url: url.trim(),
      events: evts,
    });

    // One-time secret reveal; never serializable again afterwards.
    const out = webhook.toJSON();
    out.secret = webhook.secret;
    res.status(201).json(out);
  } catch (e) {
    next(e);
  }
});

// GET /api/webhooks  -> my registrations (no secrets)
router.get('/', auth, requireRole('Seller'), async (req, res, next) => {
  try {
    const webhooks = await WarehouseWebhook.find({ seller: req.user._id })
      .sort({ createdAt: -1 })
      .lean();
    res.json(webhooks);
  } catch (e) {
    next(e);
  }
});

// PATCH /api/webhooks/:id  { name?, url?, events?, active? }
router.patch('/:id', auth, requireRole('Seller'), async (req, res, next) => {
  try {
    const { name, url, events, active } = req.body || {};
    const update = {};
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim())
        return res.status(400).json({ error: 'name must be a non-empty string' });
      update.name = name.trim();
    }
    if (url !== undefined) {
      if (typeof url !== 'string' || !HTTP_URL_RE.test(url.trim()))
        return res.status(400).json({ error: 'url must be a valid http(s) URL' });
      update.url = url.trim();
    }
    if (events !== undefined) {
      if (!Array.isArray(events) || !events.length || events.some((e) => !WEBHOOK_EVENTS.includes(e)))
        return res.status(400).json({ error: `events must be a non-empty subset of ${WEBHOOK_EVENTS.join(', ')}` });
      update.events = [...new Set(events)];
    }
    if (active !== undefined) {
      if (typeof active !== 'boolean')
        return res.status(400).json({ error: 'active must be a boolean' });
      update.active = active;
    }
    if (!Object.keys(update).length)
      return res.status(400).json({ error: 'nothing to update' });

    const webhook = await WarehouseWebhook.findOneAndUpdate(
      { _id: req.params.id, seller: req.user._id },
      update,
      { new: true }
    ).lean();
    if (!webhook) return res.status(404).json({ error: 'Webhook not found' });
    res.json(webhook);
  } catch (e) {
    if (e.name === 'CastError') return res.status(404).json({ error: 'Webhook not found' });
    next(e);
  }
});

// DELETE /api/webhooks/:id
router.delete('/:id', auth, requireRole('Seller'), async (req, res, next) => {
  try {
    const deleted = await WarehouseWebhook.findOneAndDelete({
      _id: req.params.id,
      seller: req.user._id,
    }).lean();
    if (!deleted) return res.status(404).json({ error: 'Webhook not found' });
    res.json({ ok: true });
  } catch (e) {
    if (e.name === 'CastError') return res.status(404).json({ error: 'Webhook not found' });
    next(e);
  }
});

// POST /api/webhooks/:id/test  -> fire a sample signed delivery, report status
router.post('/:id/test', auth, requireRole('Seller'), async (req, res, next) => {
  try {
    const webhook = await WarehouseWebhook.findOne({
      _id: req.params.id,
      seller: req.user._id,
    }).select('+secret');
    if (!webhook) return res.status(404).json({ error: 'Webhook not found' });

    const status = await deliver(webhook, 'order.placed', {
      orderId: null,
      test: true,
      message: 'Models & Minis webhook test delivery',
    });
    res.json({ ok: status >= 200 && status < 300, deliveredStatus: status });
  } catch (e) {
    if (e.name === 'CastError') return res.status(404).json({ error: 'Webhook not found' });
    next(e);
  }
});


// ---------------------------------------------------------------------------
// Inbound: seller warehouse service -> marketplace
//
// The seller's warehousing system calls these endpoints with the SAME
// HMAC scheme our outbound deliveries use, proving the caller holds the
// webhook's secret. Raw body is required for signature verification
// (JSON re-serialization is not byte-stable), hence express.raw().
// ---------------------------------------------------------------------------

/**
 * Resolve a webhook registration from inbound credentials:
 * X-Mm-Webhook-Id names the registration; the HMAC proves possession of
 * its secret. Returns { webhook } or { error: status, message }.
 */
async function resolveInboundWebhook(req) {
  const headerId = req.get('X-Mm-Webhook-Id');
  if (!headerId || !mongoose.isValidObjectId(headerId))
    return { error: 401, message: 'Missing or malformed X-Mm-Webhook-Id' };

  const webhook = await WarehouseWebhook.findOne({
    _id: headerId,
    active: true,
  }).select('+secret');
  if (!webhook) return { error: 404, message: 'Webhook not found or inactive' };

  const problem = verifySignature(
    webhook.secret,
    req.get('X-Mm-Timestamp'),
    req.get('X-Mm-Signature'),
    req.rawBody ? req.rawBody.toString('utf8') : ''
  );
  if (problem) return { error: 401, message: `Invalid delivery: ${problem}` };

  return { webhook };
}

// POST /api/webhooks/inbound/stock  { updates: [{ listingId, stock, status? }] }
// Warehouse system reports current stock for the seller's listings.
router.post(
  '/inbound/stock',
  inboundLimiter,
  express.raw({ type: '*/*', limit: '256kb' }),
  async (req, res, next) => {
    try {
      const resolved = await resolveInboundWebhook(req);
      if (resolved.error)
        return res.status(resolved.error).json({ error: resolved.message });

      const sellerId = resolved.webhook.seller;
      let updates;
      try {
        updates = JSON.parse(req.rawBody.toString('utf8')).updates;
      } catch {
        return res.status(400).json({ error: 'Body must be valid JSON' });
      }
      if (!Array.isArray(updates) || !updates.length)
        return res.status(400).json({ error: 'updates must be a non-empty array' });
      if (updates.length > 100)
        return res.status(400).json({ error: 'too many updates (max 100 per call)' });

      const Listing = mongoose.model('Listing');
      const results = [];
      for (const upd of updates) {
        const { listingId, stock, status } = upd || {};
        if (!mongoose.isValidObjectId(listingId)) {
          results.push({ listingId, ok: false, error: 'invalid listingId' });
          continue;
        }
        if (!Number.isInteger(stock) || stock < 0) {
          results.push({ listingId, ok: false, error: 'stock must be a non-negative integer' });
          continue;
        }
        if (status !== undefined && !['Active', 'Removed'].includes(status)) {
          results.push({ listingId, ok: false, error: 'status must be Active or Removed' });
          continue;
        }
        // Seller-scoped: a warehouse can only report on ITS seller's listings.
        const filter = { _id: listingId, seller: sellerId };
        const update = { stock };
        if (status !== undefined) update.status = status;
        const listing = await Listing.findOneAndUpdate(filter, update, { new: true });
        if (!listing) {
          results.push({ listingId, ok: false, error: 'listing not found for this seller' });
          continue;
        }
        results.push({ listingId, ok: true, stock: listing.stock, status: listing.status });
      }

      res.json({ ok: results.every((r) => r.ok), results });
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/webhooks/inbound/shipment  { orderId, shippingInfo, fulfillmentState? }
// Warehouse reports it shipped (or delivered) an order containing the
// seller's items. Only warehouse-meaningful transitions are accepted.
router.post(
  '/inbound/shipment',
  inboundLimiter,
  express.raw({ type: '*/*', limit: '64kb' }),
  async (req, res, next) => {
    try {
      const resolved = await resolveInboundWebhook(req);
      if (resolved.error)
        return res.status(resolved.error).json({ error: resolved.message });

      let body;
      try {
        body = JSON.parse(req.rawBody.toString('utf8'));
      } catch {
        return res.status(400).json({ error: 'Body must be valid JSON' });
      }
      const { orderId, shippingInfo, fulfillmentState = 'Shipped' } = body || {};
      if (!mongoose.isValidObjectId(orderId))
        return res.status(400).json({ error: 'orderId is required' });
      if (!['Shipped', 'Delivered'].includes(fulfillmentState))
        return res.status(400).json({ error: 'fulfillmentState must be Shipped or Delivered' });
      if (shippingInfo !== undefined && typeof shippingInfo !== 'string')
        return res.status(400).json({ error: 'shippingInfo must be a string' });

      // The order must actually contain an item owned by this webhook's
      // seller — otherwise a compromised warehouse could move ANY order.
      const sellerId = resolved.webhook.seller;
      const Order = mongoose.model('Order');
      const ownsItem = await Order.exists({ _id: orderId, 'items.seller': sellerId });
      if (!ownsItem)
        return res.status(403).json({ error: "order does not contain this seller's items" });

      const update = { fulfillmentState };
      if (shippingInfo !== undefined) update.shippingInfo = shippingInfo;
      const order = await Order.findOneAndUpdate(
        { _id: orderId, fulfillmentState: { $in: ['Open', 'Processing', 'Shipped'] } },
        { $set: update },
        { new: true }
      );
      if (!order)
        return res.status(409).json({ error: `order is not in a state that can become ${fulfillmentState}` });

      // Outbound echo so other hooks / the seller see the transition too.
      fireOrderEvent('order.fulfilled', order);

      res.json({
        ok: true,
        orderId: order._id,
        fulfillmentState: order.fulfillmentState,
        shippingInfo: order.shippingInfo,
      });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
