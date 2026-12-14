-- AlterTable
ALTER TABLE "food_items" ADD COLUMN     "micronutrients" JSONB;

-- AlterTable
ALTER TABLE "nutrition_logs" ADD COLUMN     "micronutrients_consumed" JSONB;

-- AlterTable
ALTER TABLE "user_settings" ADD COLUMN     "daily_water_target_ml" INTEGER;

-- CreateTable
CREATE TABLE "hydration_logs" (
    "id" TEXT NOT NULL,
    "client_side_id" TEXT,
    "user_id" TEXT NOT NULL,
    "amount_ml" INTEGER NOT NULL,
    "logged_at" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "client_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "hydration_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hydration_logs_user_id_logged_at_idx" ON "hydration_logs"("user_id", "logged_at");

-- CreateIndex
CREATE INDEX "hydration_logs_user_id_deleted_at_idx" ON "hydration_logs"("user_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "hydration_logs_user_id_client_side_id_key" ON "hydration_logs"("user_id", "client_side_id");

-- CreateIndex
CREATE INDEX "food_items_source_external_id_idx" ON "food_items"("source", "external_id");

-- AddForeignKey
ALTER TABLE "hydration_logs" ADD CONSTRAINT "hydration_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

