/**
 * End-to-end smoke test hitting the running API.
 * Usage: API_URL=http://127.0.0.1:4000 node scripts/smoke.js
 */
const BASE = process.env.API_URL || 'http://127.0.0.1:4000';

async function call(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

const log = (label, ok, extra = '') =>
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  -> ' + extra : ''}`);

(async () => {
  let pass = 0, fail = 0;
  const check = (label, cond, extra) => (cond ? (pass++, log(label, true, extra)) : (fail++, log(label, false, extra)));

  const h = await call('GET', '/health');
  check('health', h.status === 200 && h.data.status === 'ok');

  const buyerLogin = await call('POST', '/api/auth/login', { body: { identifier: 'buyer@marketplace.test', password: 'buyer1234' } });
  check('buyer login', buyerLogin.status === 200 && !!buyerLogin.data.token);
  const buyerTok = buyerLogin.data.token;

  const sellerLogin = await call('POST', '/api/auth/login', { body: { identifier: 'seller@marketplace.test', password: 'seller1234' } });
  check('seller login', sellerLogin.status === 200 && !!sellerLogin.data.token);
  const sellerTok = sellerLogin.data.token;

  const adminLogin = await call('POST', '/api/auth/login', { body: { identifier: 'admin@marketplace.test', password: 'admin1234' } });
  check('admin login', adminLogin.status === 200 && !!adminLogin.data.token);
  const adminTok = adminLogin.data.token;

  const badLogin = await call('POST', '/api/auth/login', { body: { identifier: 'buyer@marketplace.test', password: 'wrong' } });
  check('bad login rejected', badLogin.status === 401);

  const listings = await call('GET', '/api/listings?status=Active');
  check('list active listings', listings.status === 200 && listings.data.total >= 3, `total=${listings.data.total}`);
  const firstListing = listings.data.items[0];

  const search = await call('GET', '/api/listings?q=typewriter');
  check('text search', search.status === 200 && search.data.items.length >= 1);

  // seller creates a listing
  const created = await call('POST', '/api/listings', {
    token: sellerTok,
    body: { name: 'Smoke Test Widget', price: 9.99, stock: 7, theme: 'test', description: 'from smoke test' },
  });
  check('seller create listing', created.status === 201 && created.data._id);

  // admin approves it
  const approved = await call('POST', `/api/admin/listings/${created.data._id}/approve`, { token: adminTok });
  check('admin approve listing', approved.status === 200 && approved.data.status === 'Active');

  // buyer adds to cart — use the listing this run created, so the later
  // return checks are deterministic about which seller owns the item.
  // Two separate lines (add, then add again) so the order has 2 items and
  // the escalate path below has something to work on.
  const added = await call('POST', '/api/cart/items', { token: buyerTok, body: { listingId: created.data._id, quantity: 1 } });
  check('add to cart', added.status === 201 && added.data.items.length >= 1, `total=${added.data.total}`);
  const added2 = await call('POST', '/api/cart/items', { token: buyerTok, body: { listingId: firstListing._id, quantity: 1 } });
  check('add second item to cart', added2.status === 201 && added2.data.items.length >= 2, `total=${added2.data.total}`);

  // buyer cannot access admin
  const forbidden = await call('GET', '/api/admin/overview', { token: buyerTok });
  check('buyer blocked from admin', forbidden.status === 403);

  // checkout
  const checkout = await call('POST', '/api/orders/checkout', { token: buyerTok, body: {} });
  check('checkout', checkout.status === 201 && checkout.data._id, `order=${checkout.data._id}`);

  // cart now empty
  const cartAfter = await call('GET', '/api/cart', { token: buyerTok });
  check('cart cleared after checkout', cartAfter.status === 200 && cartAfter.data.items.length === 0);

  // seller sees order
  const sellerOrders = await call('GET', '/api/orders', { token: sellerTok });
  check('seller sees orders', sellerOrders.status === 200 && Array.isArray(sellerOrders.data));

  // ---- returns feature ----
  // Use the order this run just created: guaranteed within the 7-day window
  // and free of pre-existing returns (the seeder attaches a sample return to
  // one of ITS orders).
  const freshOrder = checkout.data && checkout.data.items && checkout.data.items.length > 0
    ? checkout.data
    : null;

  if (freshOrder) {
    const itemId = freshOrder.items[0]._id;

    const noAuth = await call('POST', `/api/orders/${freshOrder._id}/items/${itemId}/return`, { body: { reason: 'nope' } });
    check('return requires auth', noAuth.status === 401);

    const wrongRole = await call('POST', `/api/orders/${freshOrder._id}/items/${itemId}/return`, { token: sellerTok, body: { reason: 'nope' } });
    check('return blocked for seller role', wrongRole.status === 403);

    const returned = await call('POST', `/api/orders/${freshOrder._id}/items/${itemId}/return`, { token: buyerTok, body: { reason: 'arrived damaged' } });
    check('buyer requests return', returned.status === 201 && returned.data.status === 'Pending', `refund=${returned.data._id}`);

    const dupReturn = await call('POST', `/api/orders/${freshOrder._id}/items/${itemId}/return`, { token: buyerTok, body: { reason: 'again' } });
    check('duplicate return rejected', dupReturn.status === 409);

    const badItem = await call('POST', `/api/orders/${freshOrder._id}/items/000000000000000000000000/return`, { token: buyerTok, body: {} });
    check('return unknown item 404', badItem.status === 404);

    const otherOrder = await call('POST', `/api/orders/000000000000000000000000/items/${itemId}/return`, { token: buyerTok, body: {} });
    check('return unknown order 404', otherOrder.status === 404);

    const myReturns = await call('GET', '/api/orders/returns', { token: buyerTok });
    check('buyer lists own returns', myReturns.status === 200 && myReturns.data.some((r) => String(r._id) === String(returned.data._id)));

    const sellerReturns = await call('GET', '/api/orders/returns', { token: sellerTok });
    check(
      'seller sees returns for their items',
      sellerReturns.status === 200 && sellerReturns.data.some((r) => String(r._id) === String(returned.data._id))
    );

    // ---- seller decision on the return ----
    const refundId = returned.data._id;

    const buyerDecide = await call('POST', `/api/orders/refunds/${refundId}/accept`, { token: buyerTok });
    check('buyer cannot decide refunds', buyerDecide.status === 403);

    const otherSeller = await call('POST', `/api/orders/refunds/${refundId}/accept`, { token: adminTok });
    check('admin cannot use seller endpoint', otherSeller.status === 403);

    const accepted = await call('POST', `/api/orders/refunds/${refundId}/accept`, { token: sellerTok });
    check('seller accepts return', accepted.status === 200 && accepted.data.status === 'Approved', `status=${accepted.data.status}`);

    const reAccept = await call('POST', `/api/orders/refunds/${refundId}/accept`, { token: sellerTok });
    check('deciding twice rejected', reAccept.status === 409);

    // new return on a second item, then escalate it
    if (freshOrder.items[1]) {
      const returned2 = await call('POST', `/api/orders/${freshOrder._id}/items/${freshOrder.items[1]._id}/return`, { token: buyerTok, body: { reason: 'wrong size' } });
      check('second item return', returned2.status === 201, `refund=${returned2.data?._id}`);
      const escalated = await call('POST', `/api/orders/refunds/${returned2.data._id}/escalate`, { token: sellerTok, body: { note: 'buyer unreachable, need ruling' } });
      check('seller escalates to admin', escalated.status === 200 && escalated.data.status === 'NeedsAdmin', `status=${escalated.data.status}`);
      const afterEscalate = await call('POST', `/api/orders/refunds/${returned2.data._id}/accept`, { token: sellerTok });
      check('cannot decide after escalation', afterEscalate.status === 409);
    } else {
      check('escalate path (no second item)', false, 'order had a single item');
    }
  } else {
    check('return flow (no orders to exercise)', false, 'no order with items found');
  }

  // ---- Sprint 5: seller warehouse webhooks ----
  const http = require('http');
  const crypto = require('crypto');
  const deliveries = [];
  const whServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      deliveries.push({
        event: req.headers['x-mm-event'],
        ts: req.headers['x-mm-timestamp'],
        sig: req.headers['x-mm-signature'],
        raw: Buffer.concat(chunks).toString('utf8'),
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((r) => whServer.listen(0, '127.0.0.1', r));
  const whPort = whServer.address().port;
  const waitForDelivery = async (pred, label) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const hit = deliveries.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  };

  const me = await call('GET', '/api/users/me', { token: sellerTok });
  check('seller /users/me', me.status === 200 && me.data._id, `id=${me.data?._id}`);
  const sellerId = me.data._id;

  // validation: bad URL rejected
  const badHook = await call('POST', '/api/webhooks', { token: sellerTok, body: { name: 'x', url: 'not-a-url' } });
  check('webhook bad url rejected', badHook.status === 400);

  // buyers cannot manage webhooks (private to sellers)
  const buyerHook = await call('POST', '/api/webhooks', { token: buyerTok, body: { name: 'x', url: `http://127.0.0.1:${whPort}/hook` } });
  check('buyer blocked from webhooks', buyerHook.status === 403);

  // register a real webhook -> secret shown exactly once
  const hook = await call('POST', '/api/webhooks', {
    token: sellerTok,
    body: { name: 'warehouse main', url: `http://127.0.0.1:${whPort}/hook` },
  });
  check('seller registers webhook', hook.status === 201 && !!hook.data.secret, `id=${hook.data?._id}`);
  const whSecret = hook.data.secret;
  const whId = hook.data._id;

  // listing + singleton order owned entirely by this seller
  const whListing = await call('POST', '/api/listings', {
    token: sellerTok,
    body: { name: 'Webhook Stock Widget', price: 3.5, stock: 50, theme: 'test', description: 'webhook test' },
  });
  await call('POST', `/api/admin/listings/${whListing.data._id}/approve`, { token: adminTok });
  await call('POST', '/api/cart/items', { token: buyerTok, body: { listingId: whListing.data._id, quantity: 1 } });
  const whCheckout = await call('POST', '/api/orders/checkout', { token: buyerTok, body: {} });
  check('webhook order checkout', whCheckout.status === 201 && whCheckout.data._id, `order=${whCheckout.data?._id}`);

  // order.placed delivered + signature verifies
  const placed = await waitForDelivery((d) => d.event === 'order.placed' && d.raw.includes(whCheckout.data._id), 'order.placed');
  check('webhook order.placed delivered', !!placed);
  if (placed) {
    const expected = crypto.createHmac('sha256', whSecret).update(`${placed.ts}.${placed.raw}`).digest('hex');
    check('order.placed signature valid', placed.sig === expected);
    const payload = JSON.parse(placed.raw);
    check('order.placed payload private to seller', payload.data.items.length === 1 && String(payload.data.items[0].listingId) === String(whListing.data._id), `items=${payload.data.items.length}`);
  }

  // fulfillment transition fires order.fulfilled
  const ship = await call('PATCH', `/api/orders/${whCheckout.data._id}`, { token: sellerTok, body: { fulfillmentState: 'Shipped', shippingInfo: 'USPS 1234' } });
  check('seller ships order', ship.status === 200 && ship.data.fulfillmentState === 'Shipped');
  const fulfilled = await waitForDelivery((d) => d.event === 'order.fulfilled' && d.raw.includes(whCheckout.data._id), 'order.fulfilled');
  check('webhook order.fulfilled delivered', !!fulfilled);
  if (fulfilled) {
    const expected = crypto.createHmac('sha256', whSecret).update(`${fulfilled.ts}.${fulfilled.raw}`).digest('hex');
    check('order.fulfilled signature valid', fulfilled.sig === expected);
  }

  // buyer return fires refund.requested
  const whItem = whCheckout.data.items[0]._id;
  const whReturn = await call('POST', `/api/orders/${whCheckout.data._id}/items/${whItem}/return`, { token: buyerTok, body: { reason: 'webhook test return' } });
  check('webhook order return requested', whReturn.status === 201, `refund=${whReturn.data?._id}`);
  const refundHit = await waitForDelivery((d) => d.event === 'refund.requested' && d.raw.includes(whCheckout.data._id), 'refund.requested');
  check('webhook refund.requested delivered', !!refundHit);
  if (refundHit) {
    const payload = JSON.parse(refundHit.raw);
    check('refund payload carries reason', payload.data.reason === 'webhook test return');
  }

  // ---- inbound: warehouse -> marketplace (HMAC-authenticated) ----
  const postInbound = async (path, bodyObj, { id, secret, tsOffset = 0, sigOverride } = {}) => {
    const raw = JSON.stringify(bodyObj);
    const ts = Date.now() + tsOffset;
    const sig = sigOverride !== undefined ? sigOverride : crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
    const res = await fetch(`${BASE}/api/webhooks${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mm-Webhook-Id': id,
        'X-Mm-Timestamp': String(ts),
        'X-Mm-Signature': sig,
      },
      body: raw,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };

  // no credentials at all
  const noCreds = await call('POST', '/api/webhooks/inbound/stock', { body: { updates: [] } });
  check('inbound requires credentials', noCreds.status === 401);

  // re-register a webhook (previous one was deleted) for inbound tests
  const hook2 = await call('POST', '/api/webhooks', {
    token: sellerTok,
    body: { name: 'warehouse inbound', url: `http://127.0.0.1:${whPort}/hook` },
  });
  check('register webhook for inbound', hook2.status === 201 && !!hook2.data.secret);
  const inId = hook2.data._id;
  const inSecret = hook2.data.secret;

  // listing to update — owned by this seller
  const stockListing = await call('POST', '/api/listings', {
    token: sellerTok,
    body: { name: 'Inbound Stock Widget', price: 12, stock: 5, theme: 'test', description: 'inbound test' },
  });
  check('create stock listing', stockListing.status === 201);

  // valid signed stock update
  const stockUpd = await postInbound('/inbound/stock', { updates: [{ listingId: stockListing.data._id, stock: 42 }] }, { id: inId, secret: inSecret });
  check('inbound stock update signed OK', stockUpd.status === 200 && stockUpd.data.ok === true && stockUpd.data.results[0].stock === 42, JSON.stringify(stockUpd.data));
  const stockCheck = await call('GET', `/api/listings/${stockListing.data._id}`);
  check('stock value persisted', stockCheck.status === 200 && stockCheck.data.stock === 42, `stock=${stockCheck.data?.stock}`);

  // bad signature rejected
  const badSig = await postInbound('/inbound/stock', { updates: [{ listingId: stockListing.data._id, stock: 1 }] }, { id: inId, secret: inSecret, sigOverride: 'deadbeef'.repeat(8) });
  check('inbound bad signature 401', badSig.status === 401, JSON.stringify(badSig.data));

  // replay (timestamp too old) rejected
  const replay = await postInbound('/inbound/stock', { updates: [{ listingId: stockListing.data._id, stock: 2 }] }, { id: inId, secret: inSecret, tsOffset: -10 * 60 * 1000 });
  check('inbound replay rejected', replay.status === 401, JSON.stringify(replay.data));

  // valid signature but seller does not own the listing (firstListing belongs to seeder seller)
  const foreign = await postInbound('/inbound/stock', { updates: [{ listingId: firstListing._id, stock: 0 }] }, { id: inId, secret: inSecret });
  check('inbound cannot touch other sellers', foreign.status === 200 && foreign.data.ok === false && /not found for this seller/.test(foreign.data.results[0].error), JSON.stringify(foreign.data));

  // shipment: use this run's webhook order (contains seller's item)
  const shipByWarehouse = await postInbound('/inbound/shipment', { orderId: whCheckout.data._id, shippingInfo: 'UPS wh-9900', fulfillmentState: 'Shipped' }, { id: inId, secret: inSecret });
  check('inbound shipment update', shipByWarehouse.status === 200 && shipByWarehouse.data.fulfillmentState === 'Shipped', JSON.stringify(shipByWarehouse.data));

  // delivered then trying to re-ship -> 409
  const markDelivered = await postInbound('/inbound/shipment', { orderId: whCheckout.data._id, fulfillmentState: 'Delivered' }, { id: inId, secret: inSecret });
  check('inbound delivered transition', markDelivered.status === 200 && markDelivered.data.fulfillmentState === 'Delivered');
  const reship = await postInbound('/inbound/shipment', { orderId: whCheckout.data._id, fulfillmentState: 'Shipped' }, { id: inId, secret: inSecret });
  check('inbound reship rejected 409', reship.status === 409, JSON.stringify(reship.data));

  // order NOT containing this seller's items -> 403 (seeder-only order from the first checkout)
  const foreignOrder = await call('POST', '/api/orders/checkout', { token: buyerTok, body: {} }).catch(() => ({ status: 0 }));
  if (foreignOrder.status === 201) {
    const foreignShip = await postInbound('/inbound/shipment', { orderId: foreignOrder.data._id, fulfillmentState: 'Shipped' }, { id: inId, secret: inSecret });
    // note: firstListing (added earlier to cart) IS the seeder seller's, so foreign case may not hold;
    // instead use a guaranteed-foreign order: admin's? none. Fall back to unknown order id.
    check('inbound foreign/unknown order rejected', [403, 400].includes(foreignShip.status), JSON.stringify(foreignShip.data));
  } else {
    const unknownShip = await postInbound('/inbound/shipment', { orderId: '000000000000000000000000', fulfillmentState: 'Shipped' }, { id: inId, secret: inSecret });
    check('inbound unknown order 403', unknownShip.status === 403, JSON.stringify(unknownShip.data));
  }

  // disable webhook -> inbound stops working even with valid signature
  await call('PATCH', `/api/webhooks/${inId}`, { token: sellerTok, body: { active: false } });
  const disabled = await postInbound('/inbound/stock', { updates: [{ listingId: stockListing.data._id, stock: 7 }] }, { id: inId, secret: inSecret });
  check('inbound blocked when webhook disabled', disabled.status === 404, JSON.stringify(disabled.data));
  await call('DELETE', `/api/webhooks/${inId}`, { token: sellerTok });

  // test-delivery endpoint
  const testFire = await call('POST', `/api/webhooks/${whId}/test`, { token: sellerTok });
  check('webhook test delivery', testFire.status === 200 && testFire.data.ok === true, `status=${testFire.data?.deliveredStatus}`);

  // management: list has no secrets, patch works, delete works
  const hookList = await call('GET', '/api/webhooks', { token: sellerTok });
  check('webhook list hides secret', hookList.status === 200 && hookList.data.some((w) => String(w._id) === String(whId)) && hookList.data.every((w) => w.secret === undefined));
  const patchedHook = await call('PATCH', `/api/webhooks/${whId}`, { token: sellerTok, body: { active: false } });
  check('webhook disable', patchedHook.status === 200 && patchedHook.data.active === false);
  const wrongSellerPatch = await call('PATCH', `/api/webhooks/${whId}`, { token: adminTok, body: { active: true } });
  check('other users cannot touch my webhook', wrongSellerPatch.status === 403);
  const deletedHook = await call('DELETE', `/api/webhooks/${whId}`, { token: sellerTok });
  check('webhook delete', deletedHook.status === 200 && deletedHook.data.ok === true);

  whServer.close();

  // ---- Sprint 5: input validation sweep ----
  const badRegister = await call('POST', '/api/auth/register', { body: { roles: ['Buyer'], username: 'x', email: 'not-an-email', password: 'short' } });
  check('register rejects bad email/username/password', badRegister.status === 400, JSON.stringify(badRegister.data));

  const weakPw = await call('POST', '/api/auth/register', { body: { roles: ['Buyer'], username: 'validname', email: 'v@test.com', password: 'short1!' } });
  check('register rejects weak password', weakPw.status === 400);

  const badProfile = await call('PATCH', '/api/users/me', { token: buyerTok, body: { roles: ['Admin'], passwordHash: 'hax' } });
  check('profile update rejects protected fields', badProfile.status === 400, JSON.stringify(badProfile.data));

  const badAddress = await call('PATCH', '/api/users/me', { token: buyerTok, body: { address: { line1: '' } } });
  check('profile update validates address', badAddress.status === 400);

  const okProfile = await call('PATCH', '/api/users/me', { token: buyerTok, body: { address: { line1: '1 Test St', city: 'Starkville', postalCode: '39759', label: 'dorm' } } });
  check('profile update accepts valid address', okProfile.status === 200);

  const badListing = await call('POST', '/api/listings', { token: sellerTok, body: { name: '', price: -5, stock: 'many', evil: 'field' } });
  check('listing create rejects invalid payload', badListing.status === 400, JSON.stringify(badListing.data));

  const badListPatch = await call('PATCH', `/api/listings/${created.data._id}`, { token: sellerTok, body: { price: 'free', seller: adminTok && '000000000000000000000000' } });
  check('listing patch rejects invalid fields', badListPatch.status === 400);

  const badCart = await call('POST', '/api/cart/items', { token: buyerTok, body: { listingId: 'abc', quantity: -3 } });
  check('cart rejects invalid listingId/quantity', badCart.status === 400);

  const badOrderPatch = await call('PATCH', '/api/orders/not-an-object-id', { token: sellerTok, body: { fulfillmentState: 'Shipped' } });
  check('order patch rejects malformed id', badOrderPatch.status === 400);

  const badReturn = await call('POST', '/api/orders/zzz/items/yyy/return', { token: buyerTok, body: {} });
  check('return rejects malformed ids', badReturn.status === 400);

  const badShipping = await call('PATCH', `/api/orders/${whCheckout.data._id}`, { token: sellerTok, body: { shippingInfo: 42 } });
  check('order patch validates shippingInfo type', badShipping.status === 400);

  const rateLimited = [];
  for (let i = 0; i < 25; i++) {
    const r = await call('POST', '/api/auth/login', { body: { identifier: 'ghost@marketplace.test', password: 'wrongwrong' } });
    rateLimited.push(r.status);
  }
  check('login rate limit kicks in (429)', rateLimited.includes(429), `last=${rateLimited[rateLimited.length - 1]}`);

  // admin overview
  const overview = await call('GET', '/api/admin/overview', { token: adminTok });
  check('admin overview', overview.status === 200 && typeof overview.data.users === 'number', JSON.stringify(overview.data));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();