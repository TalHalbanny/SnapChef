import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const TABLES = {
  users: "users",
  savedRecipes: "saved_recipes",
  ingredientUsage: "ingredient_usage",
} as const;

let client: SupabaseClient | null = null;

function readSupabaseConfig() {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    return null;
  }

  return { url, anonKey };
}

export function isSupabaseConfigured() {
  return Boolean(readSupabaseConfig());
}

export function getSupabase(): SupabaseClient {
  const config = readSupabaseConfig();
  if (!config) {
    throw new Error("Missing Supabase configuration");
  }

  if (!client) {
    client = createClient(config.url, config.anonKey);
  }

  return client;
}
