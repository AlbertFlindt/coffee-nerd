<script lang="ts">
  // Settings › API token (docs/SPEC.md §8): what the token is for, then either "Create token", the new
  // token shown this once, or when the token was made and last used with Replace and Revoke. Built
  // without a design, from the Change password page and Administration's one-time password.
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import { clockTime, dayLabel } from '#lib/domain/journal.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const when = (at: number) =>
    `${dayLabel(at, data.now, data.timeZone)} ${clockTime(at, data.timeZone)}`;
  const shown = $derived(form && 'token' in form ? form.token : null);
  let copied = $state(false);

  async function copy(token: string) {
    // The clipboard needs a secure page (https or localhost); elsewhere the token can be selected.
    try {
      await navigator.clipboard.writeText(token);
      copied = true;
    } catch {
      copied = false;
    }
  }
</script>

<svelte:head><title>API token · Coffee Nerd</title></svelte:head>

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
  <h1 class="cn-type-title">API token</h1>
</header>

<main>
  <div class="top">
    {#if shown}
      <!-- Shown this once: the server keeps only its hash. -->
      <div class="cn-hero added" role="status">
        <span class="cn-label">Your new token</span>
        <p class="token">{shown}</p>
        <p class="line">It is shown only this once. A token made before it no longer works.</p>
      </div>
    {:else if data.token}
      <div class="cn-hero added">
        <span class="cn-label">Your token</span>
        <p class="line">
          Made {when(data.token.createdAt)} · {data.token.lastUsedAt === null
            ? 'not used yet'
            : `last used ${when(data.token.lastUsedAt)}`}
        </p>
      </div>
    {:else if form && 'revoked' in form}
      <p class="line" role="status">Token revoked: nothing can read your journal with it.</p>
    {/if}
    <p class="cn-type-body intro">
      Home Assistant and other tools can read the bean on Home, its grams left and your last shot.
      The token reads only your journal and changes nothing.
    </p>
    <!-- What it can read, as fields (docs/SPEC.md, the summary endpoint). -->
    <div class="cn-fields">
      <div class="cn-field">
        <span class="cn-field__label">Bean on Home</span>
        <span class="cn-field__value">Name, roaster, roast age, grams left, shots</span>
      </div>
      <div class="cn-field">
        <span class="cn-field__label">Last shot</span>
        <span class="cn-field__value">Bean, method, grind, dose, yield, time, score</span>
      </div>
      <div class="cn-field cn-field--wide address">
        <span class="cn-field__label">Address</span>
        <span class="cn-field__value value">{data.address}</span>
        <span class="cn-caption">Send the token as “Authorization: Bearer” and the token.</span>
      </div>
    </div>
  </div>

  <div class="bottom">
    {#if shown}
      <button class="cn-btn-primary cn-tap-strong" type="button" onclick={() => copy(shown)}
        >{copied ? 'Copied' : 'Copy token'}</button
      >
      <a class="cn-btn-secondary cn-tap done" href={resolve('/settings/api')}>Done</a>
    {:else if data.token}
      <form method="POST" action="?/create" use:enhance>
        <button class="cn-btn-primary cn-tap-strong" type="submit">Replace token</button>
      </form>
      <form method="POST" action="?/revoke" use:enhance>
        <button class="cn-btn-secondary cn-tap" type="submit">Revoke token</button>
      </form>
    {:else}
      <form method="POST" action="?/create" use:enhance>
        <button class="cn-btn-primary cn-tap-strong" type="submit">Create token</button>
      </form>
    {/if}
  </div>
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

  h1 {
    margin: 0;
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: var(--space-5);
    padding: var(--space-2) var(--space-5) var(--space-5);
  }

  .top,
  .bottom,
  .bottom form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .done {
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
  }

  .intro {
    margin: 0;
    color: var(--ink-soft);
  }

  .address,
  .added {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .value,
  .token {
    overflow-wrap: anywhere;
    user-select: all;
  }

  .token {
    margin: 0;
    font-size: 16px;
    letter-spacing: 0.02em;
  }

  .line {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--ink-soft);
  }
</style>
