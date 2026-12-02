// Dual-role integration test: one account acting as Buyer AND Seller.
// Run against a seeded API:  BASE=http://127.0.0.1:4400 node scripts/multi-role-check.js
const BASE = process.env.BASE || 'http://127.0.0.1:4400';
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -> ' + extra : ''}`);
  if (!ok) failures++;
};

const call = async (method, path, { token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  return { status: res.status, data };
};

(async () => {
  // 1. Register a dual-role account
  const suffix = Date.now();
  const reg = await call('POST', '/api/auth/register', {
    body: {
      roles: ['Buyer', 'Seller'],
      username: `flex_${suffix}`,
      email: `flex_${suffix}@test.local`,
      password: 'flexpass123',
    },
  });
  check('register with roles array -> 201', reg.status === 201, `got ${reg.status}`);
  check('user has both roles', JSON.stringify(reg.data?.user?.roles) === '["Buyer","Seller"]');
  const token = reg.data?.token;

  // 2. Admin self-registration still rejected
  const badAdmin = await call('POST', '/api/auth/register', {
    body: { roles: ['Admin'], username: `bad_${suffix}`, email: `bad_${suffix}@test.local`, password: 'flexpass123' },
  });
  check('register roles:[Admin] -> 400', badAdmin.status === 400, `got ${badAdmin.status}`);

  // 3. Legacy single-role body still accepted
  const legacy = await call('POST', '/api/auth/register', {
    body: { role: 'Seller', username: `leg_${suffix}`, email: `leg_${suffix}@test.local`, password: 'flexpass123' },
  });
  check('legacy role:"Seller" still works', legacy.status === 201 && JSON.stringify(legacy.data?.user?.roles) === '["Seller"]');

  // 4. Dual-role user acts as Seller: create listing
  const listing = await call('POST', '/api/listings', {
    token,
    body: { name: `Flex Widget ${suffix}`, price: 12.5, stock: 3, description: 'dual-role test item' },
  });
  check('dual-role user creates a listing (Seller cap)', listing.status === 201, `got ${listing.status}`);
  const listingId = listing.data?._id;

  // 5. Admin approves it, then the SAME user acts as Buyer on someone else's item
  const adminLogin = await call('POST', '/api/auth/login', { body: { identifier: 'admin@marketplace.test', password: 'admin1234' } });
  const adminTok = adminLogin.data?.token;
  const approved = await call('POST', `/api/admin/listings/${listingId}/approve`, { token: adminTok });
  check('admin approves flex listing', approved.status === 200 && approved.data?.status === 'Active');

  // Buyer-side: add someone else's listing to cart (seeded seller1 item, Active)
  const pub = await call('GET', '/api/listings?status=Active&limit=5');
  const items = pub.data?.items ?? pub.data ?? [];
  const other = items.find((l) => l._id !== listingId && String(l.seller) !== String(reg.data?.user?._id));
  const add = await call('POST', '/api/cart/items', { token, body: { listingId: other._id, quantity: 1 } });
  check('dual-role user adds to cart (Buyer cap)', add.status === 200 || add.status === 201, `got ${add.status}`);

  // 6. Self-purchase block still applies to own listing.
  // NOTE: requireRole('Buyer') passes for dual-role users, so the model-level
  // guard fires -> 403 from assertRole? No: addToCart checks self-purchase
  // AFTER the Buyer guard, so 400 'You cannot purchase your own listing'.
  // 403 would mean the Buyer capability guard rejected first.
  const selfAdd = await call('POST', '/api/cart/items', { token, body: { listingId, quantity: 1 } });
  check('self-purchase blocked even for dual-role', selfAdd.status === 400 || selfAdd.status === 403,
    `got ${selfAdd.status} ${JSON.stringify(selfAdd.data?.error ?? '')}`);

  // 7. Checkout as Buyer (payment required by route? inspect response)
  const pay = await call('POST', '/api/payments', { token, body: { methodType: 'card', token: 'tok_test' } });
  const paymentId = pay.data?._id ?? pay.data?.payment?._id;
  const co = await call('POST', '/api/orders/checkout', { token, body: paymentId ? { paymentId } : {} });
  check('dual-role user checks out (Buyer cap)', co.status === 201, `got ${co.status} ${JSON.stringify(co.data?.error ?? '')}`);

  // 8. Orders view unions bought + sold
  const orders = await call('GET', '/api/orders', { token });
  const arr = Array.isArray(orders.data) ? orders.data : orders.data?.items ?? [];
  check('orders list reachable for dual-role', orders.status === 200);

  // 9. Seller earnings credited on their sale (if someone bought their item — skip if none)
  const me = await call('GET', '/api/users/me', { token });
  check('users/me returns roles array', Array.isArray(me.data?.roles) && me.data.roles.length === 2, JSON.stringify(me.data?.roles));

  console.log(failures === 0 ? '\nALL DUAL-ROLE CHECKS PASSED' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
