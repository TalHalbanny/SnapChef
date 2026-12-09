import { TABLES, getSupabase, isSupabaseConfigured } from "../supabase";
import { getLocalList, setLocalList } from "./localUserStore";
import type { RecipeOption } from "../types/recipe";

export const MAX_SAVED_RECIPES = 3;

export type SavedRecipeRow = {
  id: string;
  username: string;
  recipe_title: string;
  recipe_description: string;
  prep_time: string;
  servings: number;
  steps: string[];
  nutrition: RecipeOption["nutrition"];
  chosen_at: string;
};

function parseNutrition(value: unknown): RecipeOption["nutrition"] {
  const nutrition = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    calories: Number(nutrition.calories) || 0,
    protein: Number(nutrition.protein) || 0,
    carbs: Number(nutrition.carbs) || 0,
    fat: Number(nutrition.fat) || 0,
    fiber: Number(nutrition.fiber) || 0,
  };
}

function parseSteps(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((step): step is string => typeof step === "string");
  }
  return [];
}

function toIsoDate(value: unknown) {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : new Date().toISOString();
}

function mapRecipeRow(data: Record<string, unknown>, fallbackUsername: string): SavedRecipeRow {
  return {
    id: String(data.id ?? ""),
    username: String(data.username ?? fallbackUsername),
    recipe_title: String(data.recipe_title ?? ""),
    recipe_description: String(data.recipe_description ?? ""),
    prep_time: String(data.prep_time ?? ""),
    servings: Number(data.servings) || 1,
    steps: parseSteps(data.steps),
    nutrition: parseNutrition(data.nutrition),
    chosen_at: toIsoDate(data.chosen_at),
  };
}

export function isMissingSavedRecipesTableError(message: string) {
  return (
    message.includes(TABLES.savedRecipes) &&
    (message.includes("schema cache") ||
      message.includes("does not exist") ||
      message.includes("Could not find the table"))
  );
}

export function savedRecipeToOption(row: SavedRecipeRow): RecipeOption {
  return {
    id: String(row.id),
    title: row.recipe_title,
    description: row.recipe_description,
    prepTime: row.prep_time,
    servings: row.servings,
    steps: row.steps,
    nutrition: row.nutrition,
  };
}

function saveRecipeLocally(user: string, recipe: RecipeOption): SavedRecipeRow[] {
  const row: SavedRecipeRow = {
    id: String(Date.now()),
    username: user,
    recipe_title: recipe.title,
    recipe_description: recipe.description,
    prep_time: recipe.prepTime,
    servings: recipe.servings,
    steps: recipe.steps,
    nutrition: recipe.nutrition,
    chosen_at: new Date().toISOString(),
  };

  const next = [row, ...getLocalList<SavedRecipeRow>("recipes", user)].slice(0, MAX_SAVED_RECIPES);
  setLocalList("recipes", user, next);
  return next;
}

async function uploadRecipe(user: string, recipe: RecipeOption, chosenAt?: string) {
  const { error } = await getSupabase()
    .from(TABLES.savedRecipes)
    .insert({
      username: user,
      recipe_title: recipe.title,
      recipe_description: recipe.description,
      prep_time: recipe.prepTime,
      servings: recipe.servings,
      steps: recipe.steps,
      nutrition: recipe.nutrition,
      ...(chosenAt ? { chosen_at: chosenAt } : {}),
    });

  if (error) {
    throw new Error(error.message);
  }
}

async function fetchRemoteRecipes(user: string): Promise<SavedRecipeRow[]> {
  const { data, error } = await getSupabase()
    .from(TABLES.savedRecipes)
    .select("*")
    .eq("username", user)
    .order("chosen_at", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => mapRecipeRow(row, user));
}

async function trimRemoteRecipes(saved: SavedRecipeRow[]) {
  const extraIds = saved.slice(MAX_SAVED_RECIPES).map((row) => row.id);
  if (extraIds.length === 0) {
    return saved;
  }

  const { error } = await getSupabase().from(TABLES.savedRecipes).delete().in("id", extraIds);
  if (error) {
    throw new Error(error.message);
  }
  return saved.slice(0, MAX_SAVED_RECIPES);
}

async function syncLocalRecipesToSupabase(user: string, existing: SavedRecipeRow[]) {
  const local = getLocalList<SavedRecipeRow>("recipes", user);
  if (local.length === 0) {
    return trimRemoteRecipes(existing);
  }

  const remoteKeys = new Set(existing.map((row) => `${row.recipe_title}|${row.chosen_at}`));
  const missing = local.filter((row) => !remoteKeys.has(`${row.recipe_title}|${row.chosen_at}`));
  for (const row of missing) {
    await uploadRecipe(user, savedRecipeToOption(row), row.chosen_at);
  }

  const next = missing.length > 0 ? await fetchRemoteRecipes(user) : existing;
  return trimRemoteRecipes(next);
}

export async function fetchRecentSavedRecipes(username: string): Promise<SavedRecipeRow[]> {
  const user = username.trim();

  if (isSupabaseConfigured()) {
    try {
      const remote = await fetchRemoteRecipes(user);
      return await syncLocalRecipesToSupabase(user, remote);
    } catch (error) {
      console.error("Error loading recipes from Supabase:", error);
    }
  }

  return getLocalList<SavedRecipeRow>("recipes", user)
    .map((row) => ({ ...row, id: String(row.id) }))
    .slice(0, MAX_SAVED_RECIPES);
}

export async function saveChosenRecipe(username: string, recipe: RecipeOption): Promise<SavedRecipeRow[]> {
  const user = username.trim();
  if (!user) {
    throw new Error("Missing username");
  }

  if (isSupabaseConfigured()) {
    await uploadRecipe(user, recipe);
    return trimRemoteRecipes(await fetchRemoteRecipes(user));
  }

  return saveRecipeLocally(user, recipe);
}
