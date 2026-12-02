const router = require('express').Router();
const { User, Seller, Buyer } = require('../models');
const { sign } = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');

// Brute-force mitigation: 20 attempts / minute / IP across the auth surface.
const authLimiter = rateLimit({ windowMs: 60_000, max: 20 });

// POST /api/auth/register  { roles: ['Buyer','Seller'] }  (or legacy role: 'Buyer')
// Multi-role: a new account may hold any combination of Buyer and Seller.
// Admin is never self-registered — grant it out-of-band via the DB/admin tools.
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { role, roles: rolesRaw, username, email, password } = req.body || {};
    // Accept the modern array and the legacy single string.
    const roles = Array.isArray(rolesRaw) ? rolesRaw.map(String) : role ? [String(role)] : [];
    if (roles.length === 0)
      return res.status(400).json({ error: 'select at least one role (Buyer and/or Seller)' });
    if (roles.some((r) => !['Buyer', 'Seller'].includes(r)))
      return res.status(400).json({ error: 'roles must only contain Buyer and/or Seller' });
    if (new Set(roles).size !== roles.length)
      return res.status(400).json({ error: 'duplicate roles in request' });
    if (typeof username !== 'string' || username.trim().length < 3 || username.trim().length > 30)
      return res.status(400).json({ error: 'username must be a string of 3-30 characters' });
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      return res.status(400).json({ error: 'email must be a valid address' });
    if (typeof password !== 'string' || password.length < 8 || password.length > 128)
      return res.status(400).json({ error: 'password must be a string of 8-128 characters' });

    const exists = await User.findOne({ $or: [{ username }, { email }] });
    if (exists) return res.status(409).json({ error: 'username or email taken' });

    const user = new User({
      username: username.trim(),
      email: email.trim().toLowerCase(),
      roles,
    });
    await user.setPassword(password);
    await user.save();
    res.status(201).json({ token: sign(user), user });
  } catch (e) {
    next(e);
  }
});

// POST /api/auth/login  { identifier, password }
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { identifier, email, username, password } = req.body || {};
    const id = identifier || email || username;
    if (!id || typeof password !== 'string' || !password)
      return res.status(400).json({ error: 'identifier and password required' });
    if (password.length > 128) return res.status(400).json({ error: 'password too long' });
    const user = await User.login(id, password);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    if (user.accountType === 'Banned') return res.status(403).json({ error: 'Account banned' });
    res.json({ token: sign(user), user });
  } catch (e) {
    next(e);
  }
});

// POST /api/auth/forgot-password { email }
router.post('/forgot-password', authLimiter, async (req, res, next) => {
  try {
    await User.resetPassword(req.body.email);
    res.json({ ok: true }); // never reveal whether email exists
  } catch (e) {
    next(e);
  }
});

module.exports = router;