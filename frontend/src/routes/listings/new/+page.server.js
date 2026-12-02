import { fail, redirect } from '@sveltejs/kit';

// API base override lets alternate instances (sandbox/staging) point elsewhere;
// prod falls back to the public host.
const APIBASE = process.env.API_BASE || 'https://db.msuscb.duckdns.org';

export const load = async ({ cookies }) => {
  const token = cookies.get('token');
  if (!token) {
    throw redirect(303, '/login');
  }
  return {};
};

export const actions = {
  default: async ({ request, cookies }) => {
    const token = cookies.get('token');

    if (!token) {
      return fail(401, { error: 'You must be logged in to create a listing.' });
    }

    const data = await request.formData();
    const title = data.get('title');
    const description = data.get('description');
    const price = data.get('price');
    // The UI labels this field "Category / Theme"; the API and Mongo schema
    // call it `theme`. Sending it as `category` is rejected by the API's
    // strict field allowlist ("unknown field(s): category"), so map it here.
    const theme = (data.get('theme') ?? '').toString().trim();
    // New listings default to status "Pending"; stock is what makes them
    // purchasable once an admin approves them (isAvailable() = Active && stock > 0).
    const stockRaw = data.get('stock');
    const stock = stockRaw === null || stockRaw === '' ? 0 : Number(stockRaw);
    const image = data.get('image'); // File or null

    // Snapshot submitted values so the form can be repopulated on failure.
    const formState = { title, description, price, theme, stock: stockRaw ?? '' };

    if (!title || !description || !price) {
      return fail(400, { ...formState, error: 'Title, description, and price are required.' });
    }
    if (!Number.isInteger(stock) || stock < 0) {
      return fail(400, { ...formState, error: 'Stock must be a whole number of 0 or more.' });
    }

    let listingID;
    let imageWarning = '';

    try {
      const response = await fetch(`${APIBASE}/api/listings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}` // Pass the JWT cookie to authorize the seller
        },
        body: JSON.stringify({
          name: title,
          description,
          price: Number(price),
          theme, // API/schema field is `theme` (shown in the UI as "Category / Theme")
          stock
        })
      });

      const responseText = await response.text();
      let result;

      try {
        result = JSON.parse(responseText);
      } catch {
        result = { message: 'Invalid response from server' };
      }

      if (!response.ok) {
        return fail(400, {
          ...formState,
          error: result.message || result.error || 'Failed to create listing.'
        });
      }

      listingID = result._id || result.id;

      if (!listingID) {
        return fail(500, { ...formState, error: 'Listing created, but no ID was returned.' });
      }

      // Forward the photo (if any) to the image-upload endpoint.
      // Non-fatal: the listing already exists, so failing hard here would make
      // the user resubmit and create a duplicate. Report and redirect instead.
      if (image && typeof image === 'object' && image.size > 0) {
        const imgForm = new FormData();
        imgForm.append('image', image, image.name);
        const imgRes = await fetch(`${APIBASE}/api/listings/${listingID}/image`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` },
          body: imgForm
        });
        if (!imgRes.ok) {
          const imgErr = await imgRes.json().catch(() => ({}));
          imageWarning = `Listing published, but the photo upload failed${imgErr.error ? `: ${imgErr.error}` : '.'}`;
        }
      }
    } catch (err) {
      console.error('Listing creation error:', err);
      return fail(500, {
        ...formState,
        error: 'Unable to connect to the server.'
      });
    }

    cookies.set('listingFlash', imageWarning, { path: '/listings', maxAge: 10 });
    throw redirect(303, `/listings/${listingID}`);
  }
};
