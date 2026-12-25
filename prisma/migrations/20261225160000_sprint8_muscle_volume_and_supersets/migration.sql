-- AlterTable
ALTER TABLE "exercises" ADD COLUMN     "is_unilateral" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "primary_muscle_group" TEXT,
ADD COLUMN     "secondary_muscle_groups" JSONB;

-- AlterTable
ALTER TABLE "workout_day_exercises" ADD COLUMN     "block_id" TEXT,
ADD COLUMN     "block_position" INTEGER,
ADD COLUMN     "block_type" TEXT NOT NULL DEFAULT 'STRAIGHT',
ADD COLUMN     "intra_block_rest_seconds" INTEGER,
ADD COLUMN     "round_rest_seconds" INTEGER;

-- AlterTable
ALTER TABLE "workout_log_exercises" ADD COLUMN     "block_id" TEXT,
ADD COLUMN     "block_position" INTEGER,
ADD COLUMN     "block_type" TEXT NOT NULL DEFAULT 'STRAIGHT',
ADD COLUMN     "intra_block_rest_seconds" INTEGER,
ADD COLUMN     "order_index" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "round_rest_seconds" INTEGER;

-- CreateTable
CREATE TABLE "muscle_volume_thresholds" (
    "id" TEXT NOT NULL,
    "client_side_id" TEXT,
    "user_id" TEXT NOT NULL,
    "mesocycle_key" TEXT NOT NULL DEFAULT '',
    "muscle_group" TEXT NOT NULL,
    "mev" DOUBLE PRECISION,
    "mav_min" DOUBLE PRECISION,
    "mav_max" DOUBLE PRECISION,
    "mrv" DOUBLE PRECISION,
    "client_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "muscle_volume_thresholds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "muscle_volume_thresholds_user_id_deleted_at_idx" ON "muscle_volume_thresholds"("user_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "muscle_volume_thresholds_user_id_mesocycle_key_muscle_group_key" ON "muscle_volume_thresholds"("user_id", "mesocycle_key", "muscle_group");

-- CreateIndex
CREATE UNIQUE INDEX "muscle_volume_thresholds_user_id_client_side_id_key" ON "muscle_volume_thresholds"("user_id", "client_side_id");

-- CreateIndex
CREATE INDEX "workout_day_exercises_workout_day_id_block_id_idx" ON "workout_day_exercises"("workout_day_id", "block_id");

-- CreateIndex
CREATE INDEX "workout_log_exercises_workout_log_id_order_index_idx" ON "workout_log_exercises"("workout_log_id", "order_index");

-- AddForeignKey
ALTER TABLE "muscle_volume_thresholds" ADD CONSTRAINT "muscle_volume_thresholds_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Idempotent Backfill: Anatomical muscle metadata for all 54 seeded resistance exercises
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-panca-piana-con-bilanciere' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-panca-inclinata-con-manubri' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-panca-declinata-con-bilanciere' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-spinte-con-manubri-su-piana' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-croci-ai-cavi-ad-altezza-spalle' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-croci-con-manubri-su-panca' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-dip-alle-parallele-chest-dip' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT","TRICEPS","CORE"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-piegamenti-sulle-braccia' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CHEST', "secondary_muscle_groups" = '["FRONT_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-chest-press-a-leva-verticale' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'UPPER_BACK', "secondary_muscle_groups" = '["HAMSTRINGS","GLUTES","LATS","CORE"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-stacco-da-terra-tradizionale' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'LATS', "secondary_muscle_groups" = '["UPPER_BACK","BICEPS","REAR_DELT"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-trazioni-alla-sbarra-pull-ups' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'LATS', "secondary_muscle_groups" = '["BICEPS","UPPER_BACK"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-trazioni-presa-supina-chin-ups' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'UPPER_BACK', "secondary_muscle_groups" = '["LATS","REAR_DELT","BICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-rematore-con-bilanciere-a-45' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'LATS', "secondary_muscle_groups" = '["UPPER_BACK","REAR_DELT","BICEPS"]'::jsonb, "is_unilateral" = true WHERE "id" = 'seed-rematore-con-manubrio-singolo' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'LATS', "secondary_muscle_groups" = '["UPPER_BACK","BICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-lat-machine-al-petto-presa-larga' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'UPPER_BACK', "secondary_muscle_groups" = '["LATS","REAR_DELT","BICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-pulley-basso-al-cavo' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'UPPER_BACK', "secondary_muscle_groups" = '["LATS","REAR_DELT","BICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-t-bar-row-con-supporto-petto' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'REAR_DELT', "secondary_muscle_groups" = '["UPPER_BACK"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-face-pull-con-corda-al-cavo' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'UPPER_BACK', "secondary_muscle_groups" = '["GLUTES","HAMSTRINGS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-estensioni-lombari-hyperextension' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'QUADS', "secondary_muscle_groups" = '["GLUTES","CORE"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-squat-posteriore-con-bilanciere' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'QUADS', "secondary_muscle_groups" = '["GLUTES","CORE","UPPER_BACK"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-front-squat-con-bilanciere' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'QUADS', "secondary_muscle_groups" = '["GLUTES"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-leg-press-a-45' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'QUADS', "secondary_muscle_groups" = '["GLUTES","HAMSTRINGS"]'::jsonb, "is_unilateral" = true WHERE "id" = 'seed-affondi-camminati-con-manubri' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'HAMSTRINGS', "secondary_muscle_groups" = '["GLUTES","UPPER_BACK"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-stacco-rumeno-con-bilanciere' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'QUADS', "secondary_muscle_groups" = '["GLUTES"]'::jsonb, "is_unilateral" = true WHERE "id" = 'seed-squat-bulgaro-con-manubri' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'GLUTES', "secondary_muscle_groups" = '["HAMSTRINGS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-hip-thrust-con-bilanciere' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'HAMSTRINGS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-leg-curl-sdraiato-femorali' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'QUADS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-leg-extension-quadricipiti' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CALVES', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-calf-raise-in-piedi-alla-macchina' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'QUADS', "secondary_muscle_groups" = '["GLUTES"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-hack-squat-machine' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'FRONT_DELT', "secondary_muscle_groups" = '["SIDE_DELT","TRICEPS","CORE"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-military-press-con-bilanciere' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'FRONT_DELT', "secondary_muscle_groups" = '["SIDE_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-lento-avanti-con-manubri-da-seduti' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'SIDE_DELT', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-alzate-laterali-con-manubri' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'SIDE_DELT', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = true WHERE "id" = 'seed-alzate-laterali-al-cavo-singolo' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'REAR_DELT', "secondary_muscle_groups" = '["UPPER_BACK"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-alzate-posteriori-a-90-deltoidi-post' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'SIDE_DELT', "secondary_muscle_groups" = '["UPPER_BACK","FRONT_DELT","BICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-tirate-al-mento-con-bilanciere' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'FRONT_DELT', "secondary_muscle_groups" = '["SIDE_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-arnold-press-con-manubri' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'FRONT_DELT', "secondary_muscle_groups" = '["SIDE_DELT","TRICEPS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-shoulder-press-isolatela-macchina' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'BICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-curl-con-bilanciere-sagomato-ez' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'BICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = true WHERE "id" = 'seed-curl-alternato-con-manubri-in-piedi' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'BICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-hammer-curl-con-manubri' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'BICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-curl-su-panca-scott' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'BICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-curl-ai-cavi-con-barra-dritta' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'TRICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-pushdown-tricipiti-con-corda-ai-cavi' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'TRICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-french-press-su-panca-con-bilanciere-ez' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'TRICEPS', "secondary_muscle_groups" = '["FRONT_DELT","CHEST"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-dip-tra-panche-per-tricipiti' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'TRICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-estensioni-tricipiti-con-manubrio-dietro-la-nuca' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'TRICEPS', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = true WHERE "id" = 'seed-kickback-per-tricipiti-al-cavo' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CORE', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-crunch-a-terra-a-gambe-flesse' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CORE', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-plank-isometrico-su-gomiti' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CORE', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-hanging-leg-raise-alla-sbarra' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CORE', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-russian-twist-a-corpo-libero' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CORE', "secondary_muscle_groups" = '["LATS"]'::jsonb, "is_unilateral" = false WHERE "id" = 'seed-ab-wheel-rollout-con-ruota' AND "primary_muscle_group" IS NULL;
UPDATE "exercises" SET "primary_muscle_group" = 'CORE', "secondary_muscle_groups" = '[]'::jsonb, "is_unilateral" = true WHERE "id" = 'seed-woodchopper-ai-cavi-diagonale' AND "primary_muscle_group" IS NULL;
