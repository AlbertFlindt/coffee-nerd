<script lang="ts">
  // Home: the app banner with the gear, the bean pill, then three cards for that bean: the last shot
  // (the HeroCard, with the best recipe), this week, and the graphs. Everything follows the bean on the pill.
  // A shot still on the phone is the Last shot at once.
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import BottomSheet from '#lib/components/BottomSheet.svelte';
  import DialInGraph from '#lib/components/DialInGraph.svelte';
  import DotPlot from '#lib/components/DotPlot.svelte';
  import TimeYieldGraph from '#lib/components/TimeYieldGraph.svelte';
  import RateSheet from '#lib/components/RateSheet.svelte';
  import SavedBar from '#lib/components/SavedBar.svelte';
  import TabBar from '#lib/components/TabBar.svelte';
  import WaitingLine from '#lib/components/WaitingLine.svelte';
  import { recipeTagText } from '#lib/domain/fingerprint.ts';
  import { CONSISTENCY_MINIMUM, HOME_GRAPHS, type HomeGraphId } from '#lib/domain/home.ts';
  import BeanTile from '#lib/components/BeanTile.svelte';
  import Metric from '#lib/components/Metric.svelte';
  import ScoreRing from '#lib/components/ScoreRing.svelte';
  import WeekBars from '#lib/components/WeekBars.svelte';
  import { clockTime, dayLabel } from '#lib/domain/journal.ts';
  import { lastShotWithWaiting, waitingFormQuery } from '#lib/domain/waiting.ts';
  import { takeSavedOnPhone, waiting } from '#lib/shot-queue.svelte.ts';
  import logo from '../../design-system/logo/coffee-nerd-mark.svg';
  import { edgeFade } from '#lib/edge-fade.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const home = $derived(data.home);
  let beanSheet = $state(false);
  let rating = $state(false);
  // A chip shows its graph at once and is kept for next time in the background (offline too).
  let picked: HomeGraphId | null = $state(null);
  const chosenGraph = $derived(picked ?? (home.state === 'ready' ? home.graphChoice : 'dial-in'));
  const now = Date.now();
  // A shot just kept on the phone shows the usual "Shot saved" bar.
  const savedOnPhone = takeSavedOnPhone();
  const lastShot = $derived(
    home.state === 'ready'
      ? lastShotWithWaiting(home.lastShot, home.bean.id, waiting.entries, data.userId ?? '')
      : null
  );
</script>

<header class="banner">
  <img src={logo} width="40" height="40" alt="" />
  <h1>Coffee Nerd</h1>
  <a class="gear cn-tap" href={resolve('/settings')} aria-label="Settings">
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      ><circle cx="12" cy="12" r="3" /><path
        d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"
      /></svg
    >
  </a>
</header>

