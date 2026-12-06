<script lang="ts">
  // Administration: opened from Settings, for the administrator only. The accounts on the server,
  // oldest first, "Add an account" with the new account's one-time password shown once, and the backup
  // of the whole server. Built without a design, from the Settings rows and fields.
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import TextField from '#lib/components/TextField.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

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

  <section class="add" aria-labelledby="add-title">
    <h2 id="add-title" class="cn-label">Add an account</h2>
    {#if form?.added}
      <!-- Shown this once: the server keeps only its hash. -->
      <div class="added" role="status">
        <p class="added-name">One-time password for {form.added.name}</p>
        <p class="cn-type-title password">{form.added.oneTimePassword}</p>
        <p class="added-line">
          Give it to {form.added.name} in person. {form.added.name} signs in with it, then chooses a password
          of their own. It is shown only this once.
        </p>
      </div>
      <a class="cn-btn-secondary cn-tap done" href={resolve('/settings/administration')}>Done</a>
    {:else}
      <form method="POST" action="?/add" use:enhance>
        <TextField
          label="Name"
          id="new-account-name"
          name="name"
          autocomplete="off"
          maxlength={60}
          required
          value={form?.name ?? ''}
        />
        {#if form?.error}
          <p class="problem" role="alert">{form.error}</p>
        {/if}
        <button class="cn-btn-secondary cn-tap" type="submit">Add an account</button>
      </form>
    {/if}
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

  section.backup,
  section.add {
    flex: none;
  }

  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .added {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .added p {
    margin: 0;
  }

  .added-name {
    font-size: 15px;
    font-weight: 600;
  }

  /* Easy to read aloud and to select whole. */
  .password {
    letter-spacing: 0.04em;
    user-select: all;
    overflow-wrap: anywhere;
  }

  .added-line,
  .problem {
    font-size: 13px;
    line-height: 1.4;
    color: var(--ink-muted);
  }

  .problem {
    margin: 0;
    color: var(--ink-soft);
  }

  .done {
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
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
