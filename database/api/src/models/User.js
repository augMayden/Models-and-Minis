const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const addressSchema = new mongoose.Schema(
  {
    label: { type: String, default: '' },
    line1: { type: String, required: true },
    line2: { type: String, default: '' },
    city: { type: String, required: true },
    state: { type: String, default: '' },
    postalCode: { type: String, required: true },
    country: { type: String, default: 'US' },
  },
  { _id: true }
);

// Multi-role model (evolved from the Sprint 1-5 discriminator hierarchy):
// one user document can hold any combination of Buyer/Seller roles (Admin is
// granted out-of-band, never self-registered). Role-specific state lives on
// the shared schema and role-specific behavior is guarded by capabilities.
const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    // Diagram's "accountType {Pending, Active, Banned}" = account lifecycle state
    accountType: {
      type: String,
      enum: ['Pending', 'Active', 'Banned'],
      default: 'Pending',
    },
    status: { type: String, default: 'active' },
    registerDate: { type: Date, default: Date.now },
    // Roles held by this user. Migrated from the old single `role` field.
    // NOTE: 'Admin' is allowed in the array for admins that also buy/sell,
    // but the register endpoint never accepts it — admins are provisioned
    // by other admins directly in the DB/admin tools.
    roles: {
      type: [String],
      required: true,
      validate: {
        validator: (v) =>
          Array.isArray(v) &&
          v.length > 0 &&
          v.every((r) => ['Buyer', 'Seller', 'Admin'].includes(r)) &&
          new Set(v).size === v.length,
        message: 'roles must be a non-empty array of Buyer/Seller/Admin without duplicates',
      },
    },
    // ---- Seller state (present for users holding the Seller role) ----
    earnings: { type: Number, default: 0 },
    paymentMethod: { type: String, default: '' },
    // ---- Buyer state (present for users holding the Buyer role) ----
    shippingAddresses: { type: [addressSchema], default: [] },
    paymentMethods: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Payment' }],
    // ---- Admin state (present for users holding the Admin role) ----
    adminLevel: { type: Number, default: 1 },
  },
  { timestamps: true, collection: 'users' }
);

// Never serialize the password hash, even when explicitly selected (e.g. login).
userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.passwordHash;
    return ret;
  },
});

// --- capability guard ---
// Role-specific methods must only run for users holding that role.
function assertRole(user, role) {
  if (!Array.isArray(user.roles) || !user.roles.includes(role)) {
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  }
}

// --- password helpers ---
userSchema.statics.hashPassword = function (plain) {
  return bcrypt.hash(plain, 10);
};

userSchema.methods.setPassword = async function (plain) {
  if (typeof plain !== 'string' || plain.length < 8 || plain.length > 128)
    throw Object.assign(new Error('password must be a string of 8-128 characters'), { status: 400 });
  this.passwordHash = await bcrypt.hash(plain, 10);
};

userSchema.methods.verifyPassword = function (plain) {
  return bcrypt.compare(plain, this.passwordHash);
};

// login(credentials) : Boolean
userSchema.statics.login = async function (identifier, password) {
  const user = await this.findOne({
    $or: [{ email: String(identifier).toLowerCase() }, { username: identifier }],
  }).select('+passwordHash');
  if (!user) return null;
  const ok = await user.verifyPassword(password);
  return ok ? user : null;
};

// hasRole(role) : Boolean
userSchema.methods.hasRole = function (role) {
  return Array.isArray(this.roles) && this.roles.includes(role);
};

