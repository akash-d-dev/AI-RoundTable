CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "base_context" TEXT NOT NULL DEFAULT '',
    "memory" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "discussions" ADD COLUMN "conversation_id" TEXT;
ALTER TABLE "discussions" ADD COLUMN "exchange_index" INTEGER;

CREATE INDEX "conversations_expires_at_idx" ON "conversations"("expires_at");
CREATE INDEX "discussions_conversation_exchange_idx" ON "discussions"("conversation_id", "exchange_index");

ALTER TABLE "discussions" ADD CONSTRAINT "discussions_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
