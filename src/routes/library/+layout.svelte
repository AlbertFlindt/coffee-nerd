<script lang="ts">
  // The Library's pages, with the "Shot saved" bar after a shot saved from their "+" (as on Home and
  // the Journal); its Undo returns to the page it shows on.
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import SavedBar from '#lib/components/SavedBar.svelte';
  import { originOf } from '#lib/domain/origin.ts';
  import { takeSavedOnPhone } from '#lib/shot-queue.svelte.ts';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: Snippet } = $props();
  const savedOnPhone = takeSavedOnPhone();
</script>

{@render children()}
<!-- Only with a message: the bean page has its own status line. -->
{#if data.flash ?? savedOnPhone}
  <SavedBar flash={data.flash ?? savedOnPhone} from={originOf(page.url.pathname)} />
{/if}
