<script lang="ts">
  // Settings › Change password: the current password, then the new one twice, each with the show/hide
  // button. Built without a design, from the Administration page header and the sign-in fields.
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import PasswordField from '#lib/components/PasswordField.svelte';
  import type { PageProps } from './$types';

  let { form }: PageProps = $props();
</script>

<svelte:head><title>Change password · Coffee Nerd</title></svelte:head>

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
  <h1 class="cn-type-title">Change password</h1>
</header>

<form method="POST" use:enhance>
  <div class="fields">
    <PasswordField
      label="Current password"
      id="current"
      name="current"
      autocomplete="current-password"
      required
    />
    <PasswordField
      label="New password"
      hint="At least 8 characters"
      id="password"
      name="password"
      autocomplete="new-password"
      minlength={8}
      required
    />
    <PasswordField
      label="New password again"
      id="repeat"
      name="repeat"
      autocomplete="new-password"
      required
    />
  </div>

  <div class="bottom">
    {#if form?.changed}
      <p class="done" role="status">Password changed. Your other devices are signed out.</p>
    {:else if form?.error}
      <p class="problem" role="alert">{form.error}</p>
    {/if}
    <button class="cn-btn-primary cn-tap-strong" type="submit">Change password</button>
    <p class="cn-type-caption note">Changing it signs out your other devices, not this one.</p>
  </div>
</form>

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

  form {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: var(--space-5);
    padding: var(--space-2) var(--space-5) var(--space-5);
  }

  .fields,
  .bottom {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .problem,
  .done,
  .note {
    margin: 0;
    text-align: center;
  }

  .problem,
  .done {
    font-size: 13px;
    line-height: 1.4;
    color: var(--ink-soft);
  }

  .note {
    color: var(--ink-muted);
  }
</style>
