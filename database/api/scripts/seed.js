/**
 * Marketplace database seeder — "Models & Minis" themed.
 *
 *   node scripts/seed.js            # idempotent: ensure demo data exists (no data loss)
 *   node scripts/seed.js --reset    # wipe the database first, then seed fresh
 *
 * Re-running without --reset upserts known records (users by email, listings by
 * seller+name) and skips collections that already have data, so it is safe to
 * run whenever the DB is empty OR partially populated.
 *
 * Demo credentials are stable and depended on by scripts/smoke.js and the README.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const {
  User,
  Seller,
  Admin,
  Buyer,
  Listing,
  Cart,
  Order,
  Payment,
  RefundRequest,
  Notification,
  WarehouseWebhook,
} = require('../src/models');

const RESET = process.argv.includes('--reset');

let created = 0;
let updated = 0;

// Backdate createdAt/updatedAt directly through the raw driver (schema
// timestamps would otherwise keep touching updatedAt).
async function backdate(Model, id, when) {
  await Model.collection.updateOne(
    { _id: id },
    { $set: { createdAt: when, updatedAt: when } }
  );
}

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

// ---------------------------------------------------------------- users
async function upsertUser(Model, { username, email, password, role, extra = {} }) {
  let user = await User.findOne({ email: email.toLowerCase() });
  if (user) {
    updated++;
    return user;
  }
  user = new Model({ username, email, role, accountType: 'Active', ...extra });
  await user.setPassword(password);
  await user.save();
  created++;
  return user;
}

// ------------------------------------------------------------- listings
async function upsertListing(seller, data) {
  let listing = await Listing.findOne({ seller: seller._id, name: data.name });
  if (listing) {
    updated++;
    return listing;
  }
  listing = await Listing.create({ seller: seller._id, ...data });
  created++;
  return listing;
}

// ------------------------------------------------------------- payments
async function upsertPayment(owner, ownerModel, data) {
  let pm = await Payment.findOne({ owner: owner._id, token: data.token });
  if (pm) {
    updated++;
    return pm;
  }
  pm = await Payment.create({ owner: owner._id, ownerModel, ...data });
  created++;
  return pm;
}

// ------------------------------------------------------------------ main
(async () => {
  await connectDB();

  if (RESET) {
    await mongoose.connection.db.dropDatabase();
    console.log('[seed] --reset: database dropped');
  }

  // ---- Admin ----
  const admin = await upsertUser(Admin, {
    username: 'admin',
    email: 'admin@marketplace.test',
    password: 'admin1234',
    role: 'Admin',
    extra: { adminLevel: 3 },
  });

  // ---- Sellers (studio-themed, credentials unchanged) ----
  const seller = await upsertUser(Seller, {
    // hand-painted miniature studio
    username: 'pixelparlor',
    email: 'seller@marketplace.test',
    password: 'seller1234',
    role: 'Seller',
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });
  const seller2 = await upsertUser(Seller, {
    // kits, retro tech & mecha
    username: 'retroelectronics',
    email: 'seller2@marketplace.test',
    password: 'seller1234',
    role: 'Seller',
    extra: { earnings: 0, paymentMethod: 'paypal' },
  });
  const seller3 = await upsertUser(Seller, {
    // terrain, paints & tabletop accessories
    username: 'craftcorner',
    email: 'seller3@marketplace.test',
    password: 'seller1234',
    role: 'Seller',
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });
  const seller4 = await upsertUser(Seller, {
    // 3D-printed miniatures
    username: 'miniforge',
    email: 'seller4@marketplace.test',
    password: 'seller1234',
    role: 'Seller',
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });

  // ---- Buyers ----
  const buyer = await upsertUser(Buyer, {
    username: 'victor',
    email: 'buyer@marketplace.test',
    password: 'buyer1234',
    role: 'Buyer',
    extra: {
      shippingAddresses: [
        { label: 'Home', line1: '123 Elm St', city: 'Starkville', state: 'MS', postalCode: '39759', country: 'US' },
      ],
    },
  });
  const buyer2 = await upsertUser(Buyer, {
    username: 'alex',
    email: 'buyer2@marketplace.test',
    password: 'buyer1234',
    role: 'Buyer',
    extra: {
      shippingAddresses: [
        { label: 'Work', line1: '500 Main Ave', city: 'Jackson', state: 'MS', postalCode: '39201', country: 'US' },
      ],
    },
  });
  const buyer3 = await upsertUser(Buyer, {
    username: 'sam',
    email: 'buyer3@marketplace.test',
    password: 'buyer1234',
    role: 'Buyer',
    extra: {
      shippingAddresses: [
        { label: 'Home', line1: '77 College Dr', city: 'Starkville', state: 'MS', postalCode: '39759', country: 'US' },
      ],
    },
  });

  // ---- Payments ----
  const pm1 = await upsertPayment(buyer, 'Buyer', { methodType: 'card', token: 'tok_demo_123', isDefault: true });
  const pm2 = await upsertPayment(buyer2, 'Buyer', { methodType: 'card', token: 'tok_demo_456', isDefault: true });
  const pm3 = await upsertPayment(buyer3, 'Buyer', { methodType: 'paypal', token: 'tok_demo_789', isDefault: true });
  for (const [b, pm] of [[buyer, pm1], [buyer2, pm2], [buyer3, pm3]]) {
    if (!b.paymentMethods.map(String).includes(String(pm._id))) {
      b.paymentMethods.push(pm._id);
      await b.save();
    }
  }

  // ---- Listings (on-theme: miniatures, kits, terrain, hobby supplies) ----
  const listingDefs = [
    // pixelparlor — hand-painted minis & commissions
    [seller, { name: 'Hand-Painted Space Marine Squad', price: 54.0, stock: 6, theme: 'wargaming', scale: '28mm', description: 'Pro-painted 5-man squad, matte varnish, bases finished.', status: 'Active' }],
    [seller, { name: 'Resin Dragon Wyrmling (Painted)', price: 38.5, stock: 10, theme: 'fantasy', scale: '32mm', description: 'Hand-painted resin dragon, display-ready.', status: 'Active' }],
    [seller, { name: 'Custom Miniature Commission Slot', price: 120.0, stock: 3, theme: 'commission', scale: '28-32mm', description: 'One character model, painted to your palette. 2-week turnaround.', status: 'Active' }],
    [seller, { name: 'Miniature Basing Kit', price: 22.0, stock: 30, theme: 'hobby tools', scale: 'universal', description: 'Cork, tufts, pigments and grits for display bases.', status: 'Active' }],
    [seller, { name: 'Paint-to-Order Knight (Pending)', price: 95.0, stock: 2, theme: 'commission', scale: '32mm', description: 'Awaiting admin approval.', status: 'Pending' }],
    // retroelectronics — mecha kits, trains, retro tech
    [seller2, { name: 'Gundam RX-78-2 EG Kit', price: 14.99, stock: 15, theme: 'mecha', scale: '1/144', description: 'Entry-grade snap-fit kit, no glue needed.', status: 'Active' }],
    [seller2, { name: 'Gundam Unicorn RG', price: 38.0, stock: 7, theme: 'mecha', scale: '1/144', description: 'Real-grade, full psycho-frame.', status: 'Active' }],
    [seller2, { name: 'Vintage Typewriter', price: 89.99, stock: 3, theme: 'vintage', scale: '1:1', description: 'Working 1970s typewriter.', status: 'Active' }],
    [seller2, { name: 'Model Train Locomotive HO', price: 95.0, stock: 4, theme: 'trains', scale: 'HO', description: 'DCC-ready diesel locomotive, smooth runner.', status: 'Active' }],
    [seller2, { name: 'RC Drift Car Body Shell', price: 26.0, stock: 9, theme: 'rc', scale: '1/10', description: 'Unpainted polycarbonate shell + decals.', status: 'Active' }],
    // craftcorner — terrain, paints, dice
    [seller3, { name: 'Painted Village Terrain Set', price: 78.0, stock: 5, theme: 'terrain', scale: '28mm', description: 'Six-tablet village: houses, well, walls. Table-ready.', status: 'Active' }],
    [seller3, { name: 'Deep-Tone Mini Paint Set (12)', price: 29.5, stock: 40, theme: 'paints', scale: '12x12ml', description: 'High-pigment acrylics formulated for miniatures.', status: 'Active' }],
    [seller3, { name: 'Foam Ruins Terrain Pack', price: 34.0, stock: 12, theme: 'terrain', scale: '28mm', description: 'Laser-cut XPS ruins, unassembled.', status: 'Active' }],
    [seller3, { name: 'DND Dice Set - Copper', price: 16.0, stock: 25, theme: 'dice', scale: '7-piece', description: 'Metal copper set with tin.', status: 'Active' }],
    [seller3, { name: 'Acrylic Miniature Display Case', price: 42.0, stock: 6, theme: 'display', scale: '3x3in', description: 'UV-clear case, magnetic base.', status: 'Active' }],
    [seller3, { name: 'Discontinued Dice Set (Misprint)', price: 22.0, stock: 0, theme: 'dice', scale: '7-piece', description: 'Removed from catalog.', status: 'Removed' }],
    // miniforge — 3D-printed minis
    [seller4, { name: '3D-Printed Goblin Warband (10)', price: 24.0, stock: 20, theme: 'fantasy', scale: '28mm', description: 'Resin-printed, uncured-safe, supports removed.', status: 'Active' }],
    [seller4, { name: 'Sci-Fi Crates & Barrels Set', price: 18.0, stock: 35, theme: 'terrain', scale: '28mm', description: '24 scatter pieces for objective markers.', status: 'Active' }],
    [seller4, { name: 'Print-on-Demand Hero (Pending)', price: 30.0, stock: 99, theme: 'commission', scale: '28mm', description: 'Awaiting admin approval.', status: 'Pending' }],
  ];
  const listings = [];
  for (const [s, def] of listingDefs) listings.push(await upsertListing(s, def));

  // index helpers for the order plans below
  const L = Object.fromEntries(listings.map((l) => [l.name, l]));

  // ---- Orders (only if none exist; built via the REAL cart+checkout flow) ----
  const existingOrders = await Order.countDocuments();
  let seededOrders = [];
  if (existingOrders === 0) {
    const plans = [
      // A: delivered ~12 days ago -> pending refund story below
      { account: buyer, items: [[L['Hand-Painted Space Marine Squad'], 1], [L['Deep-Tone Mini Paint Set (12)'], 1]], ageDays: 12, state: 'Delivered', tracking: 'USPS 9400 1108 8156' },
      // B: shipped 4 days ago
      { account: buyer2, items: [[L['Gundam RX-78-2 EG Kit'], 2], [L['Miniature Basing Kit'], 1]], ageDays: 4, state: 'Shipped', tracking: 'UPS 1Z999AA10123456784' },
      // C: processing, 2 days ago
      { account: buyer, items: [[L['DND Dice Set - Copper'], 1]], ageDays: 2, state: 'Processing', tracking: '' },
      // D: open, yesterday (in workshop queue)
      { account: buyer3, items: [[L['Painted Village Terrain Set'], 1], [L['Foam Ruins Terrain Pack'], 1]], ageDays: 1, state: 'Open', tracking: '' },
      // E: delivered 3 weeks ago -> approved refund story below
      { account: buyer2, items: [[L['Resin Dragon Wyrmling (Painted)'], 1]], ageDays: 21, state: 'Delivered', tracking: 'USPS 9400 1108 9002' },
      // F: buyer changed their mind -> cancelled
      { account: buyer3, items: [[L['Model Train Locomotive HO'], 1]], ageDays: 6, state: 'Cancelled', tracking: '' },
    ];
    for (const plan of plans) {
      await Cart.deleteOne({ buyer: plan.account._id });
      for (const [listing, qty] of plan.items) {
        await plan.account.addToCart({ listingId: listing._id, quantity: qty });
      }
      const order = await plan.account.checkout(plan.account.paymentMethods[0]);
      if (plan.state !== 'Open') {
        order.fulfillmentState = plan.state;
        order.shippingInfo = plan.tracking;
        await order.save();
      }
      if (plan.ageDays) await backdate(Order, order._id, daysAgo(plan.ageDays));
      seededOrders.push(order);
      created++;
    }

    // ---- Refund stories (skip if any refunds exist) ----
    const refundCount = await RefundRequest.countDocuments();
    if (refundCount === 0) {
      // pending: broken part on the delivered marine squad (12d old order,
      // refund raised 6 days ago -> inside the 7-day window)
      const oA = seededOrders[0];
      if (oA) {
        const pendingRefund = await RefundRequest.create({
          order: oA._id,
          orderItem: oA.items[0]?._id,
          reason: 'One marine arrived with a broken banner pole.',
        });
        await backdate(RefundRequest, pendingRefund._id, daysAgo(6));
        created++;
      }
      // approved: wrong color scheme on the dragon (raised 18d, approved 17d ago)
      const oE = seededOrders[4];
      if (oE) {
        const approved = await RefundRequest.create({
          order: oE._id,
          orderItem: oE.items[0]?._id,
          reason: 'Dragon painted in the wrong color scheme.',
          status: 'Approved',
          decisionReason: 'Seller mistake — refund approved.',
          decidedAt: daysAgo(17),
        });
        await backdate(RefundRequest, approved._id, daysAgo(18));
        created++;
      }
    }

    // ---- Demo cart for buyer2 (ready for a live checkout on stage) ----
    await Cart.deleteOne({ buyer: buyer2._id });
    await buyer2.addToCart({ listingId: L['Deep-Tone Mini Paint Set (12)']._id, quantity: 2 });
    await buyer2.addToCart({ listingId: L['DND Dice Set - Copper']._id, quantity: 1 });
    created++;
  } else {
    console.log(`[seed] ${existingOrders} order(s) already present — skipping order/cart seeding`);
  }

  // ---- Notifications ----
  const notifCount = await Notification.countDocuments();
  if (notifCount === 0) {
    await Notification.insertMany([
      { recipient: buyer._id, recipientModel: 'Buyer', type: 'order', message: 'Order delivered: Hand-Painted Space Marine Squad.' },
      { recipient: buyer._id, recipientModel: 'Buyer', type: 'return', message: 'Your return request was accepted by the seller.' },
      { recipient: buyer2._id, recipientModel: 'Buyer', type: 'order', message: 'Your Gundam kits have shipped (UPS 1Z999AA10123456784).' },
      { recipient: buyer3._id, recipientModel: 'Buyer', type: 'order', message: 'Order placed: Painted Village Terrain Set.' },
      { recipient: seller._id, recipientModel: 'Seller', type: 'order', message: 'New order: Space Marine Squad x1 (warehouse webhook will fire).' },
      { recipient: seller._id, recipientModel: 'Seller', type: 'return', message: 'Return requested: broken banner pole.' },
      { recipient: admin._id, recipientModel: 'Admin', type: 'listing', message: '2 listings pending approval (Paint-to-Order Knight, Print-on-Demand Hero).' },
    ]);
    created += 7;
  }

  // ---- Webhook registrations (INACTIVE so live checkouts never fire at a
  //      dead URL; the demo team can activate or create fresh ones on stage) ----
  const hookCount = await WarehouseWebhook.countDocuments();
  if (hookCount === 0) {
    await WarehouseWebhook.create([
      {
        seller: seller._id,
        name: 'pixelparlor-warehouse (demo)',
        url: 'http://127.0.0.1:9999/hook',
        events: ['order.placed', 'order.fulfilled', 'refund.requested'],
        active: false,
      },
      {
        seller: seller2._id,
        name: 'retroelectronics-fulfillment (demo)',
        url: 'http://127.0.0.1:9999/hook',
        events: ['order.placed', 'order.fulfilled'],
        active: false,
      },
    ]);
    created += 2;
  }

  // ---- summary ----
  const counts = {
    users: await User.countDocuments(),
    listings: await Listing.countDocuments(),
    orders: await Order.countDocuments(),
    carts: await Cart.countDocuments(),
    payments: await Payment.countDocuments(),
    refundRequests: await RefundRequest.countDocuments(),
    notifications: await Notification.countDocuments(),
    webhooks: await WarehouseWebhook.countDocuments(),
  };

  console.log('\n[seed] done');
  console.log(`  created: ${created}, updated/skipped: ${updated}`);
  console.log('  current counts:', JSON.stringify(counts));
  console.log('\n  demo accounts:');
  console.log('    admin     admin@marketplace.test     / admin1234');
  console.log('    seller    seller@marketplace.test    / seller1234  (pixelparlor — painted minis)');
  console.log('    seller2   seller2@marketplace.test   / seller1234  (retroelectronics — kits & trains)');
  console.log('    seller3   seller3@marketplace.test   / seller1234  (craftcorner — terrain & paints)');
  console.log('    seller4   seller4@marketplace.test   / seller1234  (miniforge — 3D-printed)');
  console.log('    buyer     buyer@marketplace.test     / buyer1234   (victor)');
  console.log('    buyer2    buyer2@marketplace.test    / buyer1234   (alex — has a ready demo cart)');
  console.log('    buyer3    buyer3@marketplace.test    / buyer1234   (sam)');

  await mongoose.disconnect();
})().catch((e) => {
  console.error('[seed] failed:', e);
  process.exit(1);
});
