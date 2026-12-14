export interface FoodSearchItem {
  id?: string;
  barcode?: string;
  name: string;
  brand?: string;
  source?: string;
  isUserEdited?: boolean;
  calories100g?: number;
  kcalPer100g?: number;
  protein100g?: number;
  proteinPer100g?: number;
  carbs100g?: number;
  carbsPer100g?: number;
  fat100g?: number;
  fatPer100g?: number;
  fiber100g?: number | null;
  fiberPer100g?: number | null;
}

export interface RecipeMacrosSnapshot {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number | null;
}

export interface RecipeItem {
  id: string;
  name: string;
  notes?: string | null;
  defaultServings: number;
  finishedWeightG?: number | null;
  ingredients?: Array<{ id?: string; foodItemId: string }>;
  ingredientsCount?: number;
  _count?: {
    ingredients: number;
  };
  perServing?: RecipeMacrosSnapshot;
  per100g?: RecipeMacrosSnapshot;
  calculation?: {
    perServing?: RecipeMacrosSnapshot;
    per100g?: RecipeMacrosSnapshot;
    ingredients?: Array<{ foodItemId: string }>;
  };
}
