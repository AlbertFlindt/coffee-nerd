<script lang="ts">
  // Journal (screen 22): header, filter chips, then the shots grouped by day. Only the list
  // scrolls. Shots still on the phone show at once among them.
  import { resolve } from '$app/paths';
  import BottomSheet from '#lib/components/BottomSheet.svelte';
  import JournalRow from '#lib/components/JournalRow.svelte';
  import RateSheet from '#lib/components/RateSheet.svelte';
  import { groupByDay, journalValues, recipeThread } from '#lib/domain/journal.ts';
  import { METHOD_LABEL, DEFAULT_METHOD } from '#lib/domain/method.ts';
  import { journalWithWaiting } from '#lib/domain/waiting.ts';
  import { takeSavedOnPhone, waiting } from '#lib/shot-queue.svelte.ts';
  import SavedBar from '#lib/components/SavedBar.svelte';
  import TabBar from '#lib/components/TabBar.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const journal = $derived(data.journal);
  const shots = $derived(
    data.userId
      ? journalWithWaiting(journal.shots, waiting.entries, data.userId, journal)
      : journal.shots
  );
  const groups = $derived(groupByDay(shots, data.now, journal.timeZone));
  // Each value is sage where it changed from the bean's shot before, across days.
  const values = $derived(
    new Map(journalValues(shots, journal.steps).map((v, i) => [shots[i].id, v]))
  );
  // What all rows of a run share is said once above them: the bean, its roaster, another method.
  const runOf = (s: (typeof shots)[number]) =>
    [
      s.beanName,
      s.roaster,
      (s.method ?? DEFAULT_METHOD) === DEFAULT_METHOD ? null : METHOD_LABEL[s.method!]
    ]
      .filter((p) => p)
      .join(' · ');
  const daySummary = (day: readonly (typeof shots)[number][]) => {
    const scores = day.flatMap((s) => (s.score === null ? [] : [s.score]));
    const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    return { count: day.length, avg: avg === null ? null : avg.toFixed(1) };
  };
  // A shot just kept on the phone shows the usual "Shot saved" bar.
  const savedOnPhone = takeSavedOnPhone();
  const beanName = $derived(journal.beans.find((b) => b.id === journal.beanId)?.name);
  const weekText = $derived(
    `${journal.shotsThisWeek} ${journal.shotsThisWeek === 1 ? 'shot' : 'shots'} this week`
  );
  let beanSheet = $state(false);
  let recipeSheet = $state(false);
  const recipeLabel = $derived(journal.recipes.find((r) => r.id === journal.recipeId)?.label);

  // The Rate sheet, opened from a row's Rate block.
  let rating: (typeof shots)[number] | null = $state(null);
  const openRate = (shot: (typeof shots)[number]) => (rating = shot);
</script>

