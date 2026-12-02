<script>
    /** @type {{ data: {
     * notifications: Array<{
     *     _id: string;
     *     message: string;
     *     read: boolean;
     *     createdAt: string;
     * }>, unreadCount: number 
     *     error: string
     * },
     * form: { message?: string } | null}}*/

    let { data, form } = $props();
</script>

<svelte:head>
    <title>Notifications | Models and Minis</title>
</svelte:head>

<main>
    <header>
        <h1>Notifications</h1>
        <p>View your notifications</p>
        <p> Unread: <strong>{data.unreadCount}</strong> </p>
    </header>

    <section>
        <div class="section-heading">
            <h2> Your Notifications</h2>

            {#if data.notifications.length > 0 && data.unreadCount > 0}
                <form method="POST" action="?/readAll">
                    <button type="submit">Mark all as read</button>
                </form>
            {/if}
        </div>

        {#if data.notifications.length === 0}
            <p>No notifications yet.</p>
        {:else}
            <ul>
                {#each data.notifications as notification (notification._id)}
                    <li class:unread={notification.read === false}>
                        <div>
                            <p>{notification.message}</p>
                            <p class="status"><small>{new Date(notification.createdAt).toLocaleString()}</small></p>
                        </div>

                        {#if !notification.read}
                            <form method="POST" action="?/read">
                                <input type="hidden" name="notificationId" value={notification._id} />
                                <button type="submit">Mark as read</button>
                            </form>
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}
        
    </section>
</main>

<style>
    main {
        padding: 1.5rem;
    }

    header {
        padding: 1.5rem;
        background: #f1f5f9;
        border-radius: 0.5rem;
    }

    section {
        margin-top: 1.5rem;
    }

    .section-heading {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 1rem;
        flex-wrap: wrap;
    }

    ul {
        list-style: none;
        padding: 0;
    }

    li {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 1rem;
        margin-bottom: 0.75rem;
        border: 1px solid #cbd5e1;
        border-radius: 0.5rem;
    }

    li.unread {
        background: #eff6ff;
        border-left: 4px solid #2563eb;
    }

    .status {
        font-size: 0.875rem;
        font-weight: bold;
    }

    small {
        color: #64748b;
    }

    button {
        padding: 0.5rem 0.75rem;
        cursor: pointer;

    }

    .success {
        color: green;
    }

    .error {
        color: red;
    }
</style>