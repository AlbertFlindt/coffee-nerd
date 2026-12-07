<script lang="ts">
  // Grind against shot time, and ratio against balance (Insights, built without a design, drawn like
  // Home's Time vs. yield): one point per shot, grind (or ratio) across and time (or balance) up, and the line that follows most shots. Shot time is
  // a measure, not a score: the line is cream, the points secondary. Tapping a point shows its numbers,
  // and those of every shot drawn on top of it (shots at one grind often are).
  import { decimalText, statText, type Chart } from '../domain/insights';

  let { chart }: { chart: Extract<Chart, { kind: 'scatter' }> } = $props();

  const LEFT = 34;
  const RIGHT = 10;
  const TOP = 8;
  const BOTTOM = 22;
  const HEIGHT = 180;
  const HIT_RADIUS = 12;
  let width = $state(0);
  let chosen: number | null = $state(null);

  const xAxis = $derived(chart.x.axis);
  const yAxis = $derived(chart.y.axis);
  const x = (v: number) =>
    LEFT + ((v - xAxis.from) / (xAxis.to - xAxis.from)) * (width - RIGHT - LEFT);
  const y = (v: number) =>
    TOP + ((yAxis.to - v) / (yAxis.to - yAxis.from)) * (HEIGHT - BOTTOM - TOP);
  // The line across the plot, kept inside the time axis.
  const clampY = (v: number) => Math.min(yAxis.to, Math.max(yAxis.from, v));
  const lineAt = (v: number) => clampY(chart.line!.slope * v + chart.line!.intercept);

  const describe = (p: { x: number; y: number }) =>
    `${chart.x.measure} ${statText(p.x)}: ${decimalText(p.y)} ${chart.y.unit}`;
  /** The shots drawn where the chosen one is: within the reach of a tap. */
  const under = $derived.by(() => {
    if (chosen === null) return [];
    const c = chart.points[chosen];
    return chart.points.filter(
      (p) => Math.hypot(x(p.x) - x(c.x), y(p.y) - y(c.y)) <= HIT_RADIUS && p.x === c.x
    );
  });
  const tip = $derived(
    under.length <= 1
      ? chosen === null
        ? ''
        : describe(chart.points[chosen])
      : `${chart.x.measure} ${statText(under[0].x)}, ${under.length} shots: ` + spread(under)
  );
  /** Up to three shots one by one; more as their range, so the tip stays one line. */
  function spread(points: { y: number }[]): string {
    if (points.length <= 3)
      return points.map((p) => `${decimalText(p.y)} ${chart.y.unit}`).join(', ');
    const ys = points.map((p) => p.y);
    return `${decimalText(Math.min(...ys))} to ${decimalText(Math.max(...ys))} ${chart.y.unit}`;
  }
  const label = $derived(
    `${chart.y.measure} against ${chart.x.measure.toLowerCase()}, ${chart.points.length} shots: ` +
      chart.points.map(describe).join('; ')
  );
</script>

<div class="chart" bind:clientWidth={width}>
  {#if width > 0}
    <svg {width} height={HEIGHT} viewBox="0 0 {width} {HEIGHT}" role="img" aria-label={label}>
      {#each yAxis.ticks as tick, i (tick)}
        <line class="grid" x1={LEFT} y1={y(tick)} x2={width - RIGHT} y2={y(tick)} />
        <!-- A named scale (balance: Sour … Bitter) shows its words in place of numbers. -->
        <text class="caption" x="0" y={y(tick) + 4}
          >{yAxis.labels?.[i] ?? `${tick} ${chart.y.unit}`}</text
        >
      {/each}
      {#each xAxis.ticks as tick (tick)}
        <line class="grid" x1={x(tick)} y1={TOP} x2={x(tick)} y2={HEIGHT - BOTTOM} />
        <text class="caption" x={x(tick)} y={HEIGHT - 4} text-anchor="middle">{tick}</text>
      {/each}
      {#if chart.line}
        <line
          class="fit"
          x1={x(xAxis.from)}
          y1={y(lineAt(xAxis.from))}
          x2={x(xAxis.to)}
          y2={y(lineAt(xAxis.to))}
        />
      {/if}
      {#each chart.points as p (p.shotId)}
        <circle class="dot" class:chosen={under.includes(p)} cx={x(p.x)} cy={y(p.y)} r="4.5" />
      {/each}
      {#each chart.points as p, i (p.shotId)}
        <circle
          class="hit"
          cx={x(p.x)}
          cy={y(p.y)}
          r={HIT_RADIUS}
          role="button"
          tabindex="0"
          aria-label={describe(p)}
          aria-pressed={chosen === i}
          onclick={() => (chosen = chosen === i ? null : i)}
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              chosen = chosen === i ? null : i;
            }
          }}
        />
      {/each}
    </svg>
    {#if chosen !== null}
      <div class="tip" aria-hidden="true">{tip}</div>
    {/if}
  {/if}
</div>

<style>
  .chart {
    position: relative;
  }

  svg {
    display: block;
  }

  .grid {
    stroke: var(--chart-grid);
    stroke-width: 1;
  }

  .caption {
    fill: var(--ink-muted);
    font-size: 11px;
  }

  .fit {
    stroke: var(--cream);
    stroke-width: 2;
    stroke-linecap: round;
  }

  /* Shots at one grind sit on top of each other; seen through, more shots read darker. */
  .dot {
    fill: var(--chart-secondary);
    fill-opacity: 0.8;
  }

  .dot.chosen {
    fill: var(--ink);
    fill-opacity: 1;
  }

  .hit {
    fill: transparent;
    outline: none;
    cursor: pointer;
  }

  .hit:focus-visible {
    stroke: var(--ink-muted);
    stroke-width: 1.5;
  }

  .tip {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -4px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    background: var(--control);
    color: var(--ink);
    font-size: 12px;
    font-weight: 600;
    pointer-events: none;
  }
</style>
