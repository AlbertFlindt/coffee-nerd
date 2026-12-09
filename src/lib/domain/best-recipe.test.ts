import { describe, expect, it } from 'vitest';
import {
  bestRecipe,
  promisingRecipes,
  rankRecipes,
  recipeScore,
  type RecipeShots
} from './best-recipe';

const day = 86_400_000;
const shots = (scores: (number | null)[], start = 0) =>
  scores.map((score, i) => ({ score, brewedAt: start + i * day }));

describe('bestRecipe', () => {
  it('the recipe with the highest average score', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'steady', shots: shots([8, 8, 8, 8]) },
      { recipeId: 'mixed', shots: shots([9, 6]) },
      { recipeId: 'ok', shots: shots([7, 8, 7]) }
    ];
    expect(bestRecipe(recipes)).toEqual({ recipeId: 'steady', score: 8, ratedShots: 4 });
  });

  it('one great shot does not make a recipe best when its other shots are poor', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'peak', shots: shots([10, 5, 6]) },
      { recipeId: 'steady', shots: shots([8, 8]) }
    ];
    expect(bestRecipe(recipes)?.recipeId).toBe('steady');
  });

  it('a recipe rated once counts with that score', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'a', shots: shots([6, 7]) },
      { recipeId: 'b', shots: shots([8]) }
    ];
    expect(bestRecipe(recipes)).toEqual({ recipeId: 'b', score: 8, ratedShots: 1 });
  });

  it('with only one shot, that shot’s recipe is the best recipe', () => {
    expect(bestRecipe([{ recipeId: 'only', shots: shots([4]) }])).toEqual({
      recipeId: 'only',
      score: 4,
      ratedShots: 1
    });
  });

  it('unrated shots do not count toward the average', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'mostly-unrated', shots: shots([9, null, null, 9]) },
      { recipeId: 'rated', shots: shots([8, 8, 8]) }
    ];
    expect(bestRecipe(recipes)).toEqual({ recipeId: 'mostly-unrated', score: 9, ratedShots: 2 });
  });

  it('ties go to the recipe with more rated shots', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'three', shots: shots([8, 8, 8], 10 * day) },
      { recipeId: 'four', shots: shots([8, 8, 8, 8]) }
    ];
    expect(bestRecipe(recipes)?.recipeId).toBe('four');
  });

  it('then to the most recently brewed recipe', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'older', shots: shots([8, 7, 9]) },
      { recipeId: 'newer', shots: shots([9, 8, 7], 5 * day) }
    ];
    expect(bestRecipe(recipes)?.recipeId).toBe('newer');
  });

  it('compares averages exactly (7.67 beats 7.5)', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'a', shots: shots([7, 8, 7, 8]) },
      { recipeId: 'b', shots: shots([8, 8, 7]) }
    ];
    expect(bestRecipe(recipes)?.recipeId).toBe('b');
  });

  it('no rated shots at all means no best recipe', () => {
    expect(bestRecipe([{ recipeId: 'a', shots: shots([null, null]) }])).toBeNull();
    expect(bestRecipe([])).toBeNull();
  });
});

describe('rankRecipes', () => {
  it('by standing: a recipe that swings falls below a steady one with a lower average; unrated last', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'unrated', shots: shots([null, null], 9 * day) },
      { recipeId: 'peak', shots: shots([10, 5]) },
      { recipeId: 'steady', shots: shots([8, 8, 8]) },
      { recipeId: 'ok', shots: shots([7, 7, 7, 7]) },
      { recipeId: 'fine', shots: shots([6]) }
    ];
    expect(rankRecipes(recipes)).toEqual(['steady', 'ok', 'peak', 'fine', 'unrated']);
  });

  it('the first is the best recipe; ties by more rated shots, then the latest', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'older', shots: shots([8], 0) },
      { recipeId: 'newer', shots: shots([8], 5 * day) },
      { recipeId: 'more', shots: shots([8, 8], 0) }
    ];
    expect(rankRecipes(recipes)).toEqual(['more', 'newer', 'older']);
    expect(bestRecipe(recipes)?.recipeId).toBe('more');
  });

  it('recipes without rated shots, most recent first', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'none', shots: [] },
      { recipeId: 'old', shots: shots([null], 0) },
      { recipeId: 'new', shots: shots([null], 3 * day) }
    ];
    expect(rankRecipes(recipes)).toEqual(['new', 'old', 'none']);
  });
});

