<script lang="ts">
  // Score 0–10: tap to choose, slide to refine, tap the chosen score again to clear it.
  // Starts empty. The chosen score reads as words next to the title, as the taste sliders do
  // ("Very good"). The last score with this recipe is a dashed cherry outline that sets nothing.
  // While a finger is on the row, a bubble above it shows the score under the finger, which the
  // finger itself covers on the narrow buttons (built without a design).
  import { scoreWords } from '../domain/taste';

  let {
    value,
    previous,
    onchange
  }: { value: number | null; previous: number | null; onchange: (v: number | null) => void } =
    $props();

  const SCORES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  let row: HTMLDivElement | undefined = $state();
  let startedOn: number | null = null;
  /** The score under the finger while it is on the row. */
  let under: number | null = $state(null);
  let slid = false;

  function scoreAt(clientX: number): number {
    const box = row!.getBoundingClientRect();
    const share = Math.min(0.999, Math.max(0, (clientX - box.left) / box.width));
    return Math.floor(share * SCORES.length);
  }

  function onpointerdown(e: PointerEvent) {
    row!.setPointerCapture(e.pointerId);
    startedOn = scoreAt(e.clientX);
    if (e.pointerType !== 'mouse') under = startedOn;
    slid = false;
  }

  function onpointermove(e: PointerEvent) {
    if (startedOn === null || !row!.hasPointerCapture(e.pointerId)) return;
    const score = scoreAt(e.clientX);
    if (under !== null) under = score;
    if (score !== startedOn || slid) {
      slid = true;
      if (score !== value) onchange(score);
    }
  }

  function onpointerup(e: PointerEvent) {
    if (startedOn === null) return;
    const score = scoreAt(e.clientX);
    if (!slid) onchange(score === value ? null : score);
    startedOn = null;
    under = null;
  }

  function onkeydown(e: KeyboardEvent, n: number) {
    // Keyboard and screen readers: Enter or Space chooses, as a tap would.
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onchange(n === value ? null : n);
    }
  }
</script>

<div class="score">
  <div class="head">
    <div class="title">
      <h2>Score</h2>
      {#if value !== null}
        <span class="words">{scoreWords(value)}</span>
      {/if}
    </div>
    {#if previous !== null}
      <span class="previous"><span class="marker"></span>Last with this recipe: {previous}</span>
    {:else}
      <span class="none">No earlier score</span>
    {/if}
  </div>
  <div
    bind:this={row}
    class="cn-score"
    role="radiogroup"
    aria-label="Overall score 0 to 10"
    tabindex="-1"
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    onpointercancel={() => {
      startedOn = null;
      under = null;
    }}
  >
    {#if under !== null}
      <span
        class="bubble"
        style:left="{((under + 0.5) / SCORES.length) * 100}%"
        style:transform="translateX({under <= 1 ? -20 : under >= 9 ? -80 : -50}%)"
        aria-hidden="true"><strong>{under}</strong> {scoreWords(under)}</span
      >
    {/if}
    {#each SCORES as n (n)}
      <button
        type="button"
        role="radio"
        aria-checked={value === n}
        aria-label={n === previous ? `${n}, last score with this recipe` : undefined}
        class:is-previous={n === previous}
        onkeydown={(e) => onkeydown(e, n)}>{n}</button
      >
    {/each}
  </div>
</div>

<style>
  .score {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .title {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }

  .words {
    font-size: 14px;
    color: var(--ink-muted);
  }

  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }

  .previous,
  .none {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
  }

  .previous {
    color: var(--cherry);
  }

  .none {
    color: var(--ink-muted);
  }

  .marker {
    width: 8px;
    height: 8px;
    border-radius: 4px;
    border: 1.5px dashed var(--cherry);
  }

  /* Eleven scores from 0, one more than the design system's row of ten; sliding helps on the
     narrower buttons. */
  .cn-score {
    position: relative;
    grid-template-columns: repeat(11, minmax(0, 1fr));
    gap: 3px;
    touch-action: none;
  }

  /* Above the finger; at either end it leans inwards, so it stays on the screen. */
  .bubble {
    position: absolute;
    bottom: calc(100% + 8px);
    z-index: 1;
    padding: 6px 12px;
    border-radius: var(--radius-pill);
    background: var(--amber);
    color: var(--on-amber);
    font-size: 14px;
    white-space: nowrap;
    pointer-events: none;
  }
</style>
