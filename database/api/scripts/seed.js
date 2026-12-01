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

// ------------------------------------------------- demo-readiness ensures
// The Project Demo notes require: 10 sellers with products, 4 buyers with
// purchase history, and a buyer with returns in ALL possible states. These
// ensures run on every seed pass (fresh OR partially populated DBs), so a
// prod/demo database converges to demo-ready without wiping anything.

async function ensureBuyerHasOrder(buyer, itemsSpec, { ageDays = 3, state = 'Delivered', tracking = 'USPS 9400 1108 8000' } = {}) {
  const has = await Order.exists({ buyer: buyer._id });
  if (has) return null;
  await Cart.deleteOne({ buyer: buyer._id });
  for (const [listing, qty] of itemsSpec) {
    await buyer.addToCart({ listingId: listing._id, quantity: qty });
  }
  const order = await buyer.checkout(buyer.paymentMethods[0]);
  if (state !== 'Open') {
    order.fulfillmentState = state;
    order.shippingInfo = tracking;
    await order.save();
  }
  if (ageDays) await backdate(Order, order._id, daysAgo(ageDays));
  created++;
  return order;
}

/**
 * Ensure a RefundRequest with `status` exists somewhere in the DB.
 * Creates a delivered, backdated order (buyer + listing) to anchor it when
 * no eligible order/item is available, so each state always has a realistic
 * timeline: order 5-6d old, refund raised 2d later, decided 1d after that.
 */
const REFUND_DECISIONS = {
  Denied: (r) => { r.status = 'Denied'; r.decisionReason = 'Item matches listing description; buyer ordered the wrong scale.'; r.decidedAt = daysAgo(2); },
  NeedsAdmin: (r) => { r.status = 'NeedsAdmin'; r.decisionReason = 'Escalated: buyer reports dried-out paint, seller disputes.'; r.decidedAt = daysAgo(2); },
};
async function ensureRefundInState(buyer, listing, status, reason, ageDays = 6) {
  const exists = await RefundRequest.exists({ status });
  if (exists) return null;

  // anchor order: delivered, recent enough to be inside the 7-day window
  await Cart.deleteOne({ buyer: buyer._id });
  await buyer.addToCart({ listingId: listing._id, quantity: 1 });
  const order = await buyer.checkout(buyer.paymentMethods[0]);
  order.fulfillmentState = 'Delivered';
  order.shippingInfo = `USPS 9400 1108 ${8000 + Math.floor(Math.random() * 999)}`;
  await order.save();
  await backdate(Order, order._id, daysAgo(ageDays));

  const refund = await RefundRequest.create({
    order: order._id,
    orderItem: order.items[0]?._id,
    reason,
  });
  await backdate(RefundRequest, refund._id, daysAgo(ageDays - 3));
  if (REFUND_DECISIONS[status]) REFUND_DECISIONS[status](refund);
  await refund.save();
  created += 2;
  return refund;
}

