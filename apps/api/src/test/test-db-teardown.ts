import { PrismaClient } from '@prisma/client';

export class TestDbTeardown {
  static async cleanDatabase(prisma: PrismaClient): Promise<void> {
    // Ordine di cancellazione che rispetta i vincoli di foreign key
    const tablenames = [
      'workout_log_sets',
      'workout_log_exercises',
      'workout_logs',
      'workout_day_exercises',
      'workout_days',
      'workout_plans',
      'exercises',
      'diet_day_items',
      'diet_days',
      'diet_plans',
      'nutrition_logs',
      'hydration_logs',
      'user_favorite_foods',
      'adaptive_tdee_check_ins',
      'recipe_ingredients',
      'recipes',
      'meal_slots',
      'food_items',
      'user_documents',
      'progress_media',
      'ai_insight_reports',
      'measurements',
      'muscle_volume_thresholds',
      'biometric_samples',
      'daily_biometrics',
      'wearable_connections',
      'personal_api_tokens',
      'user_settings',
      'users',
    ];

    try {
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tablenames.map((t) => `"${t}"`).join(', ')} CASCADE;`);
    } catch {
      // Fallback per ambienti senza supporto a truncate cascade
      await prisma.$transaction([
        prisma.workoutLogSet.deleteMany(),
        prisma.workoutLogExercise.deleteMany(),
        prisma.workoutLog.deleteMany(),
        prisma.workoutDayExercise.deleteMany(),
        prisma.workoutDay.deleteMany(),
        prisma.workoutPlan.deleteMany(),
        prisma.exercise.deleteMany(),
        prisma.dietDayItem.deleteMany(),
        prisma.dietDay.deleteMany(),
        prisma.dietPlan.deleteMany(),
        prisma.nutritionLog.deleteMany(),
        prisma.hydrationLog.deleteMany(),
        prisma.userFavoriteFood.deleteMany(),
        prisma.adaptiveTdeeCheckIn.deleteMany(),
        prisma.recipeIngredient.deleteMany(),
        prisma.recipe.deleteMany(),
        prisma.mealSlot.deleteMany(),
        prisma.foodItem.deleteMany(),
        prisma.userDocument.deleteMany(),
        prisma.progressMedia.deleteMany(),
        prisma.aiInsightReport.deleteMany(),
        prisma.measurement.deleteMany(),
        prisma.muscleVolumeThreshold.deleteMany(),
        prisma.biometricSample.deleteMany(),
        prisma.dailyBiometric.deleteMany(),
        prisma.wearableConnection.deleteMany(),
        prisma.personalApiToken.deleteMany(),
        prisma.userSettings.deleteMany(),
        prisma.user.deleteMany(),
      ]);
    }
  }
}
