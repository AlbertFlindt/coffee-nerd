<script lang="ts">
  // Sign in: the name and password, with single sign-on under it when the server has it. With password
  // sign-in off (Administration › Sign-in) only single sign-on is offered, as the primary action.
  import { resolve } from '$app/paths';
  import AuthScreen from '#lib/components/AuthScreen.svelte';
  import PasswordField from '#lib/components/PasswordField.svelte';
  import TextField from '#lib/components/TextField.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const RESTORED = 'The backup is restored. Sign in with an account from it.';
</script>

<svelte:head><title>Sign in · Coffee Nerd</title></svelte:head>

{#if data.passwords}
  <AuthScreen
    title="Sign in"
    intro={data.restored ? RESTORED : 'Welcome back. Your journal is where you left it.'}
    action="Sign in"
    note="Forgot your password? The README shows how to reset it."
    error={form?.error ?? data.problem ?? undefined}
  >
    {#snippet alternative()}
      {#if data.oidcName}
        <a class="cn-btn-secondary cn-tap sso" href={resolve('/login/oidc')} data-sveltekit-reload
          >Sign in with {data.oidcName}</a
        >
      {/if}
    {/snippet}
    <TextField
      label="Name"
      id="name"
      name="name"
      autocomplete="username"
      required
      value={form?.name ?? ''}
    />
    <PasswordField
      label="Password"
      id="password"
      name="password"
      autocomplete="current-password"
      required
    />
  </AuthScreen>
{:else}
  <AuthScreen
    title="Sign in"
    intro={data.restored
      ? RESTORED
      : data.oidcName
        ? 'Welcome back. Your journal is where you left it.'
        : 'Open Coffee Nerd through your sign-in proxy to sign in.'}
    note="Password sign-in is off on this server."
    error={form?.error ?? data.problem ?? undefined}
  >
    {#snippet alternative()}
      {#if data.oidcName}
        <a
          class="cn-btn-primary cn-tap-strong sso"
          href={resolve('/login/oidc')}
          data-sveltekit-reload>Sign in with {data.oidcName}</a
        >
      {/if}
    {/snippet}
  </AuthScreen>
{/if}

<style>
  .sso {
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
  }
</style>
