<script lang="ts">
  // Beans overview (screen 7): open and finished bags as two group cards, each row with its roast
  // age (grey once finished) and the best score with its spread; everything scrolls as one list. Back goes to the Library page. A bean
  // opens its page.
  import { resolve } from '$app/paths';
  import TabBar from '#lib/components/TabBar.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  const { open, finished } = $derived(data.beans);
</script>

<svelte:head><title>Beans · Coffee Nerd</title></svelte:head>

<header>
  <a class="back cn-tap" href={resolve('/library')} aria-label="Back to Library">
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
  <h1>Beans</h1>
  <a class="cn-btn-add add" href={resolve('/library/beans/new')}>
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.6"
      stroke-linecap="round"
      aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg
    >Add bean</a
  >
</header>

<main>
  {#if open.length === 0 && finished.length === 0}
    <p class="empty">No beans yet</p>
  {/if}
  {#each [{ title: 'Open', beans: open }, { title: 'Finished', beans: finished }] as group (group.title)}
    {#if group.beans.length > 0}
      <section class="group" aria-labelledby="group-{group.title}">
        <div class="cn-group-head">
          <h2 id="group-{group.title}">{group.title}</h2>
          <span class="cn-group-head__summary"
            >{group.beans.length} {group.beans.length === 1 ? 'bag' : 'bags'}</span
          >
        </div>
        <div class="cn-group">
          {#each group.beans as bean (bean.id)}
            {@const isFinished = bean.finishedOn !== null}
            <a
              class="cn-group__row row cn-tap"
              class:finished={isFinished}
              href={resolve('/library/beans/[id]', { id: bean.id })}
            >
              <!-- The roast age: cream for an open bag, grey once it is finished. -->
              <span class="age">
                <span class="age-days">{bean.roastAgeDays}</span>
                <span class="age-unit">{bean.roastAgeDays === 1 ? 'day' : 'days'}</span>
              </span>
              <span class="about">
                <span class="name">{bean.name}</span>
                {#if bean.origin}<span class="line">{bean.origin}</span>{/if}
                <!-- The numbers are separated by dots; a line that wraps starts without one. -->
                <span class="line numbers">
                  {#each [`${bean.recipes} ${bean.recipes === 1 ? 'recipe' : 'recipes'}`, `${bean.shots} ${bean.shots === 1 ? 'shot' : 'shots'}`, bean.gramsLeft, bean.finishedOn].filter(Boolean) as part, i (i)}
                    <span
                      >{#if i > 0}<span class="dot" aria-hidden="true">·</span>{/if}{part}</span
                    >
                  {/each}
                </span>
              </span>
              {#if bean.best}
                <span class="best" aria-label="Best {bean.best} {bean.spread ?? ''}">
                  <b>{bean.best}</b>
                  {#if bean.spread}<span class="cn-best__spread">{bean.spread}</span>{/if}
                </span>
              {:else}
                <span class="not-rated">Not rated yet</span>
              {/if}
            </a>
          {/each}
        </div>
      </section>
    {/if}
  {/each}
</main>

<TabBar current="library" />

<style>
  header {
    display: grid;
    grid-template-columns: 48px 1fr auto;
    align-items: center;
    height: 64px;
    padding: 0 var(--space-4) 0 var(--space-2);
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

  h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
  }

  .add {
    text-decoration: none;
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-1) var(--space-5) var(--space-4);
    /* Both groups scroll together as one list. */
    overflow-y: auto;
    scrollbar-width: none;
  }

  .group {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .empty {
    margin: 0;
    color: var(--ink-muted);
  }

  .row {
    gap: 14px;
    color: var(--ink);
    text-decoration: none;
  }

  .age {
    width: 52px;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: var(--space-2) 0;
    border-radius: var(--radius-block);
    background: var(--cream);
    color: var(--on-cream);
  }

  .finished .age {
    background: var(--control);
    color: var(--ink-muted);
  }

  .age-days {
    font-size: 20px;
    font-weight: 700;
    line-height: 1.1;
  }

  .age-unit {
    font-size: 11px;
    font-weight: 600;
  }

  .about {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .name {
    font-size: 15px;
    font-weight: 700;
  }

  .finished .name {
    color: var(--ink-soft);
  }

  .line {
    font-size: 13px;
    line-height: 1.35;
    color: var(--ink-muted);
  }

  /* A dot sits in the gap before its number, so a line's first number shows none. */
  .numbers {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-4);
    overflow: hidden;
    white-space: nowrap;
  }

  .numbers > span {
    position: relative;
  }

  .dot {
    position: absolute;
    left: calc(var(--space-2) * -1 - 2px);
  }

  .best {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-size: 12px;
  }

  .best b {
    font-size: 18px;
    font-weight: 700;
  }

  .not-rated {
    flex: none;
    font-size: 12px;
    color: var(--ink-muted);
  }
</style>
