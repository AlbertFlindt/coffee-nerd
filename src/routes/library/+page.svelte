<script lang="ts">
  // Library: your bags as a rail of BeanTiles in the screen's HeroCard (open ones, then the
  // finished ones greyed out), then Gear, Brew prep and Tags as rows of one card.
  import { resolve } from '$app/paths';
  import BeanTile from '#lib/components/BeanTile.svelte';
  import TabBar from '#lib/components/TabBar.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const { library } = $derived(data);
</script>

<svelte:head><title>Library · Coffee Nerd</title></svelte:head>

{#snippet chevron()}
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
{/snippet}

{#snippet text(name: string, lines: string[])}
  <span class="text">
    <span class="name">{name}</span>
    <span class="lines"
      >{#each lines as line, i (i)}<span>{line}</span>{/each}</span
    >
  </span>
{/snippet}

<header>
  <h1 class="cn-type-display">Library</h1>
  <span class="sub">The nerdy basement</span>
</header>

<main>
  <section class="cn-hero beans" aria-labelledby="beans-title">
    <a class="beans-head cn-tap" href={resolve('/library/beans')}>
      <h2 id="beans-title">Beans</h2>
      <span class="lines">{library.beans[0]}{@render chevron()}</span>
    </a>
    {#if library.bags.length}
      <div class="cn-rail rail">
        {#each library.bags as b (b.id)}
          <a
            class="cn-bean-tile cn-tap"
            class:cn-bean-tile--finished={b.finished}
            href={resolve('/library/beans/[id]', { id: b.id })}
          >
            <BeanTile
              name={b.name}
              roaster={b.roaster}
              days={b.days}
              state={b.finished ? 'Finished' : null}
              finished={b.finished}
            />
          </a>
        {/each}
      </div>
    {/if}
  </section>
  <div class="cn-group">
    <a class="cn-group__row door cn-tap" href={resolve('/library/gear')}>
      <span class="tile"
        ><svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          ><path d="M3 9h14v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z" /><path d="M17 11h4" /><path
            d="M8 17v3M12 17v3"
          /></svg
        ></span
      >
      {@render text('Gear', library.gear)}
      {@render chevron()}
    </a>
    <a class="cn-group__row door cn-tap" href={resolve('/library/brew-prep')}>
      <span class="tile"
        ><svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          ><rect x="3" y="3" width="6" height="6" rx="1.5" /><rect
            x="15"
            y="15"
            width="6"
            height="6"
            rx="1.5"
          /><path d="M9 6h4a2 2 0 0 1 2 2v7" /></svg
        ></span
      >
      {@render text('Brew prep', library.brewPrep)}
      {@render chevron()}
    </a>
    <a class="cn-group__row door cn-tap" href={resolve('/library/tags')}>
      <span class="tile"
        ><svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          ><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" /><circle cx="8" cy="8" r="1.5" /></svg
        ></span
      >
      {@render text('Tags', library.tags)}
      {@render chevron()}
    </a>
  </div>
</main>

<TabBar current="library" />

<style>
  header {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-5) var(--space-5) var(--space-3);
  }

  h1 {
    margin: 0;
  }

  .sub {
    font-size: 14px;
    color: var(--ink-muted);
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-5) var(--space-4);
    overflow-y: auto;
  }

  .beans {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3) 0 var(--space-4);
  }

  .beans-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: var(--touch-min);
    padding: 0 var(--space-4) 0 var(--space-5);
    color: var(--ink);
    text-decoration: none;
  }

  .beans-head h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
  }

  .beans-head .lines {
    flex-direction: row;
    align-items: center;
    gap: 2px;
  }

  .rail .cn-bean-tile {
    text-decoration: none;
  }

  .cn-group {
    flex: none;
  }

  .door {
    gap: 14px;
    min-height: 72px;
    color: var(--ink);
    text-decoration: none;
  }

  /* The bean tiles carry the screen's cream; these icons sit quietly on bg. */
  .tile {
    width: 44px;
    height: 44px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-block);
    background: var(--bg);
    color: var(--ink-muted);
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .name {
    font-size: 16px;
    font-weight: 700;
  }

  .lines {
    display: flex;
    flex-direction: column;
    gap: 1px;
    font-size: 13px;
    color: var(--ink-muted);
  }

  .chevron {
    flex: none;
    color: var(--ink-muted);
  }
</style>
