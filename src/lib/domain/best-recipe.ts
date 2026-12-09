// "Best recipe": used on Home, the bean detail page, the Journal and as the re-buy starting point.
// Never stored (docs/SPEC.md §4.3).
import { mean, standardDeviation } from './statistics';

export type RecipeShots = {
  recipeId: string;
  /** Every shot of the recipe; `score` is null when not rated. `brewedAt` is UTC milliseconds. */
  shots: { score: number | null; brewedAt: number }[];
};

export type BestRecipe = {
  recipeId: string;
  /** The average score of the recipe's rated shots; with one rated shot, that shot's score. */
  score: number;
  ratedShots: number;
};

/** A recipe needs this many rated shots before its own spread counts (docs/SPEC.md §4.3). */
const OWN_SPREAD_FROM = 3;
/** Standings closer than this are equal: they are sums of floating-point square roots. */
const EPSILON = 1e-9;

type Candidate = {
  recipeId: string;
  scores: number[];
  average: number | null;
  /** The average less the uncertainty of the average; null without a rated shot. */
  standing: number | null;
  latest: number;
};

const scoresOf = (shots: RecipeShots['shots']) =>
  shots.flatMap((s) => (s.score === null ? [] : [s.score]));

/**
 * Each recipe's standing: its average score less σ ÷ √n, n its rated shots. σ is the recipe's own
 * spread from 3 rated shots; below that, the spread of every rated shot compared (0 when there is
 * only one). So one lucky shot, and a recipe that swings, both stand lower.
 */
function candidates(recipes: readonly RecipeShots[]): Candidate[] {
  const spreadOfAll = standardDeviation(recipes.flatMap((r) => scoresOf(r.shots))) ?? 0;
  return recipes.map(({ recipeId, shots }) => {
    const scores = scoresOf(shots);
    const average = mean(scores);
    const spread = scores.length >= OWN_SPREAD_FROM ? standardDeviation(scores)! : spreadOfAll;
    return {
      recipeId,
      scores,
      average,
      standing: average === null ? null : average - spread / Math.sqrt(scores.length),
      latest: Math.max(...shots.map((s) => s.brewedAt))
    };
  });
}

/**
 * Best first: the higher standing, ties to more rated shots, then to the latest shot. Recipes
 * without a rated shot come last, most recent first.
 */
function compare(a: Candidate, b: Candidate): number {
  if ((a.standing === null) !== (b.standing === null)) return a.standing === null ? 1 : -1;
  const standing = (b.standing ?? 0) - (a.standing ?? 0);
  if (Math.abs(standing) > EPSILON) return standing;
  return b.scores.length - a.scores.length || b.latest - a.latest;
}

function ranked(recipes: readonly RecipeShots[]): Candidate[] {
  return candidates(recipes).sort(compare);
}

/**
 * The recipe with the highest standing (its average score less the uncertainty of that average),
 * so a recipe with many good shots beats one lucky shot. Ties go to more rated shots, then to the
 * most recently brewed recipe (its latest shot). No rated shots at all gives null.
 */
export function bestRecipe(recipes: readonly RecipeShots[]): BestRecipe | null {
  const winner = ranked(recipes)[0];
  if (!winner || winner.average === null) return null;
  return { recipeId: winner.recipeId, score: winner.average, ratedShots: winner.scores.length };
}

/**
 * A bean's recipes "best first", ranked by the best-recipe rule; recipes without a rated shot
 * last, most recent first. The first is the best recipe.
 */
export function rankRecipes(recipes: readonly RecipeShots[]): string[] {
  return ranked(recipes).map((c) => c.recipeId);
}

/**
 * Recipes worth brewing again: one or two rated shots whose average is above the best recipe's.
 * Never the best recipe itself.
 */
export function promisingRecipes(recipes: readonly RecipeShots[]): string[] {
  const [best, ...rest] = ranked(recipes);
  if (!best || best.average === null) return [];
  return rest
    .filter(
      (c) => c.average !== null && c.scores.length < OWN_SPREAD_FROM && c.average > best.average!
    )
    .map((c) => c.recipeId);
}

/**
 * A recipe's score on the bean detail page: the average of its rated shots with one decimal and
 * their spread beneath it ("8.4", "± 0.3"); with one rated shot, the score and "1 rated". Null
 * with none.
 */
export function recipeScore(shots: RecipeShots['shots']): { average: string; note: string } | null {
  const scores = scoresOf(shots);
  if (scores.length === 0) return null;
  if (scores.length === 1) return { average: String(scores[0]), note: '1 rated' };
  return {
    average: mean(scores)!.toFixed(1),
    note: `± ${standardDeviation(scores)!.toFixed(1)}`
  };
}
