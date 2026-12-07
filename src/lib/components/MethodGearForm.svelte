<script lang="ts">
  // The page of a cold brew brewer, a pour over dripper or a pour over filter: a name and one
  // choice of what kind it is. The recipe values of a brewer or dripper are the same for every
  // one of them (docs/SPEC.md §4.9).
  import { untrack } from 'svelte';
  import GearFormShell from '#lib/components/GearFormShell.svelte';
  import TextField from '#lib/components/TextField.svelte';
  import { BREWER_TYPE, DRIPPER_TYPE, FILTER_MATERIAL, NEW_GEAR } from '#lib/domain/gear.ts';
  import type { BrewerSpec, DripperSpec, FilterSpec } from '#lib/domain/schemas.ts';

  type Kind = 'brewer' | 'dripper' | 'filter';
  let {
    kind,
    name = '',
    spec,
    isDefault = false,
    problems = []
  }: {
    kind: Kind;
    name?: string;
    spec?: BrewerSpec | DripperSpec | FilterSpec;
    isDefault?: boolean;
    problems?: string[];
  } = $props();

  /** Per kind: the field it chooses, its legend, its options and the line under them. */
  const CHOICE = {
    brewer: {
      field: 'type',
      legend: 'Type',
      options: BREWER_TYPE,
      note: 'For cold brew. Its shots keep the water, the steep time, where it steeps and whether it is diluted.'
    },
    dripper: {
      field: 'type',
      legend: 'Shape',
      options: DRIPPER_TYPE,
      note: 'For pour over. Its shots keep the water, its temperature, the bloom, the pours and the filter.'
    },
    filter: {
      field: 'material',
      legend: 'Material',
      options: FILTER_MATERIAL,
      note: 'For pour over. Pick it on the Setup sheet of a pour over.'
    }
  } as const;

  const adding = untrack(() => spec === undefined);
  const choice = untrack(() => CHOICE[kind]);
  let nameValue = $state(untrack(() => name));
  let value: Record<string, string> = $state(
    untrack(() => structuredClone(spec ?? NEW_GEAR[kind]()) as Record<string, string>)
  );
  const options = Object.entries(choice.options);

  const payload = $derived(JSON.stringify({ kind, name: nameValue, spec: value }));
</script>

<GearFormShell {kind} {adding} {isDefault} {payload} {problems}>
  <TextField label="Name" id="{kind}-name" autocomplete="off" bind:value={nameValue} />

  <fieldset>
    <legend>{choice.legend}</legend>
    <div class="cn-seg" role="radiogroup" aria-label={choice.legend}>
      {#each options as [key, label] (key)}
        <button
          type="button"
          role="radio"
          aria-checked={value[choice.field] === key}
          onclick={() => (value[choice.field] = key)}>{label}</button
        >
      {/each}
    </div>
  </fieldset>
  <p class="cn-caption note">{choice.note}</p>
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