// ---------------------------------------------------------------- users
async function upsertUser(_Model, { username, email, password, role, roles, extra = {} }) {
  let user = await User.findOne({ email: email.toLowerCase() });
  if (user) {
    updated++;
    return user;
  }
  const held = roles ?? (role ? [role] : ['Buyer']);
  user = new User({ username, email, roles: held, accountType: 'Active', ...extra });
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
    roles: ['Admin'],
    extra: { adminLevel: 3 },
  });

  // ---- Sellers (studio-themed, credentials unchanged) ----
  const seller = await upsertUser(Seller, {
    // hand-painted miniature studio
    username: 'pixelparlor',
    email: 'seller@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });
  const seller2 = await upsertUser(Seller, {
    // kits, retro tech & mecha
    username: 'retroelectronics',
    email: 'seller2@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'paypal' },
  });
  const seller3 = await upsertUser(Seller, {
    // terrain, paints & tabletop accessories
    username: 'craftcorner',
    email: 'seller3@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });
  const seller4 = await upsertUser(Seller, {
    // 3D-printed miniatures
    username: 'miniforge',
    email: 'seller4@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });

  // ---- Buyers ----
  const seller5 = await upsertUser(Seller, {
    // paint makers
    username: 'pigmentforge',
    email: 'seller5@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });
  const seller6 = await upsertUser(Seller, {
    // dice artisans
    username: 'dicevault',
    email: 'seller6@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'paypal' },
  });
  const seller7 = await upsertUser(Seller, {
    // scale models & dioramas
    username: 'scalehaven',
    email: 'seller7@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });
  const seller8 = await upsertUser(Seller, {
    // wargame mats & accessories
    username: 'battlematco',
    email: 'seller8@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'paypal' },
  });
  const seller9 = await upsertUser(Seller, {
    // military models
    username: 'irontracks',
    email: 'seller9@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });
  const seller10 = await upsertUser(Seller, {
    // figurines & anime figures
    username: 'figureforge',
    email: 'seller10@marketplace.test',
    password: 'seller1234',
    roles: ['Seller'],
    extra: { earnings: 0, paymentMethod: 'stripe' },
  });

  const buyer = await upsertUser(Buyer, {
    username: 'victor',
    email: 'buyer@marketplace.test',
    password: 'buyer1234',
    roles: ['Buyer'],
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
    roles: ['Buyer'],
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
    roles: ['Buyer'],
    extra: {
      shippingAddresses: [
        { label: 'Home', line1: '77 College Dr', city: 'Starkville', state: 'MS', postalCode: '39759', country: 'US' },
      ],
    },
  });
  const buyer4 = await upsertUser(Buyer, {
    username: 'jordan',
    email: 'buyer4@marketplace.test',
    password: 'buyer1234',
    roles: ['Buyer'],
    extra: {
      shippingAddresses: [
        { label: 'Home', line1: '402 University Dr', city: 'Starkville', state: 'MS', postalCode: '39759', country: 'US' },
      ],
    },
  });

  // ---- Dual-role demo account (Buyer + Seller in one account) ----
  const flex = await upsertUser(Buyer, {
    username: 'flexuser',
    email: 'flex@marketplace.test',
    password: 'flex1234',
    roles: ['Buyer', 'Seller'],
    extra: {
      shippingAddresses: [
        { label: 'Home', line1: '77 Dual Role Ln', city: 'Starkville', state: 'MS', postalCode: '39759', country: 'US' },
      ],
      paymentMethod: 'stripe',
    },
  });

  // ---- Payments ----
  const pm1 = await upsertPayment(buyer, 'Buyer', { methodType: 'card', token: 'tok_demo_123', isDefault: true });
  const pm2 = await upsertPayment(buyer2, 'Buyer', { methodType: 'card', token: 'tok_demo_456', isDefault: true });
  const pm3 = await upsertPayment(buyer3, 'Buyer', { methodType: 'paypal', token: 'tok_demo_789', isDefault: true });
  const pm4 = await upsertPayment(buyer3, 'Buyer', { methodType: 'card', token: 'tok_demo_101', isDefault: false });
  const pm5 = await upsertPayment(buyer4, 'Buyer', { methodType: 'card', token: 'tok_demo_112', isDefault: true });
  for (const [b, pm] of [[buyer, pm1], [buyer2, pm2], [buyer3, pm3], [buyer3, pm4], [buyer4, pm5]]) {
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
    // pigmentforge — paints & airbrush
    [seller5, { name: 'Airbrush Starter Kit', price: 89.0, stock: 10, theme: 'paints', scale: '0.3mm', description: 'Compressor, dual-action brush, cleaning pot.', status: 'Active' }],
    [seller5, { name: 'Contrast-Style Paint Range (6)', price: 27.0, stock: 45, theme: 'paints', scale: '6x18ml', description: 'One-coat sketch paints for speed painting.', status: 'Active' }],
    [seller5, { name: 'Weathering Pigment Set', price: 19.5, stock: 28, theme: 'paints', scale: '8x8ml', description: 'Rust, dust, soot pigments + fixer.', status: 'Active' }],
    [seller5, { name: 'Wet Palette Pro', price: 21.0, stock: 33, theme: 'hobby tools', scale: 'standard', description: 'Sealed hydration palette, 50 refill sheets.', status: 'Active' }],
    // dicevault — artisan dice
    [seller6, { name: 'Liquid Core Dice - Galactic', price: 48.0, stock: 14, theme: 'dice', scale: '7-piece', description: 'Resin liquid-core with floating glitter core.', status: 'Active' }],
    [seller6, { name: 'Gemstone Dice - Amethyst', price: 72.0, stock: 6, theme: 'dice', scale: '7-piece', description: 'Genuine carved amethyst, silk pouch.', status: 'Active' }],
    [seller6, { name: 'Giant d20 - Obsidian', price: 34.0, stock: 9, theme: 'dice', scale: '55mm', description: 'Oversized single d20, balanced.', status: 'Active' }],
    // scalehaven — scale models & dioramas
    [seller7, { name: 'WWII Diorama Base Kit', price: 56.0, stock: 7, theme: 'diorama', scale: '1/35', description: 'Resin base with ruined wall section.', status: 'Active' }],
    [seller7, { name: 'Display Shadow Box - LED', price: 64.0, stock: 5, theme: 'display', scale: '12x12in', description: 'Museum box with warm LED strip.', status: 'Active' }],
    [seller7, { name: 'Lighthouse Model Kit', price: 44.0, stock: 8, theme: 'diorama', scale: '1/72', description: 'Photo-etched parts, working light.', status: 'Active' }],
    // battlematco — play surfaces
    [seller7, { name: 'Battle Mat 6x4 - Grassland', price: 52.0, stock: 11, theme: 'wargaming', scale: '6x4ft', description: 'Neoprene mat with bag.', status: 'Active' }],
    [seller8, { name: 'Objective Marker Set (12)', price: 23.0, stock: 22, theme: 'wargaming', scale: '32mm', description: 'Numbered acrylic markers with stands.', status: 'Active' }],
    [seller8, { name: 'Dice Tray - Velvet Hex', price: 18.0, stock: 26, theme: 'dice', scale: 'hex', description: 'Folding hex tray, dice-friendly velvet.', status: 'Active' }],
    // irontracks — military models
    [seller9, { name: 'Panzer IV Model Kit', price: 68.0, stock: 5, theme: 'military', scale: '1/35', description: 'Full interior detail, link-and-length tracks.', status: 'Active' }],
    [seller9, { name: 'Aircraft Hangar Hangar Set', price: 120.0, stock: 3, theme: 'military', scale: '1/48', description: 'Large resin hangar with office section.', status: 'Active' }],
    [seller9, { name: 'Soldier Figure Set (8)', price: 30.0, stock: 15, theme: 'military', scale: '1/35', description: 'Multipose infantry squad, unpainted.', status: 'Active' }],
    // figureforge — anime figures & statues
    [seller9, { name: 'Anime Statue - Limited Run', price: 149.0, stock: 2, theme: 'figures', scale: '1/7', description: 'Numbered edition with certificate.', status: 'Active' }],
    [seller10, { name: 'Nendoroid-Style Chibi Set', price: 42.0, stock: 12, theme: 'figures', scale: 'chibi', description: 'Swappable faces and props.', status: 'Active' }],
    [seller10, { name: 'Miniature Display Turntable', price: 26.0, stock: 18, theme: 'display', scale: '6in', description: 'Motorized turntable for showcase video.', status: 'Active' }],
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

  // ---- Demo-notes bar (runs on EVERY pass; converges partially-populated DBs) ----
  // Project Demo requirements: 4 buyers all with purchase history, and a
  // buyer with returns in ALL possible refund states.
  const hist = await ensureBuyerHasOrder(buyer3, [[L['Liquid Core Dice - Galactic'], 1]], { ageDays: 9, state: 'Delivered', tracking: 'USPS 9400 1108 7741' });
  if (hist) console.log('[seed] buyer3 purchase history ensured');
  const hist2 = await ensureBuyerHasOrder(buyer2, [[L['Gundam Unicorn RG'], 1]], { ageDays: 14, state: 'Delivered', tracking: 'USPS 9400 1108 7735' });
  if (hist2) console.log('[seed] buyer2 older purchase history ensured');
  const hist4 = await ensureBuyerHasOrder(buyer4, [[L['Panzer IV Model Kit'], 1], [L['Weathering Pigment Set'], 1]], { ageDays: 8, state: 'Shipped', tracking: 'UPS 1Z999AA10123456880' });
  if (hist4) console.log('[seed] buyer4 purchase history ensured');

  // Refunds in ALL possible states. Pending + Approved are created by the
  // fresh-seed stories above; Denied + NeedsAdmin (and any missing states on
  // partially-populated DBs) are ensured here on every pass:
  const denied = await ensureRefundInState(
    buyer2, L['Nendoroid-Style Chibi Set'], 'Denied',
    'Ordered the wrong size — my mistake, item as described.', 5
  );
  if (denied) console.log('[seed] Denied refund ensured');
  const escalated = await ensureRefundInState(
    buyer3, L['Contrast-Style Paint Range (6)'], 'NeedsAdmin',
    'Half the paints arrived dried out; seller says they shipped fine.', 6
  );
  if (escalated) console.log('[seed] NeedsAdmin refund ensured');
  const pending2 = await ensureRefundInState(
    buyer, L['Anime Statue - Limited Run'], 'Pending',
    'Statue arrived with a cracked base.', 4
  );
  if (pending2) console.log('[seed] extra Pending refund ensured');
  const approved2 = await ensureRefundInState(
    buyer2, L['Gemstone Dice - Amethyst'], 'Approved',
    'One die chipped on arrival.', 6
  );
  if (approved2) console.log('[seed] extra Approved refund ensured');

  // ---- Notifications ----
  const notifCount = await Notification.countDocuments();
  if (notifCount === 0) {
    await Notification.insertMany([
      { recipient: buyer._id, recipientModel: 'User', type: 'order', message: 'Order delivered: Hand-Painted Space Marine Squad.' },
      { recipient: buyer._id, recipientModel: 'User', type: 'return', message: 'Your return request was accepted by the seller.' },
      { recipient: buyer2._id, recipientModel: 'User', type: 'order', message: 'Your Gundam kits have shipped (UPS 1Z999AA10123456784).' },
      { recipient: buyer3._id, recipientModel: 'User', type: 'order', message: 'Order placed: Painted Village Terrain Set.' },
      { recipient: seller._id, recipientModel: 'User', type: 'order', message: 'New order: Space Marine Squad x1 (warehouse webhook will fire).' },
      { recipient: seller._id, recipientModel: 'User', type: 'return', message: 'Return requested: broken banner pole.' },
      { recipient: admin._id, recipientModel: 'User', type: 'listing', message: '2 listings pending approval (Paint-to-Order Knight, Print-on-Demand Hero).' },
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
  console.log('    buyer4    buyer4@marketplace.test    / buyer1234   (jordan)');
  console.log('    flexuser  flex@marketplace.test      / flex1234    (Buyer + Seller dual-role demo)');

  await mongoose.disconnect();
})().catch((e) => {
  console.error('[seed] failed:', e);
  process.exit(1);
});
