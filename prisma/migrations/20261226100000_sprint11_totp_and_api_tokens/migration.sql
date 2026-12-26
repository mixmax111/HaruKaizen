-- AlterTable
ALTER TABLE "users" ADD COLUMN "totp_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "totp_enabled_at" TIMESTAMP(3),
ADD COLUMN "totp_recovery_codes_hash" JSONB,
ADD COLUMN "totp_secret_encrypted" TEXT;

-- CreateTable
CREATE TABLE "personal_api_tokens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "token_prefix" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY['mcp:read']::TEXT[],
    "last_used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "personal_api_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "personal_api_tokens_token_hash_key" ON "personal_api_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "personal_api_tokens_user_id_revoked_at_idx" ON "personal_api_tokens"("user_id", "revoked_at");

-- AddForeignKey
ALTER TABLE "personal_api_tokens" ADD CONSTRAINT "personal_api_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