{#snippet chevron()}
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.2"
    stroke-linecap="round"
    aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg
  >
{/snippet}

<header>
  <h1 class="cn-type-display">Journal</h1>
  <span class="week">{weekText}</span>
</header>

<div class="filters" role="group" aria-label="Filters">
  <button
    type="button"
    class="cn-chip chip"
    class:is-on={beanName !== undefined}
    aria-haspopup="dialog"
    onclick={() => (beanSheet = true)}
  >
    <span class="chip-label">{beanName ?? 'All beans'}</span>
    {@render chevron()}
  </button>
  <form method="GET">
    {#if journal.beanId}<input type="hidden" name="bean" value={journal.beanId} />{/if}
    {#if journal.recipeId}<input type="hidden" name="recipe" value={journal.recipeId} />{/if}
    <button
      type="submit"
      class="cn-chip chip"
      aria-pressed={journal.unrated}
      name={journal.unrated ? undefined : 'unrated'}
      value={journal.unrated ? undefined : '1'}
    >
      Unrated · {journal.unratedCount}
    </button>
  </form>
  <!-- The recipe filter appears once a bean is chosen. -->
  {#if journal.beanId}
    <button
      type="button"
      class="cn-chip chip"
      class:is-on={recipeLabel !== undefined}
      aria-haspopup="dialog"
      onclick={() => (recipeSheet = true)}
    >
      <span class="chip-label">{recipeLabel ?? 'Any recipe'}</span>
      {@render chevron()}
    </button>
  {/if}
</div>

<main>
  {#each groups as group (group.label)}
    {@const summary = daySummary(group.shots)}
    {@const thread = recipeThread(group.shots)}
    <section aria-label={group.label}>
      <div class="cn-group-head">
        <h2>{group.label}</h2>
        <span class="cn-group-head__summary"
          ><b>{summary.count}</b>
          {summary.count === 1 ? 'shot' : 'shots'}{#if summary.avg}&nbsp;· avg <b>{summary.avg}</b
            >{/if}</span
        >
      </div>
      <div class="cn-group">
        {#each group.shots as shot, i (shot.id)}
          {#if i === 0 || runOf(shot) !== runOf(group.shots[i - 1])}
            <div class="cn-group__sub">{runOf(shot)}</div>
          {/if}
          <JournalRow
            {shot}
            timeZone={journal.timeZone}
            values={values.get(shot.id)!}
            thread={thread[i]}
            onrate={() => openRate(shot)}
          />
        {/each}
      </div>
    </section>
  {:else}
    <!-- Not designed yet. -->
    <p class="empty">
      {#if journal.unrated}No unrated shots.{:else}No shots yet.{/if}
    </p>
  {/each}
</main>

{#if beanSheet}
  <BottomSheet
    label="Choose a bean"
    closeLabel="Close bean list"
    onclose={() => (beanSheet = false)}
  >
    <h2 class="cn-type-heading sheet-title">Beans</h2>
    <!-- Not designed yet: a plain list of the beans that have shots, with their roaster. -->
    <form class="beans" method="GET" action={resolve('/journal')}>
      {#if journal.unrated}<input type="hidden" name="unrated" value="1" />{/if}
      <button
        type="submit"
        class="bean cn-tap"
        onclick={() => (beanSheet = false)}
        aria-pressed={journal.beanId === null}>All beans</button
      >
      {#each journal.beans as b (b.id)}
        <button
          type="submit"
          name="bean"
          value={b.id}
          class="bean cn-tap"
          onclick={() => (beanSheet = false)}
          aria-pressed={b.id === journal.beanId}
        >
          <!-- The roaster after the name, as in the shot form's bean list. -->
          {b.name}{#if b.roaster}<span class="soft">&nbsp;· {b.roaster}</span>{/if}
        </button>
      {/each}
    </form>
  </BottomSheet>
{/if}

{#if recipeSheet}
  <BottomSheet
    label="Choose a recipe"
    closeLabel="Close recipe list"
    onclose={() => (recipeSheet = false)}
  >
    <h2 class="cn-type-heading sheet-title">Recipes</h2>
    <!-- Not designed yet: a plain list of the bean's recipes. -->
    <form class="beans" method="GET" action={resolve('/journal')}>
      <input type="hidden" name="bean" value={journal.beanId} />
      {#if journal.unrated}<input type="hidden" name="unrated" value="1" />{/if}
      <button
        type="submit"
        class="bean cn-tap"
        onclick={() => (recipeSheet = false)}
        aria-pressed={journal.recipeId === null}>Any recipe</button
      >
      {#each journal.recipes as r (r.id)}
        <button
          type="submit"
          name="recipe"
          value={r.id}
          class="bean cn-tap"
          onclick={() => (recipeSheet = false)}
          aria-pressed={r.id === journal.recipeId}
          ><span>{r.label}</span>
          {#if r.best}<span class="best-mark">Best</span>{/if}</button
        >
      {/each}
    </form>
  </BottomSheet>
{/if}

{#if rating}
  <RateSheet shot={rating} timeZone={journal.timeZone} onclose={() => (rating = null)} />
{/if}

<SavedBar flash={data.flash ?? savedOnPhone} from="journal" />
<TabBar current="journal" />

<style>
  header {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-5) var(--space-5) 10px;
  }

  h1 {
    margin: 0;
  }

  .week {
    font-size: 14px;
    color: var(--ink-muted);
  }

  .filters {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-5) var(--space-3);
    /* With a long bean or recipe name the chips slide sideways, never off the screen for good. */
    overflow-x: auto;
  }

  .filters form {
    flex: none;
  }

  .chip {
    height: var(--touch-min);
    flex: none;
    white-space: nowrap;
    max-width: 200px;
  }

  .chip-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: 0 var(--space-5) var(--space-4);
    /* The list is the scrolling region. */
    overflow-y: auto;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .empty {
    margin: 0;
    color: var(--ink-muted);
  }

  .sheet-title {
    margin: 4px 0 0;
  }

  .beans {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-radius: var(--radius-md);
    overflow-y: auto;
  }

  .bean {
    min-height: 56px;
    padding: 0 14px;
    border: none;
    background: var(--surface-sheet-field);
    color: var(--ink);
    font-size: 15px;
    font-weight: 600;
    text-align: left;
  }

  .bean[aria-pressed='true'] {
    color: var(--amber);
  }

  .soft {
    font-weight: 400;
    color: var(--ink-muted);
  }

  .best-mark {
    margin-left: 4px;
    font-size: 13px;
    font-weight: 700;
    color: var(--ink-muted);
  }
</style>
