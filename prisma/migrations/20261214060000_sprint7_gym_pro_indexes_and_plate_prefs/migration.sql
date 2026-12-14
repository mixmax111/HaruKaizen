-- AlterTable
ALTER TABLE "user_settings" ADD COLUMN     "gym_plate_preferences" JSONB;

-- CreateIndex
CREATE INDEX "workout_log_exercises_exercise_id_workout_log_id_idx" ON "workout_log_exercises"("exercise_id", "workout_log_id");

-- CreateIndex
CREATE INDEX "workout_log_sets_workout_log_exercise_id_order_index_idx" ON "workout_log_sets"("workout_log_exercise_id", "order_index");

-- CreateIndex
CREATE INDEX "workout_logs_user_id_deleted_at_finished_at_date_idx" ON "workout_logs"("user_id", "deleted_at", "finished_at", "date");

