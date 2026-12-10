<script lang="ts">
  // InsightCard (design-system/components.md): the finding as a title and a sentence, its
  // chart, and its basis. Without enough data the chart is left out and the sentence says what is
  // missing (built without a design).
  import type { InsightCard } from '../domain/insights';
  import BellCurve from './BellCurve.svelte';
  import BoxPlot from './BoxPlot.svelte';
  import DotPlot from './DotPlot.svelte';
  import HourGrid from './HourGrid.svelte';
  import ScatterLine from './ScatterLine.svelte';
  import ShotList from './ShotList.svelte';
  import SigmaBars from './SigmaBars.svelte';
  import StatTiles from './StatTiles.svelte';
  import ValueBars from './ValueBars.svelte';
  import WeeklyLine from './WeeklyLine.svelte';

  let { card }: { card: InsightCard } = $props();
</script>

<article
  class="cn-insight card"
  class:cn-hero={card.chart?.kind === 'stats'}
  aria-labelledby="insight-{card.id}"
>
  <div class="words">
    <h2 id="insight-{card.id}">{card.title}</h2>
    <p>{card.sentence}</p>
  </div>
  {#if card.chart?.kind === 'box'}
    <BoxPlot chart={card.chart} />
  {:else if card.chart?.kind === 'mean-sigma'}
    <DotPlot chart={card.chart} />
  {:else if card.chart?.kind === 'weekly'}
    <WeeklyLine chart={card.chart} />
  {:else if card.chart?.kind === 'bell'}
    <BellCurve chart={card.chart} />
  {:else if card.chart?.kind === 'sigma-bars'}
    <SigmaBars chart={card.chart} />
  {:else if card.chart?.kind === 'scatter'}
    <ScatterLine chart={card.chart} />
  {:else if card.chart?.kind === 'shots'}
    <ShotList chart={card.chart} />
  {:else if card.chart?.kind === 'stats'}
    <StatTiles chart={card.chart} />
  {:else if card.chart?.kind === 'bars'}
    <ValueBars chart={card.chart} />
  {:else if card.chart?.kind === 'heatmap'}
    <HourGrid chart={card.chart} />
  {/if}
  {#if card.basis}
    <span class="cn-caption basis">{card.basis}</span>
  {/if}
</article>

<style>
  /* Room to breathe: 20 px inside, as a HeroCard. A bag's numbers make the screen's hero. */
  .card {
    flex: none;
    gap: var(--space-4);
    padding: var(--space-5);
  }

  .words {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  /* As .cn-insight h3; a card's title is the page's second heading level. */
  h2 {
    margin: 0;
    font-size: 19px;
    line-height: 24px;
    font-weight: 700;
  }

  .basis {
    line-height: 1.4;
  }
</style>
