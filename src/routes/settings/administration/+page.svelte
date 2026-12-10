<script lang="ts">
  // Administration: opened from Settings, for the administrator only. The accounts on the server,
  // oldest first (tap one to give it a one-time password or remove it with its journal), "Add an
  // account" with the new account's one-time password shown once, the sign-in options when the server
  // has single sign-on, and the backup of the whole server: download it, or restore one (after a
  // confirmation; the server signs every device out, this one too); the automatic backups open in a
  // dialog listing the kept ones, each to download or restore. Built without a design, from the Settings
  // rows and fields and the switch of the shot form's setup rows; the confirmations are the
  // ConfirmDialog of deleting a shot.
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
  import TextField from '#lib/components/TextField.svelte';
  import type { SubmitFunction } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  type Account = PageProps['data']['accounts'][number];
  /** The account whose row was tapped: a confirmation asks before anything changes. */
  let chosen = $state<Account | null>(null);
  /** What the dialog for `chosen` shows: the choices, then the confirmation of one. */
  let step = $state<'choose' | 'oneTime' | 'remove'>('choose');

  function choose(account: Account) {
    chosen = account;
    // With password sign-in off a one-time password could not be used: removing is the one choice.
    step = data.passwords ? 'choose' : 'remove';
  }

  const shotCount = (n: number) => (n === 1 ? '1 shot' : `${n} shots`);

  const line = (account: Account) =>
    [
      account.you ? 'You' : null,
      account.isAdmin ? 'Administrator' : 'Account',
      account.waiting ? 'Has not chosen a password yet' : null
    ]
      .filter(Boolean)
      .join(' · ');

  // A one-time password just made, for a new account or another one: shown this once.
  const shown = $derived(form?.added ?? form?.given ?? null);

  /** The backup file picked to restore: the confirmation names it before anything is sent. */
  let restoreInput = $state<HTMLInputElement | null>(null);
  let restoreFile = $state<string | null>(null);
  let tooBig = $state(false);
  let restoring = $state(false);

  const megabytes = (bytes: number) => `${Math.floor(bytes / 1024 / 1024)} MB`;

  function backupChosen() {
    const file = restoreInput?.files?.[0];
    // adapter-node refuses a bigger request before the app could say why.
    tooBig = !!file && file.size > data.restoreLimit - 64 * 1024;
    restoreFile = file && !tooBig ? file.name : null;
    if (tooBig && restoreInput) restoreInput.value = '';
  }

  function keepCurrent() {
    restoreFile = null;
    if (restoreInput) restoreInput.value = '';
  }

  // Restored: every device is signed out, this one too. A full page load to signing in, so nothing of
  // the earlier database stays in this page or in what the phone keeps.
  const restore: SubmitFunction = () => {
    restoring = true;
    return async ({ result, update }) => {
      if (result.type === 'redirect') {
        location.assign(result.location);
        return;
      }
      restoring = false;
      keepCurrent();
      await update();
    };
  };

  type Kept = PageProps['data']['automatic']['backups'][number];
  /** The automatic backups dialog: the list, then one backup's choices, then the confirmation. */
  let automaticOpen = $state(false);
  let picked = $state<Kept | null>(null);
  let confirmKept = $state(false);

  function closeAutomatic() {
    automaticOpen = false;
    picked = null;
    confirmKept = false;
  }

  const automaticLine = $derived.by(() => {
    const { backups, next } = data.automatic;
    const kept = backups.length === 1 ? '1 kept' : `${backups.length} kept`;
    if (!next) return kept;
    return backups.length ? `${kept} · next ${next}` : `The first one ${next}`;
  });

  const restoreKept: SubmitFunction = () => {
    restoring = true;
    return async ({ result, update }) => {
      if (result.type === 'redirect') {
        location.assign(result.location);
        return;
      }
      restoring = false;
      closeAutomatic();
      await update();
    };
  };

  const close: SubmitFunction =
    () =>
    async ({ update }) => {
      chosen = null;
      await update();
    };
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
    <ul class="cn-group">
      {#each data.accounts as account (account.id)}
        <li>
          <button class="account cn-tap" type="button" onclick={() => choose(account)}>
            <span class="account-name">{account.name}</span>
            <span class="account-line">{line(account)}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if form?.accountError}
      <p class="problem" role="alert">{form.accountError}</p>
    {:else if form?.removed}
      <p class="problem" role="status">{form.removed.name} and their journal are removed.</p>
    {/if}
  </section>

  {#if data.signIn}
    <section class="sign-in" aria-labelledby="sign-in-title">
      <h2 id="sign-in-title" class="cn-label">Sign-in</h2>
      <form method="POST" action="?/passwords" use:enhance>
        <input type="hidden" name="on" value={data.passwords ? 'off' : 'on'} />
        <div class="cn-row switch-row" class:off={!data.passwords}>
          <span class="switch-name">
            <span class="cn-row__label" id="passwords-label">Sign in with a password</span>
            <span class="cn-caption">
              {#if !data.passwords}
                Off: only single sign-on signs in
              {:else if data.signIn.mayTurnOff}
                On, beside single sign-on
              {:else}
                Link single sign-on to your account in Settings to turn this off
              {/if}
            </span>
          </span>
          <button
            type="submit"
            class="cn-switch"
            role="switch"
            aria-checked={data.passwords}
            aria-labelledby="passwords-label"
            disabled={data.passwords && !data.signIn.mayTurnOff}
          ></button>
        </div>
      </form>
      <form method="POST" action="?/makesAccounts" use:enhance>
        <input type="hidden" name="on" value={data.signIn.makesAccounts ? 'off' : 'on'} />
        <div class="cn-row switch-row" class:off={!data.signIn.makesAccounts}>
          <span class="switch-name">
            <span class="cn-row__label" id="makes-label">Single sign-on makes accounts</span>
            <span class="cn-caption">
              {data.signIn.makesAccounts
                ? 'Someone new who signs in gets a journal of their own'
                : 'Only accounts linked in Settings sign in'}
            </span>
          </span>
          <button
            type="submit"
            class="cn-switch"
            role="switch"
            aria-checked={data.signIn.makesAccounts}
            aria-labelledby="makes-label"
          ></button>
        </div>
      </form>
      {#if form?.signInError}
        <p class="problem" role="alert">{form.signInError}</p>
      {/if}
    </section>
  {/if}

  <section class="add" aria-labelledby="add-title">
    <h2 id="add-title" class="cn-label">{form?.given ? 'One-time password' : 'Add an account'}</h2>
    {#if shown}
      <!-- Shown this once: the server keeps only its hash. -->
      <div class="added" role="status">
        <p class="added-name">One-time password for {shown.name}</p>
        <p class="cn-type-title password">{shown.oneTimePassword}</p>
        <p class="added-line">
          {#if form?.given}
            Give it to {shown.name} in person. {shown.name}'s devices are signed out; {shown.name} signs
            in with it, then chooses a new password. It is shown only this once.
          {:else}
            Give it to {shown.name} in person. {shown.name} signs in with it, then chooses a password
            of their own. It is shown only this once.
          {/if}
        </p>
      </div>
      <a class="cn-btn-secondary cn-tap done" href={resolve('/settings/administration')}>Done</a>
    {:else if !data.passwords}
      <p class="problem">
        Password sign-in is off, so a one-time password could not be used. New people get an account
        by signing in with single sign-on while “Single sign-on makes accounts” is on.
      </p>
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
    <div class="cn-group">
      <!-- A plain form, so the browser saves the file and the page stays. -->
      <form method="POST" action="/settings/backup">
        <button class="row cn-tap" type="submit">
          <span class="row-name">Download backup</span>
          <span class="row-line">Every account on this server as one file, to keep safe</span>
        </button>
      </form>
      <form
        id="restore-form"
        method="POST"
        action="?/restore"
        enctype="multipart/form-data"
        use:enhance={restore}
      >
        <label class="row file-row cn-tap">
          <span class="row-name">Restore a backup</span>
          <span class="row-line">Replace everything on this server with a backup file</span>
          <input
            class="file"
            type="file"
            name="backup"
            bind:this={restoreInput}
            onchange={backupChosen}
          />
        </label>
      </form>
      <button class="row cn-tap" type="button" onclick={() => (automaticOpen = true)}>
        <span class="row-name">Automatic backups</span>
        <span class="row-line">{automaticLine}</span>
      </button>
    </div>
    {#if data.automatic.problem}
      <p class="problem" role="alert">{data.automatic.problem}</p>
    {:else if data.automatic.note}
      <p class="problem" role="status">{data.automatic.note}</p>
    {/if}
    {#if tooBig}
      <p class="problem" role="alert">
        This backup is larger than this server takes ({megabytes(data.restoreLimit)}). Restore it
        with the steps in the README.
      </p>
    {:else if form?.restoreError}
      <p class="problem" role="alert">{form.restoreError}</p>
    {/if}
  </section>
</main>

{#if restoreFile}
  <ConfirmDialog label="Restore a backup" closeLabel="Keep it" onclose={keepCurrent}>
    <h2 class="cn-type-heading sheet-title">Restore this backup?</h2>
    <p class="note cn-type-body">
      Everything on this server is replaced by {restoreFile}: every account, journal and setting.
      The data on the server now is kept beside it as a file. Every device is signed out, this one
      too; sign in again with an account from the backup.
    </p>
    <div class="actions">
      <button
        class="cn-btn-danger cn-tap-strong"
        type="submit"
        form="restore-form"
        disabled={restoring}>{restoring ? 'Restoring…' : 'Restore backup'}</button
      >
      <button
        class="cn-btn-primary cn-tap-strong"
        type="button"
        disabled={restoring}
        onclick={keepCurrent}>Keep it</button
      >
    </div>
  </ConfirmDialog>
{:else if automaticOpen}
  <ConfirmDialog
    label={confirmKept
      ? 'Restore a backup'
      : picked
        ? `Backup of ${picked.day}`
        : 'Automatic backups'}
    closeLabel={confirmKept ? 'Keep it' : 'Close'}
    onclose={closeAutomatic}
  >
    {#if picked && confirmKept}
      <h2 class="cn-type-heading sheet-title">Restore this backup?</h2>
      <p class="note cn-type-body">
        Everything on this server is replaced by the backup of {picked.day}: every account, journal
        and setting. The data on the server now is kept beside it as a file. Every device is signed
        out, this one too; sign in again with an account from the backup.
      </p>
      <form method="POST" action="?/restoreAutomatic" class="actions" use:enhance={restoreKept}>
        <input type="hidden" name="name" value={picked.name} />
        <button class="cn-btn-danger cn-tap-strong" type="submit" disabled={restoring}
          >{restoring ? 'Restoring…' : 'Restore backup'}</button
        >
        <button
          class="cn-btn-primary cn-tap-strong"
          type="button"
          disabled={restoring}
          onclick={closeAutomatic}>Keep it</button
        >
      </form>
    {:else if picked}
      <h2 class="cn-type-heading sheet-title">Backup of {picked.day}</h2>
      <p class="note cn-type-body">
        Made at {picked.time}, {picked.size}. Download it to keep a copy away from this server, or
        restore it in place of everything on the server now.
      </p>
      <!-- A plain form, so the browser saves the file and the page stays. -->
      <form method="POST" action="/settings/backup/automatic" class="actions">
        <input type="hidden" name="name" value={picked.name} />
        <button class="cn-btn-secondary cn-tap" type="submit">Download</button>
        <button class="cn-btn-secondary cn-tap" type="button" onclick={() => (confirmKept = true)}
          >Restore this backup</button
        >
        <button class="cn-btn-quiet cn-tap" type="button" onclick={() => (picked = null)}
          >Back</button
        >
      </form>
    {:else}
      <h2 class="cn-type-heading sheet-title">Automatic backups</h2>
      <p class="note cn-type-body">
        Every night at 03:00 the server keeps a backup in the backups folder beside its data; the
        last 7 are kept.{data.automatic.next ? ` Next: ${data.automatic.next}.` : ''}
      </p>
      {#if data.automatic.backups.length}
        <ul class="kept">
          {#each data.automatic.backups as backup (backup.name)}
            <li>
              <button class="row cn-tap" type="button" onclick={() => (picked = backup)}>
                <span class="row-name">{backup.day}</span>
                <span class="row-line">{backup.line}</span>
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="note cn-type-body">None yet.</p>
      {/if}
      <div class="actions">
        <button class="cn-btn-quiet cn-tap" type="button" onclick={closeAutomatic}>Close</button>
      </div>
    {/if}
  </ConfirmDialog>
{:else if chosen?.you}
  <ConfirmDialog label="Your own password" closeLabel="Close" onclose={() => (chosen = null)}>
    <h2 class="cn-type-heading sheet-title">This is your own account</h2>
    <p class="note cn-type-body">
      Change your password in Settings. If you have forgotten it, the reset script on the server
      sets a new one.
    </p>
    <div class="actions">
      <a class="cn-btn-primary cn-tap-strong link" href={resolve('/settings/password')}
        >Change password</a
      >
      <button class="cn-btn-secondary cn-tap" type="button" onclick={() => (chosen = null)}
        >Close</button
      >
    </div>
  </ConfirmDialog>
{:else if chosen}
  <ConfirmDialog
    label={step === 'remove'
      ? 'Remove account and journal'
      : step === 'oneTime'
        ? 'Give a one-time password'
        : chosen.name}
    closeLabel={step === 'choose' ? 'Close' : 'Keep it'}
    onclose={() => (chosen = null)}
  >
    {#if step === 'choose'}
      <h2 class="cn-type-heading sheet-title">{chosen.name}</h2>
      <p class="note cn-type-body">{line(chosen)} · {shotCount(chosen.shots)}</p>
      <div class="actions">
        <button class="cn-btn-secondary cn-tap" type="button" onclick={() => (step = 'oneTime')}
          >Give a one-time password</button
        >
        <button class="cn-btn-secondary cn-tap" type="button" onclick={() => (step = 'remove')}
          >Remove account and journal</button
        >
        <button class="cn-btn-quiet cn-tap" type="button" onclick={() => (chosen = null)}
          >Close</button
        >
      </div>
    {:else if step === 'oneTime'}
      <h2 class="cn-type-heading sheet-title">Give {chosen.name} a one-time password?</h2>
      <p class="note cn-type-body">
        {chosen.name}'s password stops working and {chosen.name} is signed out on every device. {chosen.name}
        signs in with the new one, then chooses a new password.
      </p>
      <form method="POST" action="?/oneTimePassword" class="actions" use:enhance={close}>
        <input type="hidden" name="account" value={chosen.id} />
        <button class="cn-btn-danger cn-tap-strong" type="submit">Give a one-time password</button>
        <button class="cn-btn-primary cn-tap-strong" type="button" onclick={() => (chosen = null)}
          >Keep it</button
        >
      </form>
    {:else}
      <h2 class="cn-type-heading sheet-title">Remove {chosen.name} and their journal?</h2>
      <p class="note cn-type-body">
        {chosen.name}'s account and journal are deleted: {shotCount(chosen.shots)}, and every bean,
        piece of gear, routine, flavor note and setting. {chosen.name} is signed out on every device.
        This cannot be undone.
      </p>
      <form method="POST" action="?/remove" class="actions" use:enhance={close}>
        <input type="hidden" name="account" value={chosen.id} />
        <button class="cn-btn-danger cn-tap-strong" type="submit">Remove account and journal</button
        >
        <button class="cn-btn-primary cn-tap-strong" type="button" onclick={() => (chosen = null)}
          >Keep it</button
        >
      </form>
    {/if}
  </ConfirmDialog>
{/if}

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

  /* As GroupCard heads: rows that belong together share a card under them. */
  section > h2 {
    margin: 0 4px;
    font-size: 15px;
    line-height: 20px;
    font-weight: 700;
    color: var(--ink);
  }

  ul.cn-group {
    gap: 0;
  }

  .cn-group .account,
  .cn-group .row {
    min-height: 56px;
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-xl);
    background: transparent;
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
  section.add,
  section.sign-in {
    flex: none;
  }

  .switch-row {
    min-height: 64px;
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .switch-name {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .switch-row.off .cn-row__label {
    color: var(--ink-muted);
  }

  .cn-switch {
    flex: none;
  }

  .cn-switch:disabled {
    opacity: 0.5;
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

  .sheet-title {
    margin: 4px 0 0;
  }

  .note {
    margin: -8px 0 8px;
    font-size: 14px;
    line-height: 1.45;
    color: var(--ink-soft);
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .link {
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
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

  .account,
  .row {
    align-items: flex-start;
  }

  .file-row {
    position: relative;
  }

  /* The file picker opens from the whole row; the input itself is not drawn. */
  .file {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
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
