<script>
  let { data, form } = $props();
  const user = $derived(data.user ?? {});
  const flash = $derived(data.flash ?? '');
  const isAdmin = $derived(Boolean(data.isAdmin));
</script>

<svelte:head>
  <title>{user.username ?? 'User'} | Users</title>
</svelte:head>

<main class="container mx-auto p-6 max-w-2xl">
  {#if flash}
    <div class="bg-amber-100 border border-amber-400 text-amber-700 px-4 py-3 rounded mb-4" role="alert">
      <span>{flash}</span>
    </div>
  {/if}

  {#if form?.error}
    <div class="error">{form.error}</div>
  {/if}

  <section class="details-card">
    <h1>{user.username ?? '(no username)'}</h1>

    {#if user.image}
      <img
        src={user.image}
        alt={user.username ?? 'User'}
        class="listing-image"
      />
    {/if}
    
    {#if user.roles?.length}
      <span class="category-badge">{user.roles.join(' + ')}</span>
    {/if}

    <p class="email">Email: {user.email ?? 'Unknown'}</p>

    {#if isAdmin}
      <p>Status: {user.status ?? 'Unknown'}</p>
    {/if}

    <p class="id-text">User ID: {user._id ?? user.id ?? ''}</p>

    <div class="actions">
      {#if isAdmin && user.status !== 'banned'}
        <form method="POST" action="?/ban">
          <input type="hidden" name="userId" value={user._id ?? user.id ?? ''} />
          <button type="submit" class="danger">ban user</button>
        </form>
      {/if}
    </div>

    <p class="back-link">
      <a href="/users">&larr; Back to all users</a>
    </p>
  </section>
</main>

<style>
  .details-card {
    margin-top: 1.5rem;
    padding: 1.5rem;
    border: 1px solid #e2e8f0;
    border-radius: 0.5rem;
    background: #fff;
  }

  h1 {
    margin-top: 0;
    font-size: 2rem;
  }

  .listing-image {
    max-width: 100%;
    max-height: 300px;
    border-radius: 8px;
    margin: 1rem 0;
    object-fit: cover;
  }

  .category-badge {
    display: inline-block;
    background: #f1f5f9;
    padding: 0.25rem 0.75rem;
    border-radius: 9999px;
    font-size: 0.875rem;
    color: #475569;
    margin-bottom: 1rem;
  }

  .email {
    white-space: pre-line;
    color: #334155;
    margin-bottom: 1rem;
  }

  .id-text {
    font-size: 0.85rem;
    color: #94a3b8;
  }

  .actions {
    display: flex;
    gap: 0.5rem;
    margin: 1.5rem 0;
  }

  .actions form {
    margin: 0;
  }

  .danger {
    background-color: #fee2e2;
    color: #b91c1c;
    border: 1px solid #fecaca;
  }

  .error {
    color: #b91c1c;
    background: #fef2f2;
    padding: 0.75rem;
    border-radius: 0.375rem;
    margin-bottom: 1rem;
  }

  .back-link {
    margin-top: 2rem;
  }
</style>