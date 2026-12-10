<script lang="ts">
  // Shot detail: the bean as the title, the shot's values as the HeroCard (score ring, Metrics,
  // recipe tag and the recipe's score), setup as Fields, taste, "Compared with this recipe" as
  // RangeBands, the notes in a sheet, and Edit.
  import { resolve } from '$app/paths';
  import { recipeTagText } from '#lib/domain/fingerprint.ts';
  import {
    clockTime,
    compareWithRecipe,
    comparisonText,
    dayLabel,
    roastAgeText
  } from '#lib/domain/journal.ts';
  import { DEFAULT_METHOD, hasTime } from '#lib/domain/method.ts';
  import { tasteWords, type TasteScale } from '#lib/domain/taste.ts';
  import { decimalsFor, formatNumber, formatRatio, type Thousandths } from '#lib/domain/units.ts';
  import TabBar from '#lib/components/TabBar.svelte';
  import BottomSheet from '#lib/components/BottomSheet.svelte';
  import Metric from '#lib/components/Metric.svelte';
  import ScoreRing from '#lib/components/ScoreRing.svelte';
  import { recipeScore } from '#lib/domain/best-recipe.ts';
  import { mean, standardDeviation } from '#lib/domain/statistics.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const shot = $derived(data.shot);
  const when = $derived(
    `${dayLabel(shot.brewedAt, data.now, shot.timeZone)} ${clockTime(shot.brewedAt, shot.timeZone)}`
  );
  const espresso = $derived(shot.method === DEFAULT_METHOD);
  // A brew's ratio is water to coffee; espresso's is yield to coffee.
  const ratio = $derived(formatRatio(espresso ? shot.yield : shot.water, shot.dose));

  const shown = (value: Thousandths, step: Thousandths, atLeast: number) =>
    formatNumber(value, Math.max(atLeast, decimalsFor(value, step)));
  const prev = $derived(shot.previous);
  const metrics = $derived([
    {
      label: 'Grind',
      value: shown(shot.grind, shot.grindStep, 0),
      unit: null,
      changed: prev !== null && prev.grind !== shot.grind
    },
    // A brew's total time is minutes long: whole seconds unless it has decimals. A cold brew shows
    // its steep time where the others show their time.
    hasTime(shot.method)
      ? {
          label: 'Time',
          value: shot.time === null ? '–' : shown(shot.time, shot.steps.time, espresso ? 1 : 0),
          unit: shot.time === null ? null : 's',
          changed: prev !== null && shot.time !== null && prev.time !== shot.time
        }
      : {
          label: 'Steep',
          value: shot.steep === null ? '–' : shown(shot.steep, 1000, 0),
          unit: shot.steep === null ? null : 'h',
          changed: false
        },
    {
      label: 'Dose',
      value: shown(shot.dose, shot.steps.dose, 1),
      unit: 'g',
      changed: prev !== null && prev.dose !== shot.dose
    },
    // A pour over and a cold brew show their water where espresso shows its yield, in whole grams
    // unless it has decimals; the ratio follows the label.
    espresso
      ? {
          label: ratio ? `Yield · ratio ${ratio}` : 'Yield',
          value: shot.yield === null ? '–' : shown(shot.yield, shot.steps.yield, 1),
          unit: shot.yield === null ? null : 'g',
          changed: prev !== null && shot.yield !== null && prev.yield !== shot.yield
        }
      : {
          label: ratio ? `Water · ratio ${ratio}` : 'Water',
          value: shot.water === null ? '–' : shown(shot.water, 1000, 0),
          unit: shot.water === null ? null : 'g',
          changed: false
        }
  ]);
  // The recipe's own score, every rated shot of it this one included: "7.0 ± 1.0" (BestScore).
  const recipe = $derived(
    recipeScore(
      [shot.taste.score, ...shot.recipe.others.map((o) => o.score)].map((score) => ({
        score,
        brewedAt: 0
      }))
    )
  );
  let notesOpen = $state(false);

  // Time and score against the recipe's other shots.
  // A cold brew's steep time is part of its recipe, so only its score is compared.
  const comparisons = $derived([
    ...(hasTime(shot.method)
      ? [
          {
            label: 'Time',
            measure: 'time' as const,
            value:
              shot.time === null
                ? null
                : `${shown(shot.time, shot.steps.time, espresso ? 1 : 0)} s`,
            missing: 'Not set',
            result: compareWithRecipe(
              shot.time,
              shot.recipe.others.map((o) => o.time)
            ),
            others: shot.recipe.others.map((o) => o.time),
            unit: ' s',
            average: (m: number) => `μ ${formatNumber(Math.round(m), 1)}`
          }
        ]
      : []),
    {
      label: 'Score',
      measure: 'score' as const,
      value: shot.taste.score === null ? null : String(shot.taste.score),
      missing: 'Not rated',
      result: compareWithRecipe(
        shot.taste.score,
        shot.recipe.others.map((o) => o.score)
      ),
      others: shot.recipe.others.map((o) => o.score),
      unit: '',
      average: (m: number) => `μ ${m.toFixed(1)}`
    }
  ]);

  // Balance, body and sweetness as small scales, and aftertaste when it is set; the
  // handle sits where the value is.
  const scales: { scale: TasteScale; label: string }[] = $derived([
    { scale: 'balance', label: 'Balance' },
    { scale: 'body', label: 'Body' },
    { scale: 'sweetness', label: 'Sweetness' },
    ...(shot.taste.aftertaste === null
      ? []
      : [{ scale: 'aftertaste' as const, label: 'Aftertaste' }])
  ]);
  // "New recipe" in cherry, what changed after it in muted ink, as on the shot form.
  const [tagMain, ...tagRest] = $derived(recipeTagText(shot.recipeTag).split(' · '));
  const position = (scale: TasteScale, value: number) =>
    scale === 'balance' ? ((value + 10) / 20) * 100 : value * 10;

  // A RangeBand's scale: the recipe's average ± 2σ, widened to hold this shot.
  const band = (value: number, others: readonly (number | null)[]) => {
    const values = others.filter((v): v is number => v !== null);
    const m = mean(values)!;
    const sigma = standardDeviation(values) ?? 0;
    const pad = Math.max(sigma * 2, Math.abs(value - m) * 1.15, m * 0.05, 0.5);
    const from = m - pad;
    const at = (v: number) => ((v - from) / (2 * pad)) * 100;
    return { mean: at(m), from: at(m - sigma), to: at(m + sigma), value: at(value) };
  };
