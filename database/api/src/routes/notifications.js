const express = require('express');
const { Notification } = require('../models');
const { auth } = require('../middleware/auth');

const router = express.Router();

// Every route here operates on the authenticated user's own notifications.
// recipientModel mirrors the user's discriminator role so the polymorphic
// refPath stays consistent with how orders.js / User.js create notices.
// Multi-role: notifications are addressed to the user document directly
// (single users collection), so refPath is always 'User'.
function recipientFilter(user) {
  return {
    recipient: user._id,
    recipientModel: 'User',
  };
}

// GET /api/notifications          -> newest first
// GET /api/notifications?unread=true -> only unread
router.get('/', auth, async (req, res, next) => {
  try {
    const filter = recipientFilter(req.user);
    if (req.query.unread === 'true') filter.read = false;

    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(100).lean(),
      Notification.countDocuments({ ...recipientFilter(req.user), read: false }),
    ]);

    res.json({ notifications, unreadCount });
  } catch (e) {
    next(e);
  }
});

// PATCH /api/notifications/:id/read  -> mark one as read (own only)
router.patch('/:id/read', auth, async (req, res, next) => {
  try {
    const filter = { _id: req.params.id, ...recipientFilter(req.user) };
    const updated = await Notification.findOneAndUpdate(
      filter,
      { read: true },
      { new: true }
    ).lean();

    if (!updated) return res.status(404).json({ error: 'Notification not found' });
    res.json(updated);
  } catch (e) {
    // Malformed ObjectIds would throw a CastError -> treat as 404, not 500
    if (e.name === 'CastError') return res.status(404).json({ error: 'Notification not found' });
    next(e);
  }
});

// PATCH /api/notifications/read-all  -> mark all of mine as read
router.patch('/read-all', auth, async (req, res, next) => {
  try {
    const result = await Notification.updateMany(recipientFilter(req.user), { read: true });
    res.json({ modified: result.modifiedCount });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
