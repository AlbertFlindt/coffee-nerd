<script lang="ts">
  // ScoreRing (design-system/components.md): a shot's score as an amber arc of 10 around the number.
  // Not rated: an empty ring; the caller puts the Rate button over it.
  let { score }: { score: number | null } = $props();
  const r = 44;
  const length = 2 * Math.PI * r;
</script>

<span class="cn-score-ring" aria-label={score === null ? 'Not rated' : `Score ${score} of 10`}>
  <svg viewBox="0 0 96 96" aria-hidden="true">
    <circle class="cn-score-ring__track" cx="48" cy="48" {r} />
    {#if score !== null && score > 0}
      <circle
        class="cn-score-ring__arc"
        cx="48"
        cy="48"
        {r}
        stroke-dasharray="{(length * score) / 10} {length}"
        transform="rotate(-90 48 48)"
      />
    {/if}
  </svg>
  {#if score !== null}
    <span class="cn-score-ring__value" aria-hidden="true">{score}<small>of 10</small></span>
  {/if}
</span>
