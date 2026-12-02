/**
 * Sprint 5 — Seller warehouse webhook registration.
 *
 * Each Seller may register private endpoints that receive signed deliveries
 * when order lifecycle events happen (see src/lib/webhooks.js). The secret
 * used to HMAC-sign outbound payloads is generated server side, shown
 * exactly once at creation, and never serialized again.
 */
const mongoose = require('mongoose');
const crypto = require('crypto');

const WEBHOOK_EVENTS = ['order.placed', 'order.fulfilled', 'refund.requested'];

const warehouseWebhookSchema = new mongoose.Schema(
  {
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Seller',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    url: { type: String, required: true, trim: true },
    events: { type: [String], enum: WEBHOOK_EVENTS, default: WEBHOOK_EVENTS },
    secret: {
      type: String,
      required: true,
      default: () => crypto.randomBytes(24).toString('hex'),
      select: false,
    },
    active: { type: Boolean, default: true },
    // Diagnostics from the most recent delivery attempt (0 = network error)
    lastStatus: { type: Number, default: null },
    lastAttemptAt: { type: Date, default: null },
  },
  { timestamps: true }
);

warehouseWebhookSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.secret;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('WarehouseWebhook', warehouseWebhookSchema);
module.exports.WEBHOOK_EVENTS = WEBHOOK_EVENTS;