// updateProfile(data) : Boolean
// Sprint 5 hardening: strict allowlist + type/format validation. Unknown or
// mistyped fields are rejected (400) instead of silently ignored, and roles /
// passwordHash / earnings can never be touched through a profile update.
userSchema.methods.updateProfile = async function (data = {}) {
  if (typeof data !== 'object' || Array.isArray(data) || data === null)
    throw Object.assign(new Error('body must be a JSON object'), { status: 400 });

  const allowed = ['username', 'email', 'address'];
  const unknown = Object.keys(data).filter((k) => !allowed.includes(k));
  if (unknown.length)
    throw Object.assign(new Error(`unknown field(s): ${unknown.join(', ')}`), { status: 400 });

  if (data.username !== undefined) {
    if (typeof data.username !== 'string' || data.username.trim().length < 3 || data.username.trim().length > 30)
      throw Object.assign(new Error('username must be a string of 3-30 characters'), { status: 400 });
    this.username = data.username.trim();
  }
  if (data.email !== undefined) {
    if (typeof data.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim()))
      throw Object.assign(new Error('email must be a valid address'), { status: 400 });
    this.email = data.email.trim().toLowerCase();
  }
  if (data.address !== undefined) {
    const a = data.address;
    if (typeof a !== 'object' || Array.isArray(a) || a === null)
      throw Object.assign(new Error('address must be an object'), { status: 400 });
    if (typeof a.line1 !== 'string' || !a.line1.trim())
      throw Object.assign(new Error('address.line1 is required'), { status: 400 });
    if (typeof a.city !== 'string' || !a.city.trim())
      throw Object.assign(new Error('address.city is required'), { status: 400 });
    if (typeof a.postalCode !== 'string' || !a.postalCode.trim())
      throw Object.assign(new Error('address.postalCode is required'), { status: 400 });
    this.shippingAddresses.push({
      label: typeof a.label === 'string' ? a.label.slice(0, 60) : '',
      line1: a.line1.trim().slice(0, 200),
      line2: typeof a.line2 === 'string' ? a.line2.slice(0, 200) : '',
      city: a.city.trim().slice(0, 100),
      state: typeof a.state === 'string' ? a.state.slice(0, 50) : '',
      postalCode: a.postalCode.trim().slice(0, 20),
      country: typeof a.country === 'string' ? a.country.slice(0, 60) : 'US',
    });
  }

  await this.save();
  return true;
};

// resetPassword(email) : Boolean
userSchema.statics.resetPassword = async function (email) {
  const user = await this.findOne({ email: String(email).toLowerCase() });
  if (!user) return false;
  // TODO: generate reset token + send email. Stubbed for now.
  return true;
};

// ---------------- Seller capabilities ----------------
// Seller methods (guarded). Kept on the shared schema so a user that is both
// Buyer and Seller can do both from one account.

userSchema.methods.createListing = function (data) {
  assertRole(this, 'Seller');
  return mongoose.model('Listing').create({ ...data, seller: this._id });
};

userSchema.methods.editListing = function (listingId, data) {
  // Admins may edit any listing; sellers only their own.
  if (this.hasRole('Admin')) {
    return mongoose.model('Listing').findByIdAndUpdate(listingId, data, { new: true });
  }
  assertRole(this, 'Seller');
  return mongoose
    .model('Listing')
    .findOneAndUpdate({ _id: listingId, seller: this._id }, data, { new: true });
};

userSchema.methods.removeListing = function (listingId) {
  // Admins may remove any listing; sellers only their own (soft delete).
  if (this.hasRole('Admin')) {
    return mongoose
      .model('Listing')
      .findByIdAndUpdate(listingId, { status: 'Removed' }, { new: true });
  }
  assertRole(this, 'Seller');
  return mongoose
    .model('Listing')
    .findOneAndUpdate(
      { _id: listingId, seller: this._id },
      { status: 'Removed' },
      { new: true }
    );
};

// resolveRefundForSeller(orderId, refundId) : RefundRequest
// Loads a refund request the seller is allowed to act on: it must belong
// to an order containing an item sold by THIS seller. Throws 404 otherwise.
userSchema.methods.resolveRefundForSeller = async function (refundId) {
  assertRole(this, 'Seller');
  const RefundRequest = mongoose.model('RefundRequest');

  // Malformed ids would make findById throw a CastError (500); treat them
  // like any other not-found request.
  if (!mongoose.isValidObjectId(refundId)) {
    throw Object.assign(new Error('Refund request not found for your items'), { status: 404 });
  }

  const refund = await RefundRequest.findById(refundId).populate('order', 'buyer items.seller');
  const sellerIds = refund?.order?.items?.map((i) => String(i.seller)) ?? [];
  if (!refund || !sellerIds.includes(String(this._id))) {
    throw Object.assign(new Error('Refund request not found for your items'), { status: 404 });
  }
  return refund;
};

// decideRefund(refundId, decision, note) : RefundRequest
// Seller decision on a buyer's return: accept (approve) or escalate to an
// admin. Only Pending requests can be decided; already-escalated ones go to
// admin review, not back through the seller.
userSchema.methods.decideRefund = async function (refundId, decision, note = '') {
  assertRole(this, 'Seller');
  const refund = await this.resolveRefundForSeller(refundId);

  if (refund.status !== 'Pending') {
    throw Object.assign(new Error(`This request was already ${refund.status === 'NeedsAdmin' ? 'escalated to an admin' : refund.status.toLowerCase()}`), {
      status: 409,
    });
  }

  if (decision === 'accept') {
    refund.approve();
  } else if (decision === 'escalate') {
    refund.escalate(note);
  } else {
    throw Object.assign(new Error('decision must be "accept" or "escalate"'), { status: 400 });
  }

  await refund.save();
  await mongoose.model('Notification').create({
    recipient: refund.order.buyer,
    recipientModel: 'User',
    type: 'return',
    message:
      decision === 'accept'
        ? 'Your return request was accepted by the seller.'
        : 'Your return request was passed to an admin for review.',
  });
  return refund;
};

