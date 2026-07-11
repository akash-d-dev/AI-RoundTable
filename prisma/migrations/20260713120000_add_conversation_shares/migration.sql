CREATE TABLE "conversation_shares" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "token_digest" TEXT NOT NULL,
    "token_ciphertext" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "conversation_shares_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "conversation_shares_conversation_id_key" ON "conversation_shares"("conversation_id");
CREATE UNIQUE INDEX "conversation_shares_token_digest_key" ON "conversation_shares"("token_digest");
CREATE INDEX "conversation_shares_revoked_at_idx" ON "conversation_shares"("revoked_at");

ALTER TABLE "conversation_shares"
ADD CONSTRAINT "conversation_shares_conversation_id_fkey"
FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