</script>

<header>
  <a
    class="back cn-tap"
    href={data.fromHome
      ? resolve('/')
      : data.filters
        ? resolve(`/journal?${data.filters}`)
        : resolve('/journal')}
    aria-label={data.fromHome ? 'Back to Home' : 'Back to Journal'}
  >
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"></path></svg
    >
  </a>
  <div class="title">
    <h1 class="cn-type-title">{shot.beanName}</h1>
    <span class="when">{when} · {roastAgeText(shot.roastDate, shot.brewedAt, shot.timeZone)}</span>
  </div>
  <!-- The shot form in edit mode. -->
  <a
    class="edit cn-tap"
    href={data.fromHome
      ? resolve('/journal/[id]/edit?from=home', { id: shot.id })
      : resolve('/journal/[id]/edit', { id: shot.id })}>Edit</a
  >
</header>

<main>
  <section class="cn-hero values" aria-label="Core values">
    <div class="shot">
      <ScoreRing score={shot.taste.score} />
      <div class="cn-metrics">
        {#each metrics as m (m.label)}
          <Metric label={m.label} value={m.value} unit={m.unit} changed={m.changed} />
        {/each}
      </div>
    </div>
    <div class="cn-inset">
      <span class="cn-tag" class:cn-tag--new={shot.recipeTag.kind === 'new'}
        >{tagMain}{#if tagRest.length}<span class="tag-detail">{` · ${tagRest.join(' · ')}`}</span
          >{/if}</span
      >
      {#if recipe}
        <span class="cn-best"
          >Recipe · <b>{recipe.average}</b> <span class="cn-best__spread">{recipe.note}</span></span
        >
      {/if}
    </div>
  </section>

  <section class="cn-fields" aria-label="Setup">
    <div class="cn-field cn-field--wide">
      <span class="cn-field__label">Gear</span><span class="cn-field__value">{shot.gear}</span>
    </div>
    {#if shot.setup}
      <div class="cn-field cn-field--wide">
        <span class="cn-field__label">Setup</span><span class="cn-field__value">{shot.setup}</span>
      </div>
    {/if}
    {#if shot.prep}
      {@const [routine, steps] = shot.prep.split(': ')}
      <div class="cn-field cn-field--wide">
        <span class="cn-field__label">Brew prep{steps ? ` · ${routine}` : ''}</span><span
          class="cn-field__value">{(steps ?? routine).split(' · ').join(' → ')}</span
        >
      </div>
    {/if}
  </section>

  <section class="cn-card taste" aria-label="Taste">
    <div class="scales">
      {#each scales as { scale, label } (scale)}
        {@const value = shot.taste[scale]}
        <div class="scale">
          <span class="scale-top"
            ><span class="scale-name">{label}</span><span class="soft words"
              >{tasteWords(scale, value)}</span
            ></span
          >
          <span class="track">
            {#if value !== null}
              <span class="handle" style:left="calc({position(scale, value)}% - 6px)"></span>
            {/if}
          </span>
        </div>
      {/each}
    </div>
    {#if shot.flavors.length || shot.notes}
      <div class="taste-foot">
        {#if shot.flavors.length}
          <ul class="flavors" aria-label="Flavor notes">
            {#each shot.flavors as flavor (flavor)}<li>{flavor}</li>{/each}
          </ul>
        {/if}
        {#if shot.notes}
          <button type="button" class="notes-open cn-tap" onclick={() => (notesOpen = true)}
            >Notes ›</button
          >
        {/if}
      </div>
    {/if}
  </section>

  <section class="cn-card compared" aria-labelledby="compared-title">
    <div class="compared-head">
      <h2 id="compared-title">Compared with this recipe</h2>
      <span class="count"
        >{shot.recipe.shotCount} {shot.recipe.shotCount === 1 ? 'shot' : 'shots'}</span
      >
    </div>
    {#each comparisons as c (c.label)}
      {@const sentence =
        c.result.kind === 'compared' ? comparisonText(c.measure, c.result.sigmas) : null}
      {@const raw = c.measure === 'time' ? shot.time : shot.taste.score}
      <div class="measure">
        <span class="soft-13">{c.label}</span>
        {#if c.result.kind === 'compared' && raw !== null}
          {@const b = band(raw, c.others)}
          <span class="cn-band" aria-hidden="true">
            <span class="cn-band__sigma" style:left="{b.from}%" style:width="{b.to - b.from}%"
            ></span>
            <span class="cn-band__mean" style:left="{b.mean}%"></span>
            <span
              class="cn-band__value"
              class:cn-band__value--score={c.measure === 'score'}
              style:left="{b.value}%"
            ></span>
          </span>
        {:else}
          <span></span>
        {/if}
        <span class="result">
          {#if c.value === null}
            <span class="soft-13">{c.missing}</span>
          {:else}
            <span
              ><b>{c.value}</b>{#if c.result.kind === 'compared'}<span class="soft-13"
                  >{` ${c.average(c.result.mean)}`}</span
                >{/if}</span
            >
            {#if c.result.kind === 'not-enough'}
              <span class="verdict">Not enough shots yet</span>
            {:else if sentence}
              <span class="verdict">{sentence}</span>
            {/if}
          {/if}
        </span>
      </div>
    {/each}
  </section>
</main>

{#if notesOpen && shot.notes}
  <BottomSheet label="Notes" closeLabel="Close notes" short onclose={() => (notesOpen = false)}>
    <!-- The sheet is the "Notes" region. -->
    <div class="notes">
      <span class="notes-label">Notes · just for you</span>
      <span class="notes-text">{shot.notes}</span>
    </div>
  </BottomSheet>
{/if}

<TabBar current="journal" />

<style>
  header {
    display: grid;
    grid-template-columns: 48px 1fr auto;
    align-items: center;
    height: 60px;
    flex: none;
    padding: 0 var(--space-3) 0 var(--space-2);
  }

  .back {
    width: var(--touch-min);
    height: var(--touch-min);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-sm);
    color: var(--ink);
  }

  /* Amber: an action you take. */
  .edit {
    display: flex;
    align-items: center;
    height: var(--touch-min);
    padding: 0 14px;
    border-radius: var(--radius-sm);
    color: var(--amber);
    font-size: 15px;
    font-weight: 600;
    text-decoration: none;
  }

  .title {
    display: flex;
    flex-direction: column;
  }

  h1 {
    margin: 0;
  }

  .when {
    font-size: 12px;
    color: var(--ink-muted);
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-5) var(--space-3);
    /* Designed to fit 412 × 844; a long setup on a shorter screen scrolls rather than cuts off. */
    overflow-y: auto;
    scrollbar-width: none;
  }

  .title {
    min-width: 0;
  }

  .title h1 {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .soft {
    font-size: 13px;
    color: var(--ink-muted);
  }

  .values {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 14px var(--space-5);
  }

  .shot {
    display: flex;
    align-items: center;
    gap: var(--space-5);
  }

  .shot .cn-metrics {
    flex: 1;
    min-width: 0;
  }

  .tag-detail {
    color: var(--ink-muted);
    font-weight: 500;
  }

  .cn-fields {
    flex: none;
    gap: 4px;
  }

  .cn-fields .cn-field {
    padding: 8px 12px;
  }

  .cn-fields .cn-field__value {
    font-size: 13px;
    line-height: 18px;
  }

  .taste {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px var(--space-4);
  }

  .scales {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px var(--space-4);
  }

  .scale {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
  }

  .scale-top {
    display: flex;
    justify-content: space-between;
    gap: var(--space-1);
  }

  .scale-name {
    font-weight: 600;
  }

  .words {
    font-size: 12px;
    text-align: right;
  }

  .track {
    position: relative;
    height: 4px;
    border-radius: 2px;
    background: var(--bg);
  }

  .handle {
    position: absolute;
    top: -4px;
    width: 12px;
    height: 12px;
    border-radius: 6px;
    background: var(--amber);
  }

  .taste-foot {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .flavors {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .flavors li {
    padding: var(--space-1) 10px;
    border-radius: var(--radius-pill);
    background: var(--bg);
    font-size: 13px;
    font-weight: 600;
  }

  .notes-open {
    margin-left: auto;
    min-height: var(--touch-min);
    margin-block: -8px;
    padding: 0 var(--space-1);
    border: none;
    background: none;
    color: var(--ink-muted);
    font-size: 13px;
    font-weight: 600;
  }

  .compared {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px var(--space-4);
  }

  .compared-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }

  .compared h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
  }

  /* The recipe's history is cherry. */
  .count {
    font-size: 12px;
    font-weight: 600;
    color: var(--cherry);
  }

  .measure {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) 132px;
    align-items: center;
    gap: 10px;
    font-size: 13px;
  }

  .measure b {
    font-weight: 700;
  }

  .result {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    text-align: right;
  }

  .soft-13 {
    color: var(--ink-muted);
  }

  .verdict {
    font-size: 12px;
    color: var(--ink-soft);
  }

  .notes {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding-bottom: var(--space-5);
  }

  .notes-label {
    font-size: 12px;
    color: var(--ink-muted);
  }

  .notes-text {
    font-size: 15px;
    line-height: 1.45;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
</style>
