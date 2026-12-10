<script lang="ts">
  // A Gear section (screen 8): a brew method's cream My setup card, then its gear grouped by kind, each
  // with a short summary and the Default chip for what its My setup uses; or the grinders every method
  // shares, without a card. "Add gear" asks for the kind when the section has more than one. Only the
  // list scrolls. "Edit" opens the method's Edit My setup (screen 13), the only place a default is chosen.
  import { resolve } from '$app/paths';
  import BottomSheet from '#lib/components/BottomSheet.svelte';
  import GearIcon from '#lib/components/GearIcon.svelte';
  import TabBar from '#lib/components/TabBar.svelte';
  import { SECTION_TITLE, sectionSlug, type GearKind } from '#lib/domain/gear-section.ts';
  import type { GearRow } from '#lib/server/db/gear.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const page = $derived(data.page);
  const slug = $derived(sectionSlug(page.section));
  const title = $derived(SECTION_TITLE[page.section]);
  const kinds = $derived(page.groups.map((g) => g.kind));
  let adding = $state(false);

  const NAME: Record<GearKind, string> = {
    machine: 'Machine',
    grinder: 'Grinder',
    basket: 'Basket',
    brewer: 'Brewer',
    dripper: 'Dripper',
    filter: 'Filter'
  };
  const GROUP: Record<GearKind, string> = {
    machine: 'Machines',
    grinder: 'Grinders',
    basket: 'Baskets',
    brewer: 'Brewers',
    dripper: 'Drippers',
    filter: 'Filters'
  };
  /** The card's labels: what holds the brew, and what holds the coffee (none for cold brew). */
  const CARD = {
    espresso: { brewer: 'Machine', holder: 'Basket', none: 'No basket' },
    pour_over: { brewer: 'Dripper', holder: 'Filter', none: 'No filter' },
    cold_brew: { brewer: 'Brewer', holder: null, none: '' },
    grinders: { brewer: '', holder: null, none: '' }
  } as const;
  const card = $derived(CARD[page.section]);
  const empty = $derived(page.groups.every((g) => g.rows.length === 0));
</script>

<svelte:head><title>{title} · Coffee Nerd</title></svelte:head>

