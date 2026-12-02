<script lang="ts">
  // Value bars (Insights, built without a design, as the σ bars): per row a bar from zero to its value
  // and the value as words on the right ("630 g", "4"): coffee per month, shots to dial in per bag.
  // A measure, not a score, so the bars are cream; tapping a row shows its numbers.
  import type { Chart } from '../domain/insights';
  import RowChart from './RowChart.svelte';

  let { chart }: { chart: Extract<Chart, { kind: 'bars' }> } = $props();

  const label = $derived(`${chart.measure}: ` + chart.rows.map((r) => r.tip).join('; '));
</script>

<RowChart
  rows={chart.rows}
  axis={chart.axis}
  {label}
  spacing={30}
  gridTop={4}
  plotLeft={118}
  plotRight={48}
  rightSize={12}
>
  {#snippet mark(r, x, y)}
    <rect
      class="bar"
      class:top={r.top}
      x={x(0)}
      y={y - 7}
      width={Math.max(2, x(r.value) - x(0))}
      height="14"
      rx="4"
    />
  {/snippet}
</RowChart>

<style>
  .bar {
    fill: var(--cream);
    fill-opacity: 0.85;
  }

  .bar.top {
    fill: var(--amber);
    fill-opacity: 1;
  }
</style>
