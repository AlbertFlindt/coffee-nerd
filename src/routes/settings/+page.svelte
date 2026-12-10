<script lang="ts">
  // Settings: opened by the gear on Home. The dose, yield and time steps, the
  // exports and the import, single sign-on when the server has it, Administration for the
  // administrator, "Sign out", which ends this device's session, and the version. Built without a design.
  // Signing out clears the phone, and asks first while shots wait to be sent.
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
  import { STEP_CHOICES, type StepName } from '#lib/domain/settings.ts';
  import { decimalsForStep, formatQuantity } from '#lib/domain/units.ts';
  import { versionText } from '#lib/domain/version.ts';
  import { clearWaiting, waiting } from '#lib/shot-queue.svelte.ts';
  import { forgetDrafts } from '#lib/shot-draft.ts';
  import type { SubmitFunction } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let asking = $state(false);
  let leaving = $state(false);
  const count = $derived(waiting.entries.filter((e) => e.ownerId === data.userId).length);

  const STEPS: { name: StepName; label: string; unit: string }[] = [
    { name: 'dose', label: 'Dose', unit: 'g' },
    { name: 'yield', label: 'Yield', unit: 'g' },
    { name: 'time', label: 'Time', unit: 's' }
  ];
  const DATA = [
    {
      action: '/settings/export-shots',
      name: 'Export shots',
      line: 'A spreadsheet file (CSV), one row per shot'
    },
    {
      action: '/settings/export-everything',
      name: 'Export everything',
      line: 'All your data as a JSON file'
    }
  ];

  // "Import everything" sends the file as soon as it is chosen.
  let importing = $state(false);
  let importProblem = $state<string | null>(null);
  const imported = $derived(form && 'imported' in form ? form.imported : null);
  const importLine = $derived(
    importing
      ? 'Importing…'
      : (importProblem ??
          (imported
            ? `Imported ${imported.shots === 1 ? '1 shot' : `${imported.shots} shots`} and ${imported.beans === 1 ? '1 bean' : `${imported.beans} beans`}`
            : data.journalEmpty
              ? 'Move your journal from another Coffee Nerd'
              : 'Add what this journal doesn’t have yet from an export'))
  );

  const sendImport: SubmitFunction = () => {
    importing = true;
    importProblem = null;
    return async ({ result, update }) => {
      importing = false;
      if (result.type === 'failure') importProblem = String(result.data?.problem ?? '');
      else if (result.type === 'error')
        importProblem =
          result.status === 413
            ? 'This file is too big for the server. Nothing was changed.'
            : 'This file could not be imported. Nothing was changed.';
      await update({ reset: true });
    };
  };

  async function signOut(event: SubmitEvent) {
    event.preventDefault();
    if (count > 0 && !asking) {
      asking = true;
      return;
    }
    leaving = true;
    const response = await fetch('/logout', { method: 'POST' }).catch(() => null);
    // Signed out: the server sends the sign-in page. Only then is the phone cleared, so a sign-out
    // that could not reach the server deletes nothing (the "Offline" line says why).
    if (response?.redirected) {
      await clearWaiting(data.userId);
      forgetDrafts(data.userId);
      location.replace(response.url);
      return;
    }
    leaving = false;
    asking = false;
  }
</script>

<svelte:head><title>Settings · Coffee Nerd</title></svelte:head>

<header>
  <a class="back cn-tap" href={resolve('/')} aria-label="Back to Home">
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
  <h1 class="cn-type-title">Settings</h1>
</header>

