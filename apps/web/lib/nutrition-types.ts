import {
  CREA_CATALOG_ATTRIBUTION,
  HYDRATION_LIMITS,
  HYDRATION_QUICK_PRESETS_ML,
  type AdaptiveCheckInProposal,
  type AdaptiveCheckInStatus,
  type AdaptiveConfidence,
  type DailyHydrationSummary,
  type DailyMicronutrientItemSummary,
  type DailyMicronutrientSummary,
  type DayType,
  type DayTypeSource,
  type MicronutrientMap,
  type TargetModeSettings,
  type WeightTrendPoint,
  type WeightTrendResult,
} from '@harukaizen/shared';

export {
  CREA_CATALOG_ATTRIBUTION,
  HYDRATION_LIMITS,
  HYDRATION_QUICK_PRESETS_ML,
};

export type {
  AdaptiveCheckInProposal,
  AdaptiveCheckInStatus,
  AdaptiveConfidence,
  DailyHydrationSummary,
  DailyMicronutrientItemSummary,
  DailyMicronutrientSummary,
  DayType,
  DayTypeSource,
  MicronutrientMap,
  TargetModeSettings,
  WeightTrendPoint,
  WeightTrendResult,
};

export interface FoodSearchItem {
  id?: string;
  barcode?: string;
  name: string;
  brand?: string | null;
  source?: string;
  externalId?: string | null;
  isUserEdited?: boolean;
  basedOnId?: string | null;
  servingSizeG?: number | null;
  micronutrients?: MicronutrientMap | null;
  isFavorite?: boolean;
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

export interface FavoriteFoodEntry {
  id: string;
  foodItemId: string;
  defaultQuantityG?: number | null;
  defaultMealType?: string | null;
  pinnedOrder: number;
  foodItem: FoodSearchItem;
}

export interface RecentFoodEntry {
  entryType: 'FOOD_ITEM' | 'RECIPE' | 'QUICK_ADD' | string;
  foodItemId?: string | null;
  recipeId?: string | null;
  name: string;
  brand?: string | null;
  lastQuantityG: number;
  lastMealType?: string | null;
  lastCaloriesConsumed: number;
  lastProteinConsumed: number | null;
  lastCarbsConsumed: number | null;
  lastFatConsumed: number | null;
  logCount: number;
  lastLoggedAt: string;
  isFavorite: boolean;
  foodItem?: FoodSearchItem | null;
  recipe?: RecipeItem | null;
}

export interface AdaptiveCheckInHistoryEntry {
  id: string;
  windowStart: string;
  windowEnd: string;
  weighInCount: number;
  nutritionDayCount: number;
  trendWeightStartKg: number;
  trendWeightEndKg: number;
  avgDailyIntakeKcal: number;
  priorTdeeKcal: number | null;
  estimatedTdeeKcal: number;
  confidence: AdaptiveConfidence | string;
  previousTargetKcal: number;
  proposedTargetKcal: number;
  proposedProteinG: number;
  proposedCarbsG: number;
  proposedFatG: number;
  decision: 'PENDING' | 'ACCEPTED' | 'DISMISSED' | 'BLOCKED' | string;
  rationale: string;
  respondedAt?: string | null;
  createdAt: string;
}

export interface AdaptiveTdeeResponse {
  weightTrend: WeightTrendResult;
  proposal: AdaptiveCheckInProposal;
  activeAdaptiveTdeeKcal: number | null;
  targetModeSettings: TargetModeSettings;
  history: AdaptiveCheckInHistoryEntry[];
}

export interface AiMealEstimate {
  foodName: string;
  estimatedWeightG: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number | null;
  confidenceScore: number;
  estimatedByAi: boolean;
  notes?: string;
}

export interface NutritionLogFoodItem {
  id?: string;
  name?: string;
  brand?: string | null;
  isUserEdited?: boolean;
  basedOnId?: string | null;
}

export interface NutritionLogEntry {
  id: string;
  entryType?: string;
  foodItemId?: string | null;
  recipeId?: string | null;
  customFoodName?: string | null;
  recipeNameSnapshot?: string | null;
  quantityG: number;
  caloriesConsumed: number;
  proteinConsumed: number;
  carbsConsumed: number;
  fatConsumed: number;
  fiberConsumed?: number | null;
  recipe?: { name?: string } | null;
  foodItem?: NutritionLogFoodItem | null;
}

export interface MealSlotSummary {
  id: string;
  name: string;
  slotOrder: number;
  totals: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  };
  logs?: NutritionLogEntry[];
}

export interface NutritionSummaryTargets {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  targetMode: string;
  goalType: string;
  floorAdjustmentApplied?: boolean;
  advisoryWarnings?: string[];
  clinicalDisclaimer?: string;
  baselineCalories?: number;
  effectiveBaseTdee?: number | null;
  adaptiveTdeeActive?: boolean;
  dayType?: DayType;
  dayTypeSource?: DayTypeSource;
  isDayTypeModulated?: boolean;
  calorieDeltaKcal?: number;
  carbDeltaG?: number;
  baseTargetCalories?: number;
  dayTypeCalorieDeltaKcal?: number;
  dayTypeCarbDeltaG?: number;
  activeAdaptiveTdeeKcal?: number | null;
}

export interface HydrationLogEntry {
  id: string;
  amountMl: number;
  loggedAt: string;
  notes?: string | null;
  createdAt?: string;
}

export interface NutritionSummaryHydration extends DailyHydrationSummary {
  customTargetMl?: number | null;
  entries: HydrationLogEntry[];
}

export interface NutritionSummaryData {
  date?: string;
  consumed: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number;
    isFiberIncomplete: boolean;
    fiberDisplay: string;
    totalEntries: number;
  };
  burnedCalories: number;
  targets: NutritionSummaryTargets;
  balance: {
    effectiveTargetCalories: number;
    netEstimatedBalance?: number | null;
    estimatedNetBalance?: number | null;
    calorieBalanceMode: 'SIMPLE' | 'ACTIVE';
    isBalanceHidden?: boolean;
    isNetBalanceHidden?: boolean;
    hiddenReason?: string | null;
    recoveredBurnedCalories?: number;
    burnedCaloriesRecovered?: number;
  };
  fiberSummary?: {
    totalFiberG: number;
    isFiberIncomplete: boolean;
    displayValue: string;
    itemsWithFiberCount: number;
    totalItemsCount: number;
  };
  hydration?: NutritionSummaryHydration;
  micronutrients?: DailyMicronutrientSummary;
  mealSlots?: MealSlotSummary[];
  unassignedLogs?: NutritionLogEntry[];
}

