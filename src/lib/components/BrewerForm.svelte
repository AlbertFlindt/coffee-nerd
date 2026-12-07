<script lang="ts">
  // The cold brew brewer page: a name and what kind of brewer it is. Its recipe values (water, steep
  // time, where it steeps, diluted) are the same for every brewer (docs/SPEC.md §4.9).
  import { untrack } from 'svelte';
  import type { Guide } from '#lib/domain/guide.ts';
  import GearFormShell from '#lib/components/GearFormShell.svelte';
  import TextField from '#lib/components/TextField.svelte';
  import { BREWER_TYPE, NEW_GEAR } from '#lib/domain/gear.ts';
  import type { BrewerSpec } from '#lib/domain/schemas.ts';

  let {
    name = '',
    spec,
    isDefault = false,
    guide = null,
    problems = []
  }: {
    name?: string;
    spec?: BrewerSpec;
    isDefault?: boolean;
    guide?: Guide | null;
    problems?: string[];
  } = $props();

  const adding = untrack(() => spec === undefined);
  let nameValue = $state(untrack(() => name));
  let value: BrewerSpec = $state(untrack(() => structuredClone(spec ?? NEW_GEAR.brewer())));
  const TYPES = Object.entries(BREWER_TYPE) as [BrewerSpec['type'], string][];

  const payload = $derived(JSON.stringify({ kind: 'brewer', name: nameValue, spec: value }));
</script>

<GearFormShell kind="brewer" {adding} {isDefault} {payload} {guide} {problems}>
  <TextField label="Name" id="brewer-name" autocomplete="off" bind:value={nameValue} />

  <fieldset>
    <legend>Type</legend>
    <div class="cn-seg" role="radiogroup" aria-label="Brewer type">
      {#each TYPES as [key, label] (key)}
        <button
          type="button"
          role="radio"
          aria-checked={value.type === key}
          onclick={() => (value.type = key)}>{label}</button
        >
      {/each}
    </div>
  </fieldset>
  <p class="cn-caption note">
    For cold brew. Its shots keep the water, the steep time, where it steeps and whether it is
    diluted.
  </p>
</GearFormShell>

<style>
  fieldset {
    margin: 0;
    padding: 0;
    border: none;
    min-width: 0;
  }

  legend {
    padding: 0;
    margin-bottom: 6px;
    font-size: 13px;
    color: var(--ink-muted);
  }

  .note {
    margin: 0 2px;
    line-height: 1.4;
  }
</style>
