<script lang="ts">
  // Bean detail (screen 10): a HeroCard with the roast age, the about lines and the numbers (best
  // score, its spread, recipes, shots); then the recipes best first, as rows of one card.
  // The recipe list is the part that scrolls. A recipe opens the Journal filtered to it;
  // its round button marks it Brew next. "Mark as finished" offers Undo.
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import Metric from '#lib/components/Metric.svelte';
  import TabBar from '#lib/components/TabBar.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const bean = $derived(data.bean);
</script>

<svelte:head><title>{bean.name} · Coffee Nerd</title></svelte:head>

{#snippet cup()}
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    ><path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z" /><path
      d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16"
    /><path d="M8 3v3M11 3v3M14 3v3" /></svg
  >
{/snippet}

<header>
  <a class="icon cn-tap" href={resolve('/library/beans')} aria-label="Back to Beans">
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
  <h1>{bean.name}</h1>
  <a class="edit cn-tap" href={resolve('/library/beans/[id]/edit', { id: bean.id })}>Edit</a>
</header>

<main>
  <section class="cn-hero about" aria-label="About this bean">
    <div class="about-top">
      <div class="age" class:finished={bean.status === 'finished'}>
        <span class="age-days">{bean.roastAgeDays}</span>
        <span class="age-unit">{bean.roastAgeDays === 1 ? 'day' : 'days'}</span>
        <span class="age-since">since roast</span>
      </div>
      <div class="lines">
        {#each bean.about as line, i (i)}
          <span class:first={i === 0 && bean.roaster}>{line}</span>
        {/each}
      </div>
    </div>
    <section class="cn-metrics cn-metrics--4" aria-label="Numbers">
      {#if bean.best}
        <Metric label="Best" value={bean.best} />
        <Metric
          label={bean.spread?.startsWith('±') ? '± spread' : 'Rated'}
          value={bean.spread?.replace(/^± | rated$/g, '') ?? '–'}
        />
      {:else}
        <span class="cn-metric unrated"
          ><span class="cn-metric__label">Best</span><span class="none">Not rated yet</span></span
        >
      {/if}
      <Metric label="Recipes" value={String(bean.recipeCount)} />
      <Metric label="Shots" value={String(bean.shotCount)} />
    </section>
  </section>

  <div class="list-head">
    <h2>Recipes</h2>
    <span class="soft">Best first</span>
  </div>

  <div class="recipes">
    {#if bean.recipes.length > 0}
      <div class="cn-group">
        {#each bean.recipes as r (r.id)}
          <div class="cn-group__row recipe" class:marked={r.marked}>
            <!-- A recipe opens the Journal filtered to this bean and recipe. -->
            <form class="recipe-link" method="GET" action={resolve('/journal')}>
              <input type="hidden" name="bean" value={bean.id} />
              <button class="recipe-open cn-tap" name="recipe" value={r.id} aria-label={r.title}>
                <span class="recipe-text">
                  <span class="values">
                    {#each r.values as v (v.label)}
                      <Metric small label={v.label} value={v.value} unit={v.unit} />
                    {/each}
                  </span>
                  {#if r.detail}<span class="soft detail">{r.detail}</span>{/if}
                  <span class="history" class:new={r.history.text === 'New recipe'}>
                    {#if r.history.text !== 'New recipe'}<span
                        class="dot"
                        class:hollow={!r.history.reused}
                      ></span>{/if}{r.history.text}
                  </span>
                  {#if r.marked}<span class="next">Next shot starts here</span>{/if}
                  {#if r.promising}<span class="promising"
                      >Looks promising, brew it again to be sure</span
                    >{/if}
                </span>
                {#if r.score !== null}
                  <span class="best"
                    ><span class="best-value">{r.score.average}</span><span class="soft"
                      >{r.score.note}</span
                    ></span
                  >
                {/if}
              </button>
            </form>
            <form method="POST" action="?/brewNext" use:enhance>
              <input type="hidden" name="recipeId" value={r.id} />
              <button
                class="brew cn-tap"
                aria-pressed={r.marked}
                aria-label={r.marked ? 'Brewing next. Tap to undo' : 'Brew this recipe next'}
                >{@render cup()}</button
              >
            </form>
          </div>
        {/each}
      </div>
    {:else}
      <p class="soft empty">No shots yet</p>
    {/if}
  </div>

  <footer>
    {#if form?.finished}
      <!-- The message with Undo, screen 34. -->
      <div class="cn-card message" role="status">
        <span>{bean.name} is finished</span>
        <form method="POST" action="?/reopen" use:enhance>
          <button class="undo cn-tap">Undo</button>
        </form>
      </div>
    {:else if form?.brewNext === 'reopened'}
      <div class="cn-card message" role="status">
        <span>{bean.name} is open again</span>
      </div>
    {/if}
    {#if bean.status === 'open'}
      <form method="POST" action="?/finish" use:enhance>
        <button class="cn-btn-secondary cn-tap">Mark as finished</button>
      </form>
    {:else}
      <form method="POST" action="?/reopen" use:enhance>
        <button class="cn-btn-secondary cn-tap">Reopen</button>
      </form>
    {/if}
  </footer>
</main>

<TabBar current="library" />

<style>
  header {
    display: grid;
    grid-template-columns: 48px 1fr auto;
    align-items: center;
    height: 60px;
    padding: 0 var(--space-3) 0 var(--space-2);
  }

  h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .icon {
    width: var(--touch-min);
    height: var(--touch-min);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ink);
  }

  .edit {
    display: flex;
    align-items: center;
    height: var(--touch-min);
    padding: 0 14px;
    color: var(--amber);
    font-size: 15px;
    font-weight: 600;
    text-decoration: none;
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-5) 0;
    overflow: hidden;
    scrollbar-width: none;
  }

  .about {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .about-top {
    display: flex;
    gap: 14px;
  }

  .age {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 76px;
    flex: none;
    padding: var(--space-2) 0;
    border-radius: var(--radius-md);
    background: var(--cream);
    color: var(--on-cream);
  }

  /* A finished bag is greyed out, as in the bean lists. */
  .age.finished {
    background: var(--control);
    color: var(--ink-muted);
  }

  .age.finished .age-since {
    color: var(--ink-muted);
  }

  .age-days {
    font-size: 28px;
    font-weight: 700;
    line-height: 1;
  }

  .age-unit {
    font-size: 12px;
    font-weight: 600;
  }

  .age-since {
    font-size: 11px;
    color: var(--on-cream-muted);
  }

  .lines {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 14px;
    color: var(--ink-muted);
  }

  .lines .first {
    color: var(--ink);
    font-weight: 600;
  }

  /* Without a rated shot, Best takes the spread's place too. */
  .unrated {
    grid-column: span 2;
  }

  .none {
    font-size: 14px;
    line-height: 28px;
    color: var(--ink-muted);
  }

  .list-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-top: var(--space-1);
  }

  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }

  .soft {
    color: var(--ink-muted);
    font-size: 13px;
  }

  /* The recipes are the list that scrolls. */
  .recipes {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    overflow-y: auto;
  }

  .empty {
    margin: 0;
  }

  .cn-group {
    flex: none;
  }

  /* Brew next shows on its button and in "Next shot starts here", not around the row. */
  .recipe {
    padding: 10px var(--space-3) 10px var(--space-4);
  }

  .values {
    display: grid;
    grid-template-columns: repeat(4, auto);
    justify-content: start;
    column-gap: var(--space-4);
  }

  .recipe-link {
    flex: 1;
    min-width: 0;
    display: flex;
  }

  .recipe-open {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 0;
    border: none;
    background: transparent;
    color: var(--ink);
    text-align: left;
  }

  .recipe-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .history {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--cherry);
  }

  .history.new {
    color: var(--ink-muted);
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 4px;
    background: var(--cherry);
  }

  .dot.hollow {
    box-sizing: border-box;
    border: 1.5px solid var(--cherry);
    background: transparent;
  }

  .next {
    font-size: 13px;
    font-weight: 700;
    color: var(--amber);
  }

  .promising {
    font-size: 13px;
    font-weight: 700;
  }

  .best {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 52px;
    height: 52px;
    flex: none;
    border-radius: var(--radius-block);
    background: var(--bg);
  }

  .best-value {
    font-size: 20px;
    font-weight: 700;
    line-height: 1;
  }

  .best .soft {
    font-size: 11px;
  }

  .brew {
    width: var(--touch-min);
    height: var(--touch-min);
    flex: none;
    border-radius: var(--radius-pill);
    border: none;
    background: var(--control);
    color: var(--ink);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .brew[aria-pressed='true'] {
    background: var(--amber);
    color: var(--on-amber);
  }

  footer {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3) 0 var(--space-4);
  }

  /* Screen 34: the message card above Reopen, with Undo. */
  .message {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 52px;
    padding: 0 var(--space-2) 0 var(--space-4);
    border-radius: var(--radius-md);
    font-size: 15px;
    font-weight: 600;
  }

  .undo {
    height: var(--touch-min);
    padding: 0 var(--space-3);
    border: none;
    background: transparent;
    color: var(--amber);
    font-size: 15px;
    font-weight: 700;
  }
</style>