<main>
  <section aria-labelledby="steps-title">
    <h2 id="steps-title" class="cn-label">Steps</h2>
    <p class="cn-caption hint">What one tap on − or + changes on the shot form</p>
    <div class="cn-card steps">
      {#each STEPS as { name, label, unit } (name)}
        <form class="step" method="POST" action="?/steps" use:enhance>
          <input type="hidden" name="name" value={name} />
          <span class="step-name" id="step-{name}">{label}</span>
          <div class="cn-seg" role="radiogroup" aria-labelledby="step-{name}">
            {#each STEP_CHOICES[name] as step (step)}
              <button
                type="submit"
                name="step"
                value={step}
                role="radio"
                aria-checked={data.steps[name] === step}
                >{formatQuantity(step, { decimals: decimalsForStep(step), unit })}</button
              >
            {/each}
          </div>
        </form>
      {/each}
    </div>
  </section>

  <section aria-labelledby="data-title">
    <h2 id="data-title" class="cn-label">Your data</h2>
    <div class="cn-group rows">
      <!-- Plain forms, so the browser saves the file and the page stays. -->
      {#each DATA as { action, name, line } (action)}
        <form method="POST" {action}>
          <button class="data cn-tap" type="submit">
            <span class="data-name">{name}</span>
            <span class="data-line">{line}</span>
          </button>
        </form>
      {/each}
      <form method="POST" action="?/import" enctype="multipart/form-data" use:enhance={sendImport}>
        <label class="data cn-tap" class:off={importing}>
          <span class="data-name">Import everything</span>
          <span class="data-line" class:problem={!!importProblem} role="status">{importLine}</span>
          <input
            class="file"
            type="file"
            name="file"
            accept=".json,application/json"
            disabled={importing}
            onchange={(event) => event.currentTarget.form?.requestSubmit()}
          />
        </label>
      </form>
      <a class="data cn-tap" href={resolve('/settings/api')}>
        <span class="data-name">API token</span>
        <span class="data-line">For Home Assistant: your last shot and grams left</span>
      </a>
    </div>
  </section>

  <section aria-labelledby="sign-in-title">
    <h2 id="sign-in-title" class="cn-label">Sign-in</h2>
    <div class="cn-group rows">
      {#if data.passwords}
        <a class="data cn-tap" href={resolve('/settings/password')}>
          <span class="data-name">Change password</span>
          <span class="data-line">Asks for your current one first</span>
        </a>
      {/if}
      {#if data.signIn}
        {@const { oidc, proxy } = data.signIn}
        {#if oidc}
          <!-- Linking leaves for the provider, so a plain form; unlinking stays on the page. -->
          {#if oidc.linked}
            <form method="POST" action="?/unlinkOidc" use:enhance>
              <button class="data cn-tap" type="submit">
                <span class="data-name">Unlink {oidc.name}</span>
                <span class="data-line">Linked: you can sign in with {oidc.name}</span>
              </button>
            </form>
          {:else}
            <form method="POST" action="?/linkOidc">
              <button class="data cn-tap" type="submit">
                <span class="data-name">Link {oidc.name}</span>
                <span class="data-line">Sign in with {oidc.name} instead of your password</span>
              </button>
            </form>
          {/if}
        {/if}
        {#if proxy}
          {#if proxy.linked}
            <form method="POST" action="?/unlinkProxy" use:enhance>
              <button class="data cn-tap" type="submit">
                <span class="data-name">Unlink sign-in proxy</span>
                <span class="data-line">Linked: your proxy signs you in as {proxy.linked}</span>
              </button>
            </form>
          {:else if proxy.seen}
            <form method="POST" action="?/linkProxy" use:enhance>
              <button class="data cn-tap" type="submit">
                <span class="data-name">Link sign-in proxy</span>
                <span class="data-line">Sign in whenever your proxy names you {proxy.seen}</span>
              </button>
            </form>
          {:else}
            <div class="data off">
              <span class="data-name">Sign-in proxy</span>
              <span class="data-line">Open Coffee Nerd through your proxy to link it</span>
            </div>
          {/if}
        {/if}
      {/if}
      {#if data.signInProblem}
        <p class="data-line problem" role="alert">{data.signInProblem}</p>
      {/if}
    </div>
  </section>

  {#if data.administrator}
    <section aria-labelledby="administration-title">
      <h2 id="administration-title" class="cn-label">Administration</h2>
      <div class="cn-group rows">
        <a class="data cn-tap" href={resolve('/settings/administration')}>
          <span class="data-name">Accounts and backup</span>
          <span class="data-line">Who uses this server, and a copy of it all</span>
        </a>
      </div>
    </section>
  {/if}

  <form class="sign-out" method="POST" action="/logout" onsubmit={signOut}>
    <button class="cn-btn-secondary cn-tap" type="submit" disabled={leaving}>Sign out</button>
  </form>
  <p class="version cn-caption">{versionText(__APP_VERSION__)}</p>
</main>

{#if asking}
  <!-- Not designed yet; the wording is approved by screenshot. -->
  <ConfirmDialog label="Sign out" closeLabel="Stay signed in" onclose={() => (asking = false)}>
    <h2 class="cn-type-heading sheet-title">
      {count === 1 ? '1 shot is' : `${count} shots are`} still waiting to send
    </h2>
    <p class="note cn-type-body">
      Signing out deletes {count === 1 ? 'it' : 'them'} from the phone. Stay signed in and open the app
      with a connection to send {count === 1 ? 'it' : 'them'} first.
    </p>
    <form method="POST" action="/logout" class="actions" onsubmit={signOut}>
      <button class="cn-btn-danger cn-tap-strong" type="submit" disabled={leaving}
        >Sign out and delete</button
      >
      <button class="cn-btn-primary cn-tap-strong" type="button" onclick={() => (asking = false)}
        >Stay signed in</button
      >
    </form>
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

  h1 {
    margin: 0;
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-2) var(--space-5) var(--space-3);
    /* On a phone with less height (an installed app below the status bar, single sign-on rows,
       Administration) the rows scroll, so Sign out and the version stay within reach. */
    overflow-y: auto;
    scrollbar-width: none;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  /* As GroupCard heads: the rows that belong together share a card under them. */
  h2 {
    margin: 0 4px;
    font-size: 15px;
    line-height: 20px;
    font-weight: 700;
    color: var(--ink);
  }

  .steps {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    border-radius: var(--radius-xl);
  }

  .rows {
    display: flex;
    flex-direction: column;
  }

  .hint {
    margin: -4px 4px 0;
  }

  .step {
    display: grid;
    grid-template-columns: 64px 1fr;
    align-items: center;
    gap: var(--space-2);
  }

  .step-name {
    font-size: 15px;
    font-weight: 600;
  }

  .data {
    width: 100%;
    min-height: 64px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 2px;
    padding: var(--space-2) var(--space-4);
    border: none;
    border-radius: var(--radius-xl);
    background: transparent;
    color: var(--ink);
    text-align: left;
    text-decoration: none;
  }

  .data-name {
    font-size: 15px;
    font-weight: 600;
  }

  .data-line {
    font-size: 13px;
    color: var(--ink-muted);
  }

  .data-line.problem {
    color: var(--ink-soft);
  }

  p.problem {
    margin: 0;
    padding: 0 var(--space-4) var(--space-2);
  }

  /* The file picker opens from the whole row; the input itself is not drawn. */
  .file {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }

  .data.off {
    cursor: default;
  }

  .data.off .data-name {
    color: var(--ink-muted);
  }

  /* The version sits at the bottom of the page. */
  .version {
    margin: auto 0 0;
    color: var(--ink-muted);
    text-align: center;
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
</style>
