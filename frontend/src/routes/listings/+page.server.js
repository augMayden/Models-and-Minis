import { redirect, fail } from '@sveltejs/kit';
import {
  getListings,
  getPublicListings,
  getMyListings,
  getAccounts,
  removeListing,
  addToCart
} from '#lib/Admin.js';

/**
 * @typedef {Object} Listing
 * @property {string} [_id]
 * @property {string} [name]
 * @property {string} [description]
 * @property {number} [price]
 * @property {string} [status]
 * @property {string | { _id?: string, username?: string }} [seller]
 * @property {string} [image]
 */
/** @type {import('./$types').PageServerLoad} */
export const load = async ({ cookies, parent }) => {
  const token = cookies.get('token');

  if (!token) {
    throw redirect(303, '/login');
  }

  // One-shot flash from the create-listing action (e.g. photo-upload warning)
  const imageWarning = cookies.get('listingFlash') ?? '';
  if (imageWarning) cookies.delete('listingFlash', { path: '/listings' });

  const { user } = await parent();
  const roles = user?.roles ?? [];
  const isAdmin = roles.includes('Admin');
  const isBuyer = roles.includes('Buyer');
  const isSeller = roles.includes('Seller');

  try {
    /** @type {Listing[]} */
    let items = [];
    let total = 0;

    if (isAdmin) {
      const data = await getListings(token);
      items = Array.isArray(data) ? data : (data?.items ?? []);
      total = Array.isArray(data) ? items.length : (data?.total ?? items.length);
    } else {
      const data = await getPublicListings(token);
      items = Array.isArray(data) ? data : (data?.items ?? []);
      total = Array.isArray(data) ? items.length : (data?.total ?? items.length);

      // Sellers also see their OWN listings in every status — Pending listings
      // never appear in the public Active-only feed.
      if (isSeller) {
        try {
          const mineData = await getMyListings(token);
          const mine = Array.isArray(mineData) ? mineData : (mineData?.items ?? []);
          const seen = new Set(items.map((/** @type {Listing} */ l) => String(l?._id)));
          for (const m2 of mine) {
            if (!seen.has(String(m2?._id))) items.push(m2);
          }
        } catch {
          /* non-fatal */
        }
      }
    }

    /** @type {Map<string, string>} */
    const names = new Map();

    if (isAdmin) {
      try {
        const accountData = await getAccounts(token);
        const accounts = Array.isArray(accountData)
          ? accountData
          : (accountData?.accounts ?? []);

        for (const a of accounts) {
          if (a?._id) names.set(String(a._id), String(a.username ?? a._id));
        }
      } catch {
        /* non-fatal */
      }
    }

    const listings = items.map((/** @type {Listing} */ l) => {
      let seller = 'Unknown seller';
      /** @type {string} */
      let sellerId = '';

      const viewerIdStr = user?._id ? String(user._id) : '';
      if (typeof l.seller === 'string') {
        sellerId = l.seller;
        seller =
          sellerId === viewerIdStr && user?.username
            ? String(user.username) // /mine payload has a bare id; own name is known
            : names.get(l.seller) ?? 'Unknown seller';
      } else if (l.seller) {
        sellerId = String(l.seller._id ?? '');
        seller = l.seller.username ?? names.get(String(l.seller._id)) ?? 'Unknown seller';
      }

      return {
        _id: String(l._id ?? ''),
        name: l.name ?? '(untitled)',
        description: l.description ?? '',
        price: l.price ?? 0,
        status: l.status ?? 'Unknown',
        seller,
        sellerId,
        isOwn: !!sellerId && sellerId === (user?._id ? String(user._id) : ''),
        image: l.image ?? ''
      };
    });

    return {
      listings,
      total,
      isAdmin,
      isBuyer,
      viewerId: user?._id ? String(user._id) : '',
      error: '',
      imageWarning
    };
  } catch (err) {
    return {
      listings: [],
      total: 0,
      isAdmin,
      isBuyer,
      viewerId: user?._id ? String(user._id) : '',
      error: err instanceof Error ? err.message : 'Could not load listings.',
      imageWarning
    };
  }
};

export const actions = {
  remove: async ({ request, cookies }) => {
    const token = cookies.get('token');
    if (!token) return fail(401, { message: 'You must be logged in.' });

    const form = await request.formData();
    const id = String(form.get('id') ?? '');
    const name = String(form.get('name') ?? 'that listing');

    if (!id) return fail(400, { message: 'Missing listing ID.' });

    try {
      const result = await removeListing(token, id);
      if (!result) return fail(404, { message: 'No matching listing found.' });
      return { message: `"${name}" was removed.` };
    } catch (err) {
      return fail(400, {
        message: err instanceof Error ? err.message : 'Could not remove that listing.'
      });
    }
  },

  addToCart: async ({ request, cookies }) => {
    const token = cookies.get('token');
    if (!token) return fail(401, { message: 'You must be logged in.' });

    const form = await request.formData();
    const listingId = String(form.get('listingId') ?? '');
    const name = String(form.get('name') ?? 'item');

    if (!listingId) return fail(400, { message: 'Missing listing ID.' });

    try {
      await addToCart(token, listingId, 1);
      return { message: `"${name}" added to your cart.` };
    } catch (err) {
      return fail(400, {
        message: err instanceof Error ? err.message : 'Could not add that item to your cart.'
      });
    }
  }
};
