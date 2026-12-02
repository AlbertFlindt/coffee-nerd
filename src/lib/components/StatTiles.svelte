<script lang="ts">
  // A bag's numbers (Insights, built without a design): small figures in a grid of three, each with
  // its label above it in caption style.
  import type { Chart } from '../domain/insights';

  let { chart }: { chart: Extract<Chart, { kind: 'stats' }> } = $props();
</script>

<dl class="tiles">
  {#each chart.tiles as tile (tile.label)}
    <div class="tile">
      <dt>{tile.label}</dt>
      <dd>{tile.value}</dd>
    </div>
  {/each}
</dl>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
    margin: 0;
  }

  .tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-2) 10px;
    border-radius: var(--radius-sm);
    background: var(--control);
  }

  dt {
    font-size: 12px;
    color: var(--ink-muted);
  }

  dd {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }
</style>
