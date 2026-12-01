// Overridable so alternate instances/promotions can point at another API.
const BASE_URL = process.env.API_BASE || 'https://db.msuscb.duckdns.org';

/**
 * @param {string} path
 * @param {string} token
 * @param {string} [method]
 * @param {Object} [body]
 */
async function adminRequest(path, token, method = 'GET', body = undefined) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  /** @type {RequestInit} */
  const options = { method, headers };

  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(`${BASE_URL}${path}`, options);

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw new Error(
      data?.message || data?.error || `Request failed: ${response.status}`
    );
  }

  return data;
}

/**
 * @param {string} token
 * @param {string} path
 * @param {string} id
 * @param {string} label
 */
async function mutateAndRequireResult(token, path, id, label) {
  const result = await adminRequest(path, token, 'POST');

  if (result === null || result === undefined) {
    throw new Error(`No matching ${label} found for that ID.`);
  }

  return result;
}

/** @param {string} token */
export async function getSiteOverview(token) {
  return adminRequest('/api/admin/overview', token);
}

/** @param {string} token */
export async function getAccounts(token) {
  return adminRequest('/api/admin/accounts', token);
}

/**
 * @param {string} token
 * @param {string} userId
 */
export function getUserById(token, userId) {
  return adminRequest(`/api/users/${encodeURIComponent(userId)}`, token);
}

/**
 * @param {string} token
 * @param {string} accountId
 */
export async function approveAccount(token, accountId) {
  return mutateAndRequireResult(
    token,
    `/api/admin/accounts/${encodeURIComponent(accountId)}/approve`,
    accountId,
    'account'
  );
}

/**
 * @param {string} token
 * @param {string} accountId
 */
export async function denyAccount(token, accountId) {
  return mutateAndRequireResult(
    token,
    `/api/admin/accounts/${encodeURIComponent(accountId)}/deny`,
    accountId,
    'account'
  );
}

/**
 * @param {string} token
 * @param {string} accountId
 */
export async function banAccount(token, accountId) {
  return mutateAndRequireResult(
    token,
    `/api/admin/accounts/${encodeURIComponent(accountId)}/ban`,
    accountId,
    'account'
  );
}

/**
 * @param {string} token
 * @param {string} [status]
 */
export async function getListings(token, status) {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  return adminRequest(`/api/admin/listings${query}`, token);
}

/**
 * Own listings for the logged-in user (all statuses, incl. Pending).
 * @param {string} token
 */
export async function getMyListings(token) {
  return adminRequest('/api/listings/mine', token);
}

/**
 * Public listing feed. Returns a paginated object: { total, page, limit, items }.
 *
 * @param {string} token
 * @param {string} [status]
 */
export async function getPublicListings(token, status) {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  return adminRequest(`/api/listings${query}`, token);
}

/**
 * @param {string} token
 * @param {string} listingId
 */
export async function approveListing(token, listingId) {
  return mutateAndRequireResult(
    token,
    `/api/admin/listings/${encodeURIComponent(listingId)}/approve`,
    listingId,
    'listing'
  );
}

/**
 * @param {string} token
 * @param {string} id
 * @param {Object} updates
 */
export function updateListing(token, id, updates) {
  return adminRequest(`/api/listings/${encodeURIComponent(id)}`, token, 'PATCH', updates);
}

/**
 * @param {string} token
 * @param {string} id
 */
export function removeListing(token, id) {
  return adminRequest(`/api/listings/${encodeURIComponent(id)}`, token, 'DELETE');
}

/**
 * @param {string} token
 */
export function getOrders(token) {
  return adminRequest('/api/orders', token);
}

/**
 * @param {string} token
 * @param {string} refundId
 */
export function acceptRefund(token, refundId) {
  return adminRequest(`/api/orders/refunds/${encodeURIComponent(refundId)}/accept`, token, 'POST', {});
}

/**
 * @param {string} token
 * @param {string} refundId
 * @param {string} [note]
 */
export function escalateRefund(token, refundId, note = '') {
  return adminRequest(
    `/api/orders/refunds/${encodeURIComponent(refundId)}/escalate`,
    token,
    'POST',
    { note }
  );
}

/** @param {string} token */
export function getReturns(token) {
  return adminRequest('/api/orders/returns', token);
}

/**
 * @param {string} token
 * @param {string} orderId
 * @param {string} orderItemId
 * @param {string} [reason]
 */
export function requestReturn(token, orderId, orderItemId, reason = '') {
  return adminRequest(
    `/api/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(orderItemId)}/return`,
    token,
    'POST',
    { reason }
  );
}

/**
 * Checks out the buyer's entire cart into a real Order via the existing
 * POST /api/orders/checkout endpoint. Returns the created order.
 * @param {string} token
 */
export function checkoutCart(token) {
  return adminRequest('/api/orders/checkout', token, 'POST');
}

/**
 * @param {string} token
 * @param {string} id
 */
export function getOrderById(token, id) {
  return adminRequest(`/api/orders/${encodeURIComponent(id)}`, token);
}

/**
 * @param {string} token
 * @param {string} id
 * @param {{fulfillmentState?: string, shippingInfo?: string}} updates
 */
export function updateOrderFulfillment(token, id, updates) {
  return adminRequest(`/api/orders/${encodeURIComponent(id)}`, token, 'PATCH', updates);
}

/**
 * @param {string} token
 * @param {string} listingId
 */
export function getListingById(token, listingId) {
  return adminRequest(`/api/listings/${encodeURIComponent(listingId)}`, token);
}

/**
 * @param {string} token
 */
export function getCart(token) {
  return adminRequest('/api/cart', token);
}

/**
 * @param {string} token
 * @param {string} listingId
 * @param {number} [quantity]
 */
export function addToCart(token, listingId, quantity = 1) {
  return adminRequest('/api/cart/items', token, 'POST', { listingId, quantity });
}

/**
 * @param {string} token
 * @param {string} cartItemId
 */
export function removeCartItem(token, cartItemId) {
  return adminRequest(`/api/cart/items/${encodeURIComponent(cartItemId)}`, token, 'DELETE');
}
/**
 * @typedef {Object} Notification
 * @property {string} _id
 * @property {string} message
 * @property {boolean} read
 * @property {string} createdAt
 */

/**
 * @typedef {Object} NotificationsResult
 * @property {Notification[]} notifications
 * @property {number} unreadCount
 */

/**
 * 
 * @param {string} token 
 * @returns {Promise<NotificationsResult>}
 */
export function getNotifications(token) {
  return adminRequest('/api/notifications', token);
}

/**
 * 
 * @param {string} token 
 * @param {string} notificationId  
 */
export function markNotificationRead(token, notificationId) {
  return adminRequest(`/api/notifications/${encodeURIComponent(notificationId)}/read`, token, 'PATCH');
}
/**
 * 
 * @param {string} token 
 */
export function markAllNotificationsRead(token) {
  return adminRequest('/api/notifications/read-all', token, 'PATCH');
}