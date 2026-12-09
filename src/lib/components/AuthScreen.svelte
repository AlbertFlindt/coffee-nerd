<script lang="ts">
  // Layout for the sign-in and "Create your account" pages: the logo beside the name as in the Home
  // banner, larger, then the page title, the fields, and one full-width primary action at the bottom
  // with a quiet note under it.
  import type { Snippet } from 'svelte';
  import logo from '../../../design-system/logo/coffee-nerd-mark.svg';

  let {
    title,
    intro,
    action,
    note,
    error,
    upload = false,
    alternative,
    children
  }: {
    title: string;
    intro: string;
    /** The primary action; none when the page has no form to send (password sign-in off). */
    action?: string;
    /** One caption under the primary action. */
    note: string;
    error?: string;
    /** The form sends a file (moving a journal in on first run). */
    upload?: boolean;
    /** Another way in, under the primary action (single sign-on). */
    alternative?: Snippet;
    children?: Snippet;
  } = $props();
</script>

<form method="POST" class="screen" enctype={upload ? 'multipart/form-data' : undefined}>
  <div class="brand">
    <img src={logo} width="64" height="64" alt="" />
    <p class="name">Coffee Nerd</p>
    <p class="cn-type-body tagline">Data that backs up the home barista</p>
  </div>

  <!-- The form is the screen's HeroCard, under the logo. -->
  <div class="body cn-hero">
    <hgroup>
      <h1 class="cn-type-title">{title}</h1>
      <p class="cn-type-body intro">{intro}</p>
    </hgroup>
    {#if children}
      <div class="fields">
        {@render children()}
      </div>
    {/if}
  </div>
  <div class="spacer"></div>

  <div class="bottom">
    {#if error}
      <p class="problem" role="alert">{error}</p>
    {/if}
    {#if action}
      <button class="cn-btn-primary cn-tap-strong" type="submit">{action}</button>
    {/if}
    {@render alternative?.()}
    <p class="cn-type-caption note">{note}</p>
  </div>
</form>

<style>
  .screen {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: 0 var(--space-5) var(--space-5);
  }

  .brand {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    padding: 48px 0 32px;
    text-align: center;
  }

  .brand p,
  hgroup p,
  h1 {
    margin: 0;
  }

  .name {
    font-size: 26px;
    line-height: 32px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .tagline,
  .intro {
    color: var(--ink-soft);
  }

  /* A little less inside than other heroes, so a choice like "Restore backup" keeps one line. */
  .body {
    flex: none;
    padding: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  /* On the hero the fields and choices sit one step darker. */
  .body :global(.field),
  .body :global(.cn-seg) {
    background: var(--bg);
  }

  /* Each choice keeps one line ("Restore backup"): no padding beyond its column. */
  .body :global(.cn-seg button) {
    padding: 0;
  }

  .spacer {
    flex: 1;
    min-height: var(--space-5);
  }

  hgroup {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .bottom {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .problem {
    margin: 0;
    text-align: center;
    font-size: 13px;
    line-height: 1.4;
    color: var(--ink-soft);
  }

  .note {
    margin: 0;
    text-align: center;
    color: var(--ink-muted);
  }
</style>