{#if home.state === 'no-bean'}
  <main>
    <!-- Not designed yet. -->
    <section class="cn-card empty-card" aria-label="No open beans">
      <h2>No open beans</h2>
      <a class="cn-btn-secondary cn-tap add" href={resolve('/library/beans/new')}>Add bean</a>
    </section>
  </main>
{:else}
  {@const last = lastShot}
  <div class="scope">
    <button
      type="button"
      class="pill cn-tap"
      aria-haspopup="dialog"
      aria-label="{home.bean.label}, choose another bean"
      onclick={() => (beanSheet = true)}
    >
      <span class="pill-label">{home.bean.label}</span>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg
      >
    </button>
    <span class="open">{home.openBeans.length} open</span>
  </div>

  <main>
    <section class="cn-hero last" aria-label="Last shot">
      {#if last}
        <!-- The card opens the shot, and its Back returns here. -->
        <a
          class="shot-link cn-tap"
          href={last.waiting?.form
            ? resolve(`/shot/new${waitingFormQuery(last.id, last.waiting.form.beanId, 'home')}`)
            : resolve('/journal/[id]?from=home', { id: last.id })}
        >
          <span class="card-top">
            <h2>Last shot</h2>
            <span class="muted"
              >{`${dayLabel(last.brewedAt, now, home.timeZone)} ${clockTime(last.brewedAt, home.timeZone)}`}</span
            >
          </span>
          <span class="shot">
            <ScoreRing score={last.score} />
            <span class="cn-metrics values">
              {#each last.values as v (v.label)}
                <Metric label={v.label} value={v.value} unit={v.unit} />
              {/each}
            </span>
          </span>
        </a>
        {#if last.score === null}
          <!-- The Rate button sits over the empty ring (a button cannot be inside a link). -->
          <button
            type="button"
            class="rate cn-tap"
            aria-label="Rate the shot at {clockTime(last.brewedAt, home.timeZone)}"
            onclick={() => (rating = true)}>Rate</button
          >
        {/if}
        <div class="cn-inset">
          <span class="tags">
            <span class="cn-tag" class:cn-tag--new={last.recipeTag.kind === 'new'}
              >{recipeTagText(last.recipeTag)}</span
            >
            {#if last.waiting}<WaitingLine status={last.waiting.status} />{/if}
          </span>
          {#if home.best}
            <!-- Opens the bean page, where Brew next lives. -->
            <a
              class="cn-best best cn-tap"
              href={resolve('/library/beans/[id]', { id: home.bean.id })}
              >Your best · <b>{home.best.average}</b>
              <span class="cn-best__spread">{home.best.note}</span></a
            >
          {/if}
        </div>
      {:else}
        <h2>Last shot</h2>
        <!-- Not designed yet. -->
        <p class="muted">No shots yet</p>
      {/if}
    </section>

    <section class="cn-card week" aria-label="This week">
      <div class="week-bars">
        <div class="card-top">
          <span class="muted">This week</span>
          <span class="count"
            ><b>{home.week.shots}</b> {home.week.shots === 1 ? 'shot' : 'shots'}</span
          >
        </div>
        <WeekBars days={home.week.days} />
      </div>
      <div class="average">
        <span class="muted">Average</span>
        <span class="avg">{home.week.average === null ? '–' : home.week.average.toFixed(1)}</span>
        <span class="muted"
          >{home.week.shots === 0
            ? 'No shots yet'
            : `${home.week.rated} of ${home.week.shots} rated`}</span
        >
      </div>
    </section>

    <section class="graph" aria-label="Graphs">
      <form method="POST" action="?/graph" use:enhance={() => async () => {}}>
        <div class="cn-tabs chips" role="tablist" aria-label="Graph" use:edgeFade>
          {#each HOME_GRAPHS as g (g.id)}
            <button
              type="submit"
              name="graph"
              value={g.id}
              role="tab"
              class="chip"
              aria-selected={chosenGraph === g.id}
              aria-controls="home-graph"
              onclick={() => (picked = g.id)}>{g.label}</button
            >
          {/each}
        </div>
      </form>
      <div id="home-graph" class="chart" role="tabpanel">
        {#if chosenGraph === 'dial-in'}
          {#if home.graph}
            <span class="muted small"
              >Score per shot · last {home.graph.points.length} rated shots</span
            >
            <DialInGraph graph={home.graph} />
          {:else}
            <span class="muted small">Score per shot</span>
            <!-- Not designed yet. -->
            <p class="muted">
              {last === null
                ? 'No shots yet'
                : home.ratedShots === 1
                  ? 'Rate 1 more shot to see your progress here.'
                  : 'Rate 2 shots to see your progress here.'}
            </p>
          {/if}
        {:else if chosenGraph === 'time-yield'}
          <!-- Not designed yet: the chart, its caption and its empty state. -->
          {#if home.timeYield}
            <span class="muted small"
              >Yield against time · last {home.timeYield.points.length} shots</span
            >
            <TimeYieldGraph graph={home.timeYield} />
          {:else}
            <span class="muted small">Yield against time</span>
            <p class="muted">
              {last === null
                ? 'No shots yet'
                : 'Enter a time and a yield on 2 shots to see them here.'}
            </p>
          {/if}
        {:else if chosenGraph === 'roast-age'}
          <!-- Not designed yet: the chart, its caption and its empty state. -->
          <span class="muted small">Average score by days since roast</span>
          {#if home.roastAge}
            <DotPlot
              chart={{ kind: 'mean-sigma', measure: 'Score', ...home.roastAge }}
              plotLeft={84}
              spacing={30}
            />
          {:else}
            <p class="muted">
              {last === null
                ? 'No shots yet'
                : 'Rate 2 shots in each of two weeks since roast to compare them here.'}
            </p>
          {/if}
        {:else}
          <!-- Not designed yet: the chart, its caption and its empty state. -->
          <span class="muted small"
            >Shot time per recipe brewed {CONSISTENCY_MINIMUM} times or more</span
          >
          {#if home.consistency}
            <DotPlot
              chart={{ kind: 'mean-sigma', measure: 'Shot time', unit: 's', ...home.consistency }}
              plotLeft={100}
              spacing={30}
            />
          {:else}
            <p class="muted">
              {last === null
                ? 'No shots yet'
                : `Brew a recipe ${CONSISTENCY_MINIMUM} times with a time to see how steady it is.`}
            </p>
          {/if}
        {/if}
      </div>
    </section>
  </main>

  {#if beanSheet}
    <BottomSheet
      label="Choose a bean"
      short
      closeLabel="Close bean list"
      onclose={() => (beanSheet = false)}
    >
      <div class="sheet-head">
        <h2 class="cn-type-heading">Open beans</h2>
        <span class="muted"
          >{home.openBeans.length} {home.openBeans.length === 1 ? 'bag' : 'bags'}</span
        >
      </div>
      <!-- The bean chosen here is also the one "+" starts from. -->
      <form
        class="cn-rail beans"
        method="POST"
        action="?/bean"
        use:enhance={() => {
          beanSheet = false;
        }}
      >
        {#each home.openBeans as b (b.id)}
          <button
            type="submit"
            name="beanId"
            value={b.id}
            class="cn-bean-tile cn-tap"
            aria-pressed={b.id === home.bean.id}
          >
            <BeanTile
              name={b.name}
              roaster={b.roaster}
              days={b.roastAgeDays}
              state={b.id === home.bean.id ? 'On Home' : b.left}
            />
          </button>
        {/each}
      </form>
    </BottomSheet>
  {/if}

  {#if rating && last}
    <RateSheet
      shot={{ ...last, beanName: home.bean.name }}
      timeZone={home.timeZone}
      onclose={() => (rating = false)}
    />
  {/if}
{/if}

<SavedBar flash={data.flash ?? savedOnPhone} from="home" />
<TabBar current="home" />

<style>
  .banner {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 64px;
    flex: none;
    padding: 0 12px 0 var(--space-5);
  }

  h1 {
    flex: 1;
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .gear {
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--touch-min);
    height: var(--touch-min);
    border-radius: var(--radius-pill);
    color: var(--ink-muted);
  }

  .scope {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: 56px;
    flex: none;
    padding: 0 var(--space-5);
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    height: var(--touch-min);
    padding: 0 14px;
    border: none;
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--ink);
    font-size: 15px;
    font-weight: 600;
  }

  .pill svg {
    flex: none;
    color: var(--ink-muted);
  }

  .pill-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .open {
    flex: none;
    font-size: 13px;
    color: var(--ink-muted);
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-1) var(--space-5) var(--space-3);
    overflow: hidden;
  }

  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
  }

  p {
    margin: 0;
  }

  .muted {
    color: var(--ink-muted);
  }

  .small {
    font-size: 13px;
  }

  .last {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
  }

  .shot-link {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: -6px;
    padding: 6px;
    border-radius: var(--radius-lg);
    color: var(--ink);
    text-decoration: none;
  }

  .card-top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-2);
  }

  .card-top .muted {
    font-size: 13px;
  }

  .shot {
    display: flex;
    align-items: center;
    gap: var(--space-5);
  }

  .values {
    flex: 1;
    min-width: 0;
  }

  /* An unrated shot: a dashed amber "Rate" over the empty ring, your input still to give. The ring
     moves with the height of the values beside it, so the button is anchored to the ring itself. */
  .shot :global(.cn-score-ring) {
    anchor-name: --score-ring;
  }

  .rate {
    position: absolute;
    /* Without anchor positioning: where the ring sits when the values are as tall as it. */
    left: calc(var(--space-5) + 10px);
    top: calc(var(--space-4) + 44px);
    width: 76px;
    height: 76px;
    border-radius: 50%;
    background: none;
    border: 1.5px dashed var(--amber);
    color: var(--amber);
    font-size: 15px;
    font-weight: 700;
  }

  @supports (anchor-name: --score-ring) {
    .rate {
      position-anchor: --score-ring;
      top: anchor(center);
      left: anchor(center);
      translate: -50% -50%;
    }
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) 10px;
    min-width: 0;
  }

  .best {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: var(--touch-min);
    margin: -10px 0;
    text-decoration: none;
  }

  .week {
    flex: none;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 110px;
    gap: var(--space-5);
    padding: 14px var(--space-5);
  }

  .week-bars {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: 13px;
  }

  .count {
    color: var(--ink-muted);
    font-size: 14px;
  }

  .count b {
    color: var(--ink);
    font-size: 17px;
    font-weight: 700;
  }

  .average {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    font-size: 13px;
  }

  .avg {
    font-size: 28px;
    line-height: 32px;
    font-weight: 600;
  }

  /* The graph takes the height left, so Home fits shorter screens too. */
  .graph {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border-radius: var(--radius-xl);
    background: var(--surface);
  }

  /* As drawn on screen 6: smaller than the Insights chips, cream when chosen (a view, not an input). */
  .chips {
    display: flex;
    gap: 6px;
    /* On a narrow phone the chips slide sideways rather than leave the card, and the side with more
       chips fades out (edge-fade.ts) so none looks cut off. */
    overflow-x: auto;
    --fade-before: 0px;
    --fade-after: 0px;
    mask-image: linear-gradient(
      90deg,
      transparent,
      black var(--fade-before),
      black calc(100% - var(--fade-after)),
      transparent
    );
    /* Each chip is 44 px tall to tap; the pill it shows stays 36 px, as screen 6 draws it, and the
       row takes no more room than before. */
    margin: -4px 0;
  }

  /* Set by edge-fade.ts, outside what Svelte can see. */
  .chips:global([data-more-before]) {
    --fade-before: 32px;
  }

  .chips:global([data-more-after]) {
    --fade-after: 32px;
  }

  .chip {
    position: relative;
    isolation: isolate;
    flex: none;
    height: var(--touch-min);
    padding: 0 12px;
    border: none;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }

  .chip::before {
    content: '';
    position: absolute;
    inset: 4px 0;
    z-index: -1;
    border-radius: var(--radius-pill);
    background: var(--control);
  }

  .chip[aria-selected='true'] {
    background: transparent;
  }

  .chip[aria-selected='true']::before {
    background: var(--cream);
  }

  .chart {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .empty-card {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .add {
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--control);
    text-decoration: none;
  }

  .sheet-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-top: 4px;
    font-size: 13px;
  }

  .sheet-head h2 {
    margin: 0;
  }

  /* The rail runs to the sheet's edges so the next bag peeks in. */
  .beans {
    margin: 0 calc(-1 * var(--space-5));
  }
</style>
