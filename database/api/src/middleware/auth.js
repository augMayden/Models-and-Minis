const jwt = require('jsonwebtoken');
const { User } = require('../models');

function sign(user) {
  // Multi-role: `roles` is the array of granted roles. Legacy single `role`
  // is still included so older API consumers keep working during migration.
  return jwt.sign(
    { sub: user._id.toString(), role: user.roles?.[0], roles: user.roles },
    process.env.JWT_SECRET || 'dev-secret-change-me',
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

async function auth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing token' });
    const payload = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret-change-me');
    const user = await User.findById(payload.sub);
    if (!user) return res.status(401).json({ error: 'Invalid token' });
    // Multi-role migration: accept legacy single-role tokens by migrating on
    // read, so pre-deploy JWTs (7-day expiry) keep working until they rotate.
    if (!Array.isArray(user.roles)) {
      user.roles = user.role ? [user.role] : [];
      await user.save();
    }
    req.user = user;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    const held = Array.isArray(req.user?.roles)
      ? req.user.roles
      : req.user?.role
        ? [req.user.role]
        : [];
    if (!req.user || !roles.some((r) => held.includes(r)))
      return res.status(403).json({ error: 'Forbidden' });
    next();
  };
}

module.exports = { auth, requireRole, sign };