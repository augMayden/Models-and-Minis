/**
 * Sprint 5 — Seller warehouse webhook management.
 *
 * "Somewhat protected and private to each seller": every route requires an
 * authenticated Seller, and every query is scoped to req.user._id, so a
 * seller can only ever see/touch their own registrations. Secrets are never
 * returned after creation.
 */
const express = require('express');
const WarehouseWebhook = require('../models/WarehouseWebhook');
const { WEBHOOK_EVENTS } = WarehouseWebhook;
const { auth, requireRole } = require('../middleware/auth');
const { deliver } = require('../lib/webhooks');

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

module.exports = router;
