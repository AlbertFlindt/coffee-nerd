<script lang="ts">
  // One shot in the Journal, a row of its day's GroupCard: a ScoreTile (or a dashed amber "Rate"
  // when unrated), the RecipeThread, the values as small Metrics (sage where they changed) and the
  // time. The row opens the shot; the Rate tile is a button of its own that opens the score sheet.
  // A shot still on the phone says so, and one the server does not have yet opens its form.
  import { resolve } from '$app/paths';
  import Metric from './Metric.svelte';
  import WaitingLine from './WaitingLine.svelte';
  import { clockTime, type JournalValue, type ThreadPart } from '../domain/journal';
  import { waitingFormQuery, type JournalLike, type Waiting } from '../domain/waiting';

  let {
    shot,
    timeZone,
    values,
    thread,
    onrate
  }: {
    shot: JournalLike & { waiting?: Waiting };
    timeZone: string;
    values: JournalValue[];
    thread: ThreadPart;
    onrate: () => void;
  } = $props();

  const href = $derived(
    shot.waiting?.form
      ? resolve(`/shot/new${waitingFormQuery(shot.id, shot.waiting.form.beanId, 'journal')}`)
      : resolve('/journal/[id]', { id: shot.id })
  );
  const isNew = $derived(shot.recipeTag.kind === 'new');
</script>

<div class="item">
  <a class="cn-group__row row cn-tap" {href}>
    {#if shot.score === null}
      <!-- Room for the Rate tile, which sits on top of the row (a button cannot be inside a link). -->
      <span class="cn-score-tile space" aria-hidden="true"></span>
    {:else}
      <span class="cn-score-tile" aria-label="Score {shot.score}">{shot.score}</span>
    {/if}
    <span
      class="cn-thread"
      class:cn-thread--first={thread === 'first'}
      class:cn-thread--last={thread === 'last'}
      class:cn-thread--alone={thread === 'alone'}
      role="img"
      aria-label={isNew ? 'New recipe' : 'Recipe brewed before'}
      ><span class="cn-thread__dot" class:cn-thread__dot--new={isNew}></span></span
    >
    <span class="values">
      {#each values as v (v.label)}
        <Metric small label={v.label} value={v.value} unit={v.unit} changed={v.changed} />
      {/each}
    </span>
    <span class="when">
      <span>{clockTime(shot.brewedAt, timeZone)}</span>
      {#if shot.waiting}<WaitingLine status={shot.waiting.status} />{/if}
    </span>
  </a>
  {#if shot.score === null}
    <button
      type="button"
      class="cn-score-tile cn-score-tile--rate rate cn-tap"
      aria-label="Rate the shot at {clockTime(shot.brewedAt, timeZone)}"
      onclick={onrate}>Rate</button
    >
  {/if}
</div>

<style>
  .item {
    position: relative;
  }

  .row {
    gap: var(--space-2);
    padding-right: 14px;
    color: var(--ink);
    text-decoration: none;
  }

  .space {
    visibility: hidden;
  }

  /* An unrated shot: amber, your input still to give. Placed over the row's tile. */
  .rate {
    position: absolute;
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
  }

  .values {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-1);
  }

  .when {
    flex: none;
    align-self: flex-start;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
    padding-top: 4px;
    font-size: 12px;
    color: var(--ink-muted);
  }
</style>
