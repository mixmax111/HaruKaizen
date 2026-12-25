-- AlterTable
ALTER TABLE "measurements" ADD COLUMN "external_id" TEXT,
ADD COLUMN "measured_at" TIMESTAMP(3),
ADD COLUMN "source" TEXT NOT NULL DEFAULT 'MANUAL',
ADD COLUMN "source_app" TEXT;

-- AlterTable
ALTER TABLE "user_settings" ADD COLUMN "apple_health_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "health_connect_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "sync_write_weight" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "sync_write_workouts" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "wearable_connections" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_token" TEXT NOT NULL,
    "encrypted_webhook_secret" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_webhook_at" TIMESTAMP(3),
    "last_import_at" TIMESTAMP(3),
    "secret_rotated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wearable_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_biometrics" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date_key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "steps" INTEGER,
    "sleep_minutes" INTEGER,
    "resting_heart_rate_bpm" INTEGER,
    "hrv_ms" DOUBLE PRECISION,
    "hrv_type" TEXT,
    "weight_kg" DOUBLE PRECISION,
    "active_calories_kcal" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "daily_biometrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "biometric_samples" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date_key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "source_app" TEXT,
    "steps" INTEGER,
    "sleep_minutes" INTEGER,
    "resting_heart_rate_bpm" INTEGER,
    "hrv_ms" DOUBLE PRECISION,
    "hrv_type" TEXT,
    "weight_kg" DOUBLE PRECISION,
    "active_calories_kcal" INTEGER,
    "recorded_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "biometric_samples_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "measurements_user_id_source_external_id_key" ON "measurements"("user_id", "source", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "wearable_connections_user_id_key" ON "wearable_connections"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "wearable_connections_user_token_key" ON "wearable_connections"("user_token");

-- CreateIndex
CREATE INDEX "daily_biometrics_user_id_date_key_deleted_at_idx" ON "daily_biometrics"("user_id", "date_key", "deleted_at");

-- CreateIndex
CREATE INDEX "daily_biometrics_user_id_updated_at_idx" ON "daily_biometrics"("user_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "daily_biometrics_user_id_date_key_source_key" ON "daily_biometrics"("user_id", "date_key", "source");

-- CreateIndex
CREATE INDEX "biometric_samples_user_id_date_key_deleted_at_idx" ON "biometric_samples"("user_id", "date_key", "deleted_at");

-- CreateIndex
CREATE INDEX "biometric_samples_user_id_updated_at_idx" ON "biometric_samples"("user_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "biometric_samples_user_id_source_external_id_key" ON "biometric_samples"("user_id", "source", "external_id");

-- AddForeignKey
ALTER TABLE "wearable_connections" ADD CONSTRAINT "wearable_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_biometrics" ADD CONSTRAINT "daily_biometrics_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_samples" ADD CONSTRAINT "biometric_samples_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
