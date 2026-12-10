<script lang="ts">
  // A bag's numbers as Metrics in a grid of three: the label above, the unit muted beside the value
  // ("450 g", "4 shots", "7–84 days").
  import type { Chart } from '../domain/insights';

  let { chart }: { chart: Extract<Chart, { kind: 'stats' }> } = $props();

  /** "450 g" → 450 and "g"; a value without a trailing word stays whole ("1 : 2.0"). */
  function split(text: string): { value: string; unit: string | null } {
    const m = /^(.*\d)\s+([A-Za-z°][A-Za-z ]*)$/.exec(text);
    return m ? { value: m[1], unit: m[2] } : { value: text, unit: null };
  }
</script>

<dl class="cn-metrics tiles">
  {#each chart.tiles as tile (tile.label)}
    {@const parts = split(tile.value)}
    <div class="cn-metric">
      <dt class="cn-metric__label">{tile.label}</dt>
      <dd class="cn-metric__value">
        {parts.value}{#if parts.unit}<span class="cn-metric__unit">{parts.unit}</span>{/if}
      </dd>
    </div>
  {/each}
</dl>

<style>
  .tiles {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    row-gap: var(--space-4);
    margin: 0;
  }

  dd {
    margin: 0;
  }
</style>
