<script lang="ts">
  import { resolve } from '$app/paths';
  import AuthScreen from '#lib/components/AuthScreen.svelte';
  import PasswordField from '#lib/components/PasswordField.svelte';
  import TextField from '#lib/components/TextField.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Sign in · Coffee Nerd</title></svelte:head>

<AuthScreen
  title="Sign in"
  intro="Welcome back. Your journal is where you left it."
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

<style>
  .sso {
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
  }
</style>