// ---------------- Buyer capabilities ----------------

userSchema.methods.addToCart = async function ({ listingId, quantity = 1 }) {
  assertRole(this, 'Buyer');
  const Listing = mongoose.model('Listing');
  const Cart = mongoose.model('Cart');
  const listing = await Listing.findById(listingId);
  if (!listing || !listing.isAvailable()) throw new Error('Listing unavailable');
  if (String(listing.seller) === String(this._id))
    throw new Error('You cannot purchase your own listing');

  let cart = await Cart.findOne({ buyer: this._id });
  if (!cart) cart = new Cart({ buyer: this._id, items: [] });

  const existing = cart.items.find((i) => String(i.listing) === String(listingId));
  if (existing) existing.quantity += quantity;
  else cart.items.push({ listing: listing._id, quantity, unitPrice: listing.price });

  cart.calculateTotal();
  await cart.save();
  return cart;
};

userSchema.methods.removeFromCart = async function (cartItemId) {
  assertRole(this, 'Buyer');
  const Cart = mongoose.model('Cart');
  const cart = await Cart.findOne({ buyer: this._id });
  if (!cart) return null;
  cart.items = cart.items.filter((i) => String(i._id) !== String(cartItemId));
  cart.calculateTotal();
  await cart.save();
  return cart;
};

userSchema.methods.requestRefund = function (orderId, reason) {
  assertRole(this, 'Buyer');
  return mongoose.model('RefundRequest').create({ order: orderId, reason });
};

userSchema.methods.compareListings = async function (listingIds = []) {
  return mongoose.model('Listing').find({ _id: { $in: listingIds } }).lean();
};

// How long after purchase an item may be returned to the seller.
const RETURN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

// checkout(paymentId) — minimal end-to-end cart -> order. Extend as needed.
userSchema.methods.checkout = async function (paymentId) {
  assertRole(this, 'Buyer');
  const Cart = mongoose.model('Cart');
  const Order = mongoose.model('Order');
  const Listing = mongoose.model('Listing');

  const cart = await Cart.findOne({ buyer: this._id }).populate('items.listing');
  if (!cart || cart.items.length === 0) throw new Error('Cart is empty');

  // Validate every line BEFORE mutating anything, so a rejected item (unavailable,
  // out of stock, or self-purchased) can't leave a half-processed checkout with
  // stock already decremented for earlier lines.
  const items = [];
  const earningsBySeller = new Map();
  for (const it of cart.items) {
    const listing = it.listing;
    if (!listing || !listing.isAvailable() || listing.stock < it.quantity)
      throw new Error(`Unavailable: ${listing ? listing.name : 'an item in your cart'}`);
    if (String(listing.seller) === String(this._id))
      throw new Error(`You cannot purchase your own listing: ${listing.name}`);
    items.push({
      listing: listing._id,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      seller: listing.seller,
    });
    const key = String(listing.seller);
    earningsBySeller.set(key, (earningsBySeller.get(key) ?? 0) + it.unitPrice * it.quantity);
  }

  for (const it of cart.items) {
    it.listing.stock -= it.quantity;
    await it.listing.save();
  }

  const order = await Order.create({
    buyer: this._id,
    items,
    total: cart.total,
    payment: paymentId,
  });

  // Credit seller earnings at checkout (pay-at-checkout model).
  for (const [sellerId, amount] of earningsBySeller) {
    await User.findByIdAndUpdate(sellerId, { $inc: { earnings: amount } });
  }

  cart.items = [];
  cart.calculateTotal();
  await cart.save();

  return order;
};

