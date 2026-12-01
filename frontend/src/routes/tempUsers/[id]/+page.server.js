import { error, fail, redirect } from '@sveltejs/kit';

const API_BASE = 'https://db.msuscb.duckdns.org';

export const load = async ({ params, cookies, parent, fetch }) => {
  const { id } = params;
  const token = cookies.get('token');

  if (!token) {
    throw redirect(303, '/login');
  }

  const flash = cookies.get('userFlash') || '';
  if (flash) {
    cookies.delete('userFlash', { path: '/users' });
  }

  try {
    const response = await fetch(`${API_BASE}/api/users/${id}`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!response.ok) {
      throw error(response.status, 'User not found');
    }

    const payload = await response.json();
    const raw = payload?.user ?? payload;

    const user = {
      ...raw,
      _id: String(raw?._id ?? raw?.id ?? id),
      username: raw?.username ?? raw?.name ?? '(no username)',
      email: raw?.email ?? '',
      role: raw?.role ?? raw?.accountType ?? '',
      status: raw?.status ?? 'Unknown'
    };

    const { user: currentUser } = await parent();
    const role = currentUser?.role ?? '';
    const isAdmin = role === 'Admin';
    const isBuyer = role === 'Buyer';
    const isSeller = role === 'Seller';

    return {
      user,
      flash,
      isAdmin,
      isBuyer,
      isSeller
    };
  } catch (/** @type {any} */ err) {
    if (err?.status) throw err;
    throw error(500, 'Failed to load user details.');
  }
};

export const actions = {
  ban: async ({ request, cookies, fetch }) => {
    const token = cookies.get('token');
    if (!token) return fail(401, { error: 'You must be logged in to ban user' });

    const data = await request.formData();
    const userId = data.get('userId');

    try {
      const response = await fetch(`${API_BASE}/api/users/${userId}/ban`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'banned' })
      });

      if (!response.ok) {
        return fail(400, { error: 'Failed to ban user.' });
      }
    } catch {
      return fail(500, { error: 'Network error while banning user.' });
    }

    throw redirect(303, '/users');
  }
};