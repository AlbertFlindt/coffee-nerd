<script lang="ts">
  // "Choose a new password": the account signed in with the one-time password the administrator gave
  // it and chooses its own, typed twice, before anything else opens. Built from "Create your account".
  import { onMount } from 'svelte';
  import AuthScreen from '#lib/components/AuthScreen.svelte';
  import PasswordField from '#lib/components/PasswordField.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  // Your own browser's time zone decides what "Today" means (docs/SPEC.md §1.8); without JavaScript the
  // account keeps the one it was added with.
  let timeZone = $state('');
  onMount(() => (timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone));
</script>

<svelte:head><title>Choose a new password · Coffee Nerd</title></svelte:head>

<AuthScreen
  title="Choose a new password"
  intro={`Welcome, ${data.name}. You signed in with a one-time password. Choose your own to go on.`}
  action="Save password"
  note="Your journal is private. Saving signs out your other devices."
  error={form?.error}
>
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
  <input type="hidden" name="timeZone" value={timeZone} />
  {#snippet alternative()}
    <button class="cn-btn-secondary cn-tap" type="submit" formaction="/logout" formnovalidate
      >Sign out</button
    >
  {/snippet}
</AuthScreen>