// requestReturn(orderId, orderItemId, reason) : RefundRequest
// Buyer asks to return one item from their own order to the seller.
// Rules: order must belong to this buyer, the item must be in it, the
// purchase must be within the 7-day return window, and each item can only
// have one open return. Creates a Pending RefundRequest for the seller to
// decide and notifies the buyer.
userSchema.methods.requestReturn = async function (orderId, orderItemId, reason = '') {
  assertRole(this, 'Buyer');
  const Order = mongoose.model('Order');
  const RefundRequest = mongoose.model('RefundRequest');

  const order = await Order.findOne({ _id: orderId, buyer: this._id });
  if (!order) {
    const exists = await Order.findById(orderId).select('_id');
    throw Object.assign(new Error(exists ? 'Forbidden' : 'Order not found'), {
      status: exists ? 403 : 404,
    });
  }

  const item = order.items.id(orderItemId);
  if (!item) throw Object.assign(new Error('Item not found in this order'), { status: 404 });

  const purchasedAt = order.createdAt || order._id.getTimestamp();
  if (Date.now() - purchasedAt.getTime() > RETURN_WINDOW_MS) {
    throw Object.assign(new Error('The 7-day return window for this order has passed'), {
      status: 409,
    });
  }

  const dup = await RefundRequest.findOne({ order: order._id, orderItem: item._id });
  if (dup) {
    throw Object.assign(new Error('A return has already been requested for this item'), {
      status: 409,
      returnRequestId: dup._id,
      returnStatus: dup.status,
    });
  }

  const refund = await RefundRequest.create({
    order: order._id,
    orderItem: item._id,
    reason: String(reason || 'No reason provided'),
  });

  let itemName = 'an item';
  try {
    await item.populate('listing', 'name');
    if (item.listing?.name) itemName = item.listing.name;
  } catch {
    /* notification only — fall back to generic label */
  }

  await mongoose.model('Notification').create({
    recipient: this._id,
    recipientModel: 'User',
    type: 'return',
    message: `Return requested for "${itemName}" in order ${order._id}. Status: ${refund.status}.`,
  });

  return refund;
};

// ---------------- Admin capabilities ----------------

userSchema.methods.approveAccount = function (userId) {
  assertRole(this, 'Admin');
  return User.findByIdAndUpdate(userId, { accountType: 'Active' }, { new: true });
};
userSchema.methods.denyAccount = function (userId) {
  assertRole(this, 'Admin');
  return User.findByIdAndUpdate(userId, { accountType: 'Banned' }, { new: true });
};
userSchema.methods.banAccount = function (userId) {
  assertRole(this, 'Admin');
  return User.findByIdAndUpdate(userId, { accountType: 'Banned' }, { new: true });
};
userSchema.methods.approveListing = function (listingId) {
  assertRole(this, 'Admin');
  return mongoose.model('Listing').findByIdAndUpdate(listingId, { status: 'Active' }, { new: true });
};
userSchema.methods.viewAccounts = function () {
  assertRole(this, 'Admin');
  return User.find().lean();
};
userSchema.methods.viewSiteOverview = async function () {
  assertRole(this, 'Admin');
  const [users, listings, orders] = await Promise.all([
    User.countDocuments(),
    mongoose.model('Listing').countDocuments(),
    mongoose.model('Order').countDocuments(),
  ]);
  return { users, listings, orders };
};

// viewOrders() : orders relevant to this user.
// Buyer role -> orders they purchased; Seller role -> orders containing their
// items; both -> the union (dual-role users see everything they touch).
userSchema.methods.viewOrders = function () {
  const Order = mongoose.model('Order');
  const isBuyer = this.hasRole('Buyer');
  const isSeller = this.hasRole('Seller');
  if (isBuyer && isSeller) {
    return Order.find({ $or: [{ buyer: this._id }, { 'items.seller': this._id }] });
  }
  if (isBuyer) return Order.find({ buyer: this._id });
  if (isSeller) return Order.find({ 'items.seller': this._id });
  throw Object.assign(new Error('Forbidden'), { status: 403 });
};

const User = mongoose.model('User', userSchema, 'users');

// ---------------- Populate aliases ----------------
// The old discriminator models ('Seller', 'Buyer', 'Admin') are still
// referenced by `ref:` fields across Listing/Order/Cart/Payment and by
// Notification.refPath. Register read/write aliases bound to the SAME
// users collection so existing populate() calls keep working unchanged.
const Seller = mongoose.models.Seller || mongoose.model('Seller', userSchema.clone(), 'users');
const Buyer = mongoose.models.Buyer || mongoose.model('Buyer', userSchema.clone(), 'users');
const Admin = mongoose.models.Admin || mongoose.model('Admin', userSchema.clone(), 'users');

module.exports = { User, Seller, Admin, Buyer, addressSchema };
