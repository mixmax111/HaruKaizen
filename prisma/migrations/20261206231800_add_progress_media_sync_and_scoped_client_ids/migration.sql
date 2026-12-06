-- DropIndex
DROP INDEX IF EXISTS "measurements_client_side_id_key";

-- DropIndex
DROP INDEX IF EXISTS "user_documents_client_side_id_key";

-- DropIndex
DROP INDEX IF EXISTS "workout_logs_client_side_id_key";

-- AlterTable
ALTER TABLE "progress_media" ADD COLUMN     "category" TEXT,
ADD COLUMN     "client_side_id" TEXT;

-- AlterTable
ALTER TABLE "workout_plans" ADD COLUMN     "client_side_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "measurements_user_id_client_side_id_key" ON "measurements"("user_id", "client_side_id");

-- CreateIndex
CREATE UNIQUE INDEX "progress_media_user_id_client_side_id_key" ON "progress_media"("user_id", "client_side_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_documents_user_id_client_side_id_key" ON "user_documents"("user_id", "client_side_id");

-- CreateIndex
CREATE UNIQUE INDEX "workout_logs_user_id_client_side_id_key" ON "workout_logs"("user_id", "client_side_id");

-- CreateIndex
CREATE UNIQUE INDEX "workout_plans_user_id_client_side_id_key" ON "workout_plans"("user_id", "client_side_id");
