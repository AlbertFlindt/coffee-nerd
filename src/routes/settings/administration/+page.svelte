<script lang="ts">
  // Administration: opened from Settings, for the administrator only. The accounts on the server,
  // oldest first, and the backup of the whole server. Built without a design, from the Settings rows.
  import { resolve } from '$app/paths';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const line = (account: { isAdmin: boolean; you: boolean }) =>
    [account.you ? 'You' : null, account.isAdmin ? 'Administrator' : 'Account']
      .filter(Boolean)
      .join(' · ');
</script>

<svelte:head><title>Administration · Coffee Nerd</title></svelte:head>

<header>
  <a class="back cn-tap" href={resolve('/settings')} aria-label="Back to Settings">
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"></path></svg
    >
  </a>
  <h1 class="cn-type-title">Administration</h1>
</header>

<main>
  <section aria-labelledby="accounts-title">
    <h2 id="accounts-title" class="cn-label">Accounts</h2>
    <ul>
      {#each data.accounts as account (account.id)}
        <li class="account">
          <span class="account-name">{account.name}</span>
          <span class="account-line">{line(account)}</span>
        </li>
      {/each}
    </ul>
  </section>

  <section class="backup" aria-labelledby="backup-title">
    <h2 id="backup-title" class="cn-label">Backup</h2>
    <!-- A plain form, so the browser saves the file and the page stays. -->
    <form method="POST" action="/settings/backup">
      <button class="row cn-tap" type="submit">
        <span class="row-name">Download backup</span>
        <span class="row-line">Every account on this server as one file, to keep safe</span>
      </button>
    </form>
  </section>
</main>

<style>
  header {
    display: grid;
    grid-template-columns: 48px 1fr;
    align-items: center;
    height: 60px;
    flex: none;
    padding: 0 var(--space-3) 0 var(--space-2);
  }

  .back {
    width: var(--touch-min);
    height: var(--touch-min);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-sm);
    color: var(--ink);
  }

  h1,
  h2 {
    margin: 0;
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-2) var(--space-5) var(--space-3);
  }

  section {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  section.backup {
    flex: none;
  }

  /* Only the list scrolls, without a visible scrollbar. */
  ul {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .account,
  .row {
    width: 100%;
    min-height: 64px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    border: none;
    background: var(--surface);
    color: var(--ink);
    text-align: left;
  }

  .row {
    align-items: flex-start;
  }

  .account-name,
  .row-name {
    font-size: 15px;
    font-weight: 600;
  }

  .account-line,
  .row-line {
    font-size: 13px;
    color: var(--ink-muted);
  }
</style>
