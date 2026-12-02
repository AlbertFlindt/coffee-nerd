<script lang="ts">
  // Shots out of line (Insights, built without a design): one row per shot with its bean and day,
  // its time and how far it ran from the shots like it. A tap opens the shot.
  import { resolve } from '$app/paths';
  import type { Chart } from '../domain/insights';

  let { chart }: { chart: Extract<Chart, { kind: 'shots' }> } = $props();
</script>

<ul class="shots">
  {#each chart.rows as row (row.shotId)}
    <li>
      <a class="row cn-tap" href={resolve('/journal/[id]', { id: row.shotId })}>
        <span class="what">
          <span class="label">{row.label}</span>
          <span class="note">{row.note}</span>
        </span>
        <span class="value">{row.value}</span>
        <svg class="chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3l5 5-5 5" />
        </svg>
      </a>
    </li>
  {/each}
</ul>

<style>
  .shots {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch-min);
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    background: var(--control);
    color: var(--ink);
    text-decoration: none;
  }

  .what {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .label {
    font-size: 14px;
    font-weight: 600;
  }

  .note {
    font-size: 12px;
    color: var(--ink-muted);
  }

  .value {
    font-size: 15px;
    font-weight: 700;
    color: var(--cream);
  }

  .chevron path {
    fill: none;
    stroke: var(--ink-muted);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
