<script lang="ts">
  // When you brew (Insights, built without a design): weekdays down, the hours brewed across, each
  // cell darker cream for more shots; empty hours are the faint grid color. Tapping a cell shows its
  // count; sliding a finger sideways along a weekday moves along its hours.
  import type { Chart } from '../domain/insights';
  import { slideToPick } from '../slide-to-pick';

  let { chart }: { chart: Extract<Chart, { kind: 'heatmap' }> } = $props();

  let chosen: { row: number; column: number } | null = $state(null);
  const DAY_WIDTH = 78;
  const CELL_HEIGHT = 24;
  const GAP = 3;
  const most = $derived(Math.max(1, ...chart.counts.flat()));
  const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
  const describe = (row: number, column: number) => {
    const n = chart.counts[row][column];
    return `${chart.rows[row]} ${clock(chart.hours[column])}: ${n} ${n === 1 ? 'shot' : 'shots'}`;
  };
  let grid: HTMLDivElement | undefined = $state();
  /** The cell under the finger: its weekday from the height, its hour from the columns after the day. */
  const pickCell = (px: number, py: number) => {
    if (!grid) return;
    const clamp = (n: number, last: number) => Math.min(last, Math.max(0, Math.floor(n)));
    const row = clamp(py / (CELL_HEIGHT + GAP), chart.rows.length - 1);
    const columnWidth = (grid.clientWidth - DAY_WIDTH) / chart.hours.length;
    chosen = { row, column: clamp((px - DAY_WIDTH) / columnWidth, chart.hours.length - 1) };
  };
  // Hours labelled under the grid: at most 6, from the first.
  const every = $derived(Math.ceil(chart.hours.length / 6));
  const label = $derived(
    'Shots per weekday and hour: ' +
      chart.rows
        .flatMap((_, r) => chart.hours.map((__, c) => [r, c] as const))
        .filter(([r, c]) => chart.counts[r][c] > 0)
        .map(([r, c]) => describe(r, c))
        .join('; ')
  );
</script>

<div class="heatmap" role="img" aria-label={label}>
  <div
    class="grid"
    bind:this={grid}
    use:slideToPick={pickCell}
    style:grid-template-columns="{DAY_WIDTH}px repeat({chart.hours.length}, minmax(0, 1fr))"
  >
    {#each chart.rows as day, r (day)}
      <span class="day">{day}</span>
      {#each chart.hours as hour, c (hour)}
        {@const n = chart.counts[r][c]}
        <button
          type="button"
          class="cell"
          class:empty={n === 0}
          style:--share={0.2 + (0.8 * n) / most}
          aria-label={describe(r, c)}
          aria-pressed={chosen?.row === r && chosen?.column === c}
          onclick={() =>
            (chosen = chosen?.row === r && chosen?.column === c ? null : { row: r, column: c })}
        ></button>
      {/each}
    {/each}
    <span></span>
    {#each chart.hours as hour, c (hour)}
      <span class="hour">{c % every === 0 ? String(hour).padStart(2, '0') : ''}</span>
    {/each}
  </div>
  {#if chosen}
    <div class="tip" aria-hidden="true">{describe(chosen.row, chosen.column)}</div>
  {/if}
</div>

<style>
  .grid {
    display: grid;
    gap: 3px;
    align-items: center;
  }

  .day {
    font-size: 12px;
    color: var(--ink-muted);
  }

  /* 24 px: taller than the 18 px first built, and the whole row slides. Keep in step with CELL_HEIGHT. */
  .cell {
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: var(--cream);
    opacity: var(--share);
  }

  .cell.empty {
    background: var(--chart-grid);
    opacity: 1;
  }

  .cell:focus-visible {
    outline: 1.5px solid var(--ink-muted);
  }

  .hour {
    font-size: 11px;
    color: var(--ink-muted);
    text-align: left;
  }

  .tip {
    margin-top: var(--space-2);
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    background: var(--control);
    color: var(--ink);
    font-size: 12px;
    font-weight: 600;
  }
</style>
