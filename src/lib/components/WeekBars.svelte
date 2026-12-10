<script lang="ts">
  // WeekBars (design-system/components.md): one bar per day Monday–Sunday, its height the shots
  // that day scaled to the busiest day. Today is ink, days without shots a stub, days ahead dashed.
  import type { WeekDay } from '#lib/domain/home.ts';

  let { days }: { days: WeekDay[] } = $props();
  const most = $derived(Math.max(1, ...days.map((d) => d.shots)));
  const FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
</script>

<div class="cn-week" role="img" aria-label={days.map((d, i) => `${FULL[i]} ${d.shots}`).join(', ')}>
  {#each days as d, i (i)}
    <span
      class="cn-week__day"
      class:cn-week__day--empty={d.when !== 'ahead' && d.shots === 0}
      class:cn-week__day--today={d.when === 'today'}
      class:cn-week__day--ahead={d.when === 'ahead'}
    >
      <span
        class="cn-week__bar"
        style:height={d.shots === 0 ? '6px' : `calc(6px + (100% - 26px) * ${d.shots / most})`}
      ></span>
      <span class="cn-week__name">{d.name}</span>
    </span>
  {/each}
</div>
