const router = require('express').Router();
const { User, Seller, Buyer } = require('../models');
const { sign } = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');

// Brute-force mitigation: 20 attempts / minute / IP across the auth surface.
const authLimiter = rateLimit({ windowMs: 60_000, max: 20 });

// POST /api/auth/register  { role: 'Buyer'|'Seller', username, email, password }
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { role = 'Buyer', username, email, password } = req.body || {};
    if (!['Buyer', 'Seller'].includes(role))
      return res.status(400).json({ error: 'role must be Buyer or Seller' });
    if (typeof username !== 'string' || username.trim().length < 3 || username.trim().length > 30)
      return res.status(400).json({ error: 'username must be a string of 3-30 characters' });
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      return res.status(400).json({ error: 'email must be a valid address' });
    if (typeof password !== 'string' || password.length < 8 || password.length > 128)
      return res.status(400).json({ error: 'password must be a string of 8-128 characters' });

    const exists = await User.findOne({ $or: [{ username }, { email }] });
    if (exists) return res.status(409).json({ error: 'username or email taken' });

    const Model = role === 'Seller' ? Seller : Buyer;
    const user = new Model({ username: username.trim(), email: email.trim().toLowerCase(), role });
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