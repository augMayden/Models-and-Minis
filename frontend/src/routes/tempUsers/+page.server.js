import { redirect, fail } from '@sveltejs/kit';
import { getAccounts, banAccount } from '#lib/Admin.js';

/**
 * @typedef {Object} Account
 * @property {string} [_id]
 * @property {string} [id]
 * @property {string} [username]
 * @property {string} [email]
 * @property {string} [role]
 * @property {string} [accountType]
 * @property {string} [status]
 */

/** @type {import('./$types').PageServerLoad} */
export const load = async ({ cookies, parent }) => {
  const token = cookies.get('token');

  if (!token) {
    throw redirect(303, '/login');
  }

  const imageWarning = cookies.get('userFlash') ?? '';
  if (imageWarning) cookies.delete('userFlash', { path: '/users' });

  const { user } = await parent();
  const roles = user?.roles ?? [];
  const isAdmin = roles.includes('Admin');

  if (!isAdmin) {
    return {
      users: [],
      total: 0,
      isAdmin: false,
      viewerId: user?._id ? String(user._id) : '',
      error: '',
      imageWarning
    };
  }

  try {
    const data = await getAccounts(token);
    /** @type {Account[]} */
    const items = Array.isArray(data) ? data : (data?.items ?? data?.users ?? []);
    const total = Array.isArray(data) ? items.length : (data?.total ?? items.length);

    const users = items.map((a) => ({
      _id: String(a._id ?? a.id ?? ''),
      name: a.username ?? '(no username)',
      email: a.email ?? '',
      role: a.role ?? a.accountType ?? '',
      status: a.status ?? 'Unknown',
      image: ''
    }));

    return {
      users,
      total,
      isAdmin,
      viewerId: user?._id ? String(user._id) : '',
      error: '',
      imageWarning
    };
  } catch (err) {
    return {
      users: [],
      total: 0,
      isAdmin,
      viewerId: user?._id ? String(user._id) : '',
      error: err instanceof Error ? err.message : 'Could not load users.',
      imageWarning
    };
  }
};

export const actions = {
  ban: async ({ request, cookies }) => {
    const token = cookies.get('token');
    if (!token) return fail(401, { message: 'You must be logged in.' });

    const form = await request.formData();
    const id = String(form.get('id') ?? '');
    const name = String(form.get('name') ?? 'that user');

    if (!id) return fail(400, { message: 'Missing user ID.' });

    try {
      const result = await banAccount(token, id);
      if (!result) return fail(404, { message: 'No matching user found.' });
      return { message: `"${name}" was banned.` };
    } catch (err) {
      return fail(400, {
        message: err instanceof Error ? err.message : 'Could not ban that user.'
      });
    }
  }
};