describe('bestRecipe: one lucky shot is not enough', () => {
  it('twelve steady shots beat one great shot', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'lucky', shots: shots([9], 20 * day) },
      { recipeId: 'steady', shots: shots([8, 9, 8, 8, 9, 8, 8, 9, 8, 8, 9, 9]) },
      { recipeId: 'poor', shots: shots([6, 7]) }
    ];
    expect(bestRecipe(recipes)).toEqual({
      recipeId: 'steady',
      score: 8.416666666666666,
      ratedShots: 12
    });
  });

  it('a recipe with few shots is held back by the bean’s spread', () => {
    // The bean's spread is large, so two 9s are not yet sure to beat a steady 8.5.
    const recipes: RecipeShots[] = [
      { recipeId: 'two-nines', shots: shots([9, 9], 20 * day) },
      { recipeId: 'steady', shots: shots([8, 9, 8, 9, 8, 9]) },
      { recipeId: 'poor', shots: shots([4, 5]) }
    ];
    expect(bestRecipe(recipes)?.recipeId).toBe('steady');
  });

  it('a third equal shot confirms a recipe', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'three-nines', shots: shots([9, 9, 9], 20 * day) },
      { recipeId: 'steady', shots: shots([8, 9, 8, 9, 8, 9]) },
      { recipeId: 'poor', shots: shots([4, 5]) }
    ];
    expect(bestRecipe(recipes)?.recipeId).toBe('three-nines');
  });

  it('a recipe that swings loses to a steady one with the same average', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'swings', shots: shots([10, 6, 10, 6], 20 * day) },
      { recipeId: 'steady', shots: shots([8, 8, 8, 8]) }
    ];
    expect(bestRecipe(recipes)?.recipeId).toBe('steady');
  });

  it('when every rated shot has the same score, more rated shots win', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'one', shots: shots([8], 20 * day) },
      { recipeId: 'two', shots: shots([8, 8]) }
    ];
    expect(bestRecipe(recipes)?.recipeId).toBe('two');
  });
});

describe('promisingRecipes', () => {
  it('a recipe with one or two rated shots above the best recipe’s average, best first', () => {
    const recipes: RecipeShots[] = [
      { recipeId: 'lucky', shots: shots([9], 20 * day) },
      { recipeId: 'two-nines', shots: shots([9, 9], 10 * day) },
      { recipeId: 'steady', shots: shots([8, 9, 8, 8, 9, 8, 8, 9, 8, 8, 9, 9]) },
      { recipeId: 'low', shots: shots([7]) },
      { recipeId: 'three', shots: shots([8, 8, 7]) },
      { recipeId: 'poor', shots: shots([4, 5]) }
    ];
    expect(promisingRecipes(recipes)).toEqual(['two-nines', 'lucky']);
  });

  it('never the best recipe itself, and none without a best recipe', () => {
    expect(promisingRecipes([{ recipeId: 'only', shots: shots([9]) }])).toEqual([]);
    expect(promisingRecipes([{ recipeId: 'a', shots: shots([null]) }])).toEqual([]);
  });
});

describe('recipeScore', () => {
  it('the average ± the spread of the recipe’s rated shots', () => {
    expect(recipeScore(shots([8, 9, 8, 9]))).toEqual({ average: '8.5', note: '± 0.6' });
    expect(recipeScore(shots([8, 8, null]))).toEqual({ average: '8.0', note: '± 0.0' });
  });

  it('with one rated shot, the score and "1 rated"', () => {
    expect(recipeScore(shots([9, null]))).toEqual({ average: '9', note: '1 rated' });
  });

  it('nothing without a rated shot', () => {
    expect(recipeScore(shots([null]))).toBeNull();
  });
});
