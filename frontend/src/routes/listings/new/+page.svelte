<script>
  import { enhance } from '$app/forms';
  /** @type {{ form?: { title?: string; description?: string; price?: string; theme?: string; stock?: string; error?: string } | null }} */
  let { form } = $props();
</script>

<div class="max-w-xl mx-auto mt-10 p-6 bg-white rounded-lg border-gray-100">
  <h1 class="text-2xl font-bold mb-6 text-gray-800">Create a New Listing</h1>

  {#if form?.error}
    <div class="mb-4 p-3 bg-red-100 text-red-700 text-sm">
      {form.error}
    </div>
  {/if}

  <form method="POST" enctype="multipart/form-data" class="space-y-4" use:enhance>
    <div>
      <label for="title" class="block text-sm font-medium text-gray-700">Listing Title</label>
      <input
        type="text"
        id="title"
        name="title"
        value={form?.title ?? ''}
        required
        class="mt-1 block w-full px-3 py-2 border border-gray-300 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
      />
    </div>

    <div>
      <label for="theme" class="block text-sm font-medium text-gray-700">Category / Theme</label>
      <input
        type="text"
        id="theme"
        name="theme"
        value={form?.theme ?? ''}
        placeholder="e.g., wargaming, terrain, paints, mecha"
        class="mt-1 block w-full px-3 py-2 border border-gray-300 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
      />
    </div>

    <div>
      <label for="price" class="block text-sm font-medium text-gray-700">Price ($)</label>
      <input
        type="number"
        id="price"
        name="price"
        step="0.01"
        min="0"
        value={form?.price ?? ''}
        required
        class="mt-1 block w-full px-3 py-2 border border-gray-300 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
      />
    </div>

    <div>
      <label for="stock" class="block text-sm font-medium text-gray-700">Available Quantity</label>
      <input
        type="number"
        id="stock"
        name="stock"
        step="1"
        min="0"
        value={form?.stock ?? '0'}
        class="mt-1 block w-full px-3 py-2 border border-gray-300 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
      />
      <p class="mt-1 text-xs text-gray-500">How many units you have for sale. Buyers can't purchase until this is above 0 and an admin approves the listing.</p>
    </div>

    <div>
      <label for="description" class="block text-sm font-medium text-gray-700">Description</label>
      <textarea
        id="description"
        name="description"
        rows="4"
        required
        class="mt-1 block w-full px-3 py-2 border border-gray-300 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
      >{form?.description ?? ''}</textarea>
    </div>

    <div>
      <label for="image" class="block text-sm font-medium text-gray-700">Item Photo (optional)</label>
      <input
        type="file"
        id="image"
        name="image"
        accept="image/png,image/jpeg,image/webp,image/gif"
        class="mt-1 block w-full text-sm text-gray-700 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-indigo-50 file:text-indigo-700 file:text-sm file:font-medium hover:file:bg-indigo-100"
      />
      <p class="mt-1 text-xs text-gray-500">JPEG, PNG, WebP, or GIF — max 5 MB.</p>
    </div>

    <button
      type="submit"
      class="w-full py-2 px-4 border border-transparent text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
    >
      Publish Listing &rarr;
    </button>
  </form>
</div>
