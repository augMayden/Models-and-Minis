<script>
    let { data } = $props();
</script>

<svelte:head>
    <title>Notifications | Models and Minis</title>
</svelte:head>

<main>
    <header>
        <h1>Notifications</h1>
        <p>View your notifications</p>
    </header>

    <section>
        <h2> Your Notifications</h2>

        <p>Your notifications will appear here.</p>
    </section>
    
    <section>
        <p>You have {data.notifications.length} notifications.</p>
        <ul>
            {#each data.notifications as notification}
                <li>{notification.message}</li>
            {/each}
        </ul>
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
</style>