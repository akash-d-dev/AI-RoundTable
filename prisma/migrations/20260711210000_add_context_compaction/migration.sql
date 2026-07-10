ALTER TABLE "conversations"
ADD COLUMN "compacted_through_exchange" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "context_tokens" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "compacted_at" TIMESTAMP(3),
ADD COLUMN "compaction_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "context_status" TEXT NOT NULL DEFAULT 'ready',
ADD COLUMN "context_warning" TEXT;