{#snippet group(kind: GearKind, rows: GearRow[])}
  {#if rows.length > 0}
    {#if page.groups.length > 1}
      <div class="cn-group-head">
        <h2>{GROUP[kind]}</h2>
        <span class="cn-group-head__summary">{rows.length}</span>
      </div>
    {/if}
    <div class="cn-group">
      {#each rows as row (row.id)}
        <a class="cn-group__row row cn-tap" href={resolve('/library/gear/[id]', { id: row.id })}>
          <span class="text">
            <span class="name">{row.name}</span>
            <span class="summary">{row.summary}</span>
          </span>
          {#if row.isDefault}
            <span class="chip">Default</span>
          {:else}
            <svg
              class="chevron"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg
            >
          {/if}
        </a>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet plus()}
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.6"
    stroke-linecap="round"
    aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg
  >
{/snippet}

<header>
  <a class="back cn-tap" href={resolve('/library/gear')} aria-label="Back to Gear">
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg
    >
  </a>
  <h1>{title}</h1>
  {#if kinds.length === 1}
    <a class="cn-btn-add cn-tap-strong" href="{resolve('/library/gear/new')}?kind={kinds[0]}"
      >{@render plus()}Add {NAME[kinds[0]].toLowerCase()}</a
    >
  {:else}
    <button class="cn-btn-add cn-tap-strong" type="button" onclick={() => (adding = true)}
      >{@render plus()}Add gear</button
    >
  {/if}
</header>

<main>
  {#if page.section !== 'grinders'}
    <section class="cn-card cn-card--cream setup" aria-label="My setup">
      <div class="setup-head">
        <div class="setup-title">
          <h2 class="setup-name">My setup</h2>
          <!-- Screen 37: before My setup exists, the line under the title says so. -->
          <span class="muted"
            >{page.mySetup ? 'Starting point for new beans' : 'Not set up yet'}</span
          >
        </div>
        <a
          class="edit cn-tap"
          href={resolve('/library/gear/[section=section]/setup', { section: slug })}>Edit</a
        >
      </div>
      {#if page.mySetup}
        <div class="grid">
          <div class="cell">
            <span class="label">{card.brewer}</span><span>{page.mySetup.machine}</span>
          </div>
          <div class="cell">
            <span class="label">Grinder</span><span>{page.mySetup.grinder}</span>
          </div>
          {#if card.holder}
            <div class="cell">
              <span class="label">{card.holder}</span><span>{page.mySetup.basket ?? card.none}</span
              >
            </div>
          {/if}
          <div class="cell">
            <span class="label">Brew prep</span><span>{page.mySetup.routine ?? 'No brew prep'}</span
            >
          </div>
        </div>
        <!-- The default values as numbers to read, the setup under them. -->
        <div class="values" aria-label="Default values">
          <div class="numbers">
            {#each page.mySetup.values as v (v.label)}
              <span class="number"
                ><span class="label">{v.label}</span><span class="value"
                  >{v.value}{#if v.unit}<span class="unit">{v.unit}</span>{/if}</span
                ></span
              >
            {/each}
          </div>
          {#if page.mySetup.setup}<span class="label">{page.mySetup.setup}</span>{/if}
        </div>
      {/if}
    </section>
  {/if}

  <div class="list">
    {#each page.groups as g (g.kind)}
      {@render group(g.kind, g.rows)}
    {/each}
    {#if empty}
      <p class="empty">No {GROUP[kinds[0]].toLowerCase()} yet.</p>
    {/if}
  </div>
</main>

<TabBar current="library" />

{#if adding}
  <!-- "Add gear" asks for the kind, then opens that kind's page, empty. -->
  <BottomSheet short label="Add gear" closeLabel="Close" onclose={() => (adding = false)}>
    <h2 class="sheet-title">Add {title.toLowerCase()} gear</h2>
    <!-- Screen 36: one row per kind, with its icon and a chevron. -->
    <form class="kinds" method="GET" action={resolve('/library/gear/new')}>
      {#each kinds as value (value)}
        <button class="kind cn-tap" name="kind" {value}>
          <span class="kind-icon"><GearIcon kind={value} /></span>
          <span class="kind-name">{NAME[value]}</span>
          <svg
            class="chevron"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg
          >
        </button>
      {/each}
    </form>
  </BottomSheet>
{/if}

<style>
  header {
    display: grid;
    grid-template-columns: 48px 1fr auto;
    align-items: center;
    height: 64px;
    padding: 0 var(--space-4) 0 var(--space-2);
  }

  h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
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

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-5) 0;
  }

  .setup {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-3);
  }

  .setup-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .setup-title {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .setup-name {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    color: inherit;
  }

  .muted,
  .label {
    color: var(--on-cream-muted);
  }

  .muted {
    font-size: 13px;
  }

  .edit {
    display: flex;
    align-items: center;
    height: var(--touch-min);
    padding: 0 var(--space-4);
    border-radius: var(--radius-pill);
    background: var(--bg);
    color: var(--ink);
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px var(--space-4);
    font-size: 14px;
    font-weight: 600;
  }

  .cell {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .label {
    font-size: 12px;
    font-weight: 400;
  }

  .values {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-2);
    font-size: 13px;
  }

  .numbers {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .number {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .value {
    font-size: 22px;
    line-height: 28px;
    font-weight: 600;
  }

  .unit {
    margin-left: 2px;
    font-size: 14px;
    font-weight: 500;
    color: var(--on-cream-muted);
  }

  /* The gear list is the part that scrolls. */
  .list {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    overflow-y: auto;
    scrollbar-width: none;
    padding-bottom: var(--space-4);
  }

  .cn-group-head {
    margin-top: var(--space-2);
  }

  .cn-group {
    flex: none;
  }

  .row {
    gap: var(--space-3);
    color: var(--ink);
    text-decoration: none;
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .name {
    font-size: 15px;
    font-weight: 600;
  }

  .summary {
    font-size: 13px;
    color: var(--ink-muted);
  }

  .chip {
    flex: none;
    padding: 3px 8px;
    border-radius: var(--radius-pill);
    background: var(--cream);
    color: var(--on-cream);
    font-size: 12px;
    font-weight: 700;
  }

  .chevron {
    flex: none;
    color: var(--ink-muted);
  }

  .sheet-title {
    margin: 4px 0 0;
    font-size: 19px;
    line-height: 24px;
    font-weight: 700;
  }

  .kinds {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-radius: var(--radius-md);
    overflow: hidden;
  }

  .kind {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 64px;
    padding: 0 14px;
    border: none;
    background: var(--surface-sheet-field);
    color: var(--ink);
    font-size: 15px;
    font-weight: 600;
    text-align: left;
  }

  .kind-icon {
    width: 40px;
    height: 40px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-block);
    background: var(--bg);
    color: var(--ink-soft);
  }

  .kind-name {
    flex: 1;
  }

  .empty {
    margin: var(--space-2) 0 0;
    font-size: 14px;
    color: var(--ink-muted);
  }
</style>
