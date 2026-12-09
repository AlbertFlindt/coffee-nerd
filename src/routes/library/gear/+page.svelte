<script lang="ts">
  // Gear: the brew methods in one card (their gear and whether My setup is ready), then the grinders
  // every method shares in another. Each opens its section; the Archived row ends the list.
  import { resolve } from '$app/paths';
  import ArchivedLink from '#lib/components/ArchivedLink.svelte';
  import GearIcon from '#lib/components/GearIcon.svelte';
  import TabBar from '#lib/components/TabBar.svelte';
  import { SECTION_KINDS, SECTION_TITLE, sectionSlug } from '#lib/domain/gear-section.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>Gear · Coffee Nerd</title></svelte:head>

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
  <h1>Gear</h1>
  <span></span>
</header>

<main>
  <div class="list">
    {#each [data.sections.filter((x) => x.section !== 'grinders'), data.sections.filter((x) => x.section === 'grinders')] as sections, i (i)}
      {#if sections.length > 0}
        <div class="cn-group">
          {#each sections as { section, lines } (section)}
            <a
              class="cn-group__row row cn-tap"
              href={resolve('/library/gear/[section=section]', { section: sectionSlug(section) })}
            >
              <span class="kind-icon"><GearIcon kind={SECTION_KINDS[section][0]} /></span>
              <span class="text">
                <span class="name">{SECTION_TITLE[section]}</span>
                {#each lines as line (line)}<span class="summary">{line}</span>{/each}
              </span>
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
            </a>
          {/each}
        </div>
      {/if}
    {/each}
    <ArchivedLink area="gear" count={data.archived} />
  </div>
</main>

<TabBar current="library" />

<style>
  header {
    display: grid;
    grid-template-columns: 48px 1fr 48px;
    align-items: center;
    height: 64px;
    padding: 0 var(--space-2);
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
    padding: var(--space-1) var(--space-5) 0;
  }

  .list {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    overflow-y: auto;
    scrollbar-width: none;
    padding-bottom: var(--space-4);
  }

  .cn-group {
    flex: none;
  }

  .row {
    gap: 14px;
    min-height: 72px;
    color: var(--ink);
    text-decoration: none;
  }

  .kind-icon {
    width: 44px;
    height: 44px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-block);
    background: var(--bg);
    color: var(--ink-soft);
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .name {
    font-size: 17px;
    font-weight: 700;
  }

  .summary {
    font-size: 13px;
    color: var(--ink-muted);
  }

  .chevron {
    flex: none;
    color: var(--ink-muted);
  }
</style>
