// One-time migration: single-role discriminator users -> multi-role `roles` array.
// Idempotent: users that already have a `roles` array are skipped, so this is
// safe to re-run. Legacy `role` values are preserved on the document (harmless)
// until a later cleanup, and auth middleware also migrates lazily on read.
//
// Usage: node scripts/migrate-roles.js  (MONGO_URI from .env or env)

require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');

(async () => {
  await connectDB();
  const col = mongoose.connection.collection('users');

  const legacy = await col
    .find({ roles: { $exists: false }, role: { $in: ['Buyer', 'Seller', 'Admin'] } })
    .toArray();

  console.log(`[migrate] found ${legacy.length} legacy single-role user(s)`);
  for (const u of legacy) {
    await col.updateOne({ _id: u._id }, { $set: { roles: [u.role] } });
    console.log(`[migrate] ${u.username}: ${u.role} -> [${u.role}]`);
  }

  // Any stragglers with neither field get Buyer (the old API default).
  const empty = await col.find({ roles: { $exists: false }, role: { $exists: false } }).toArray();
  for (const u of empty) {
    await col.updateOne({ _id: u._id }, { $set: { roles: ['Buyer'] } });
    console.log(`[migrate] ${u.username}: (none) -> [Buyer] (legacy default)`);
  }

  console.log('[migrate] done');
  await mongoose.disconnect();
})().catch((e) => {
  console.error('[migrate] failed:', e);
  process.exit(1);
});
