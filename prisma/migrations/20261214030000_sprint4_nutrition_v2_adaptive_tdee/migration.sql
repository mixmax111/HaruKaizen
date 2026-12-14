-- AlterTable
ALTER TABLE "user_settings" ADD COLUMN     "target_mode_settings" JSONB;

-- CreateTable
CREATE TABLE "user_favorite_foods" (
    "id" TEXT NOT NULL,
    "client_side_id" TEXT,
    "user_id" TEXT NOT NULL,
    "food_item_id" TEXT NOT NULL,
    "default_quantity_g" DOUBLE PRECISION,
    "default_meal_type" TEXT,
    "pinned_order" INTEGER NOT NULL DEFAULT 0,
    "client_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "user_favorite_foods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adaptive_tdee_check_ins" (
    "id" TEXT NOT NULL,
    "client_side_id" TEXT,
    "user_id" TEXT NOT NULL,
    "window_start" DATE NOT NULL,
    "window_end" DATE NOT NULL,
    "weigh_in_count" INTEGER NOT NULL,
    "nutrition_day_count" INTEGER NOT NULL,
    "trend_weight_start_kg" DOUBLE PRECISION NOT NULL,
    "trend_weight_end_kg" DOUBLE PRECISION NOT NULL,
    "avg_daily_intake_kcal" DOUBLE PRECISION NOT NULL,
    "prior_tdee_kcal" INTEGER,
    "estimated_tdee_kcal" INTEGER NOT NULL,
    "confidence" TEXT NOT NULL DEFAULT 'LOW',
    "previous_target_kcal" INTEGER NOT NULL,
    "proposed_target_kcal" INTEGER NOT NULL,
    "proposed_protein_g" DOUBLE PRECISION NOT NULL,
    "proposed_carbs_g" DOUBLE PRECISION NOT NULL,
    "proposed_fat_g" DOUBLE PRECISION NOT NULL,
    "decision" TEXT NOT NULL DEFAULT 'PENDING',
    "rationale" TEXT NOT NULL,
    "responded_at" TIMESTAMP(3),
    "client_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "adaptive_tdee_check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_favorite_foods_user_id_deleted_at_idx" ON "user_favorite_foods"("user_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_favorite_foods_user_id_food_item_id_key" ON "user_favorite_foods"("user_id", "food_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_favorite_foods_user_id_client_side_id_key" ON "user_favorite_foods"("user_id", "client_side_id");

-- CreateIndex
CREATE INDEX "adaptive_tdee_check_ins_user_id_created_at_idx" ON "adaptive_tdee_check_ins"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "adaptive_tdee_check_ins_user_id_deleted_at_idx" ON "adaptive_tdee_check_ins"("user_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "adaptive_tdee_check_ins_user_id_client_side_id_key" ON "adaptive_tdee_check_ins"("user_id", "client_side_id");

-- AddForeignKey
ALTER TABLE "user_favorite_foods" ADD CONSTRAINT "user_favorite_foods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_favorite_foods" ADD CONSTRAINT "user_favorite_foods_food_item_id_fkey" FOREIGN KEY ("food_item_id") REFERENCES "food_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adaptive_tdee_check_ins" ADD CONSTRAINT "adaptive_tdee_check_ins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

