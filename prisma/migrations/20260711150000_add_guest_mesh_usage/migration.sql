CREATE TABLE "guest_mesh_usage" (
    "ip_hash" TEXT NOT NULL,
    "mesh_hits_used" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guest_mesh_usage_pkey" PRIMARY KEY ("ip_hash"),
    CONSTRAINT "guest_mesh_usage_nonnegative_check" CHECK ("mesh_hits_used" >= 0)
);

CREATE INDEX "conversations_user_updated_id_idx" ON "conversations"("user_id", "updated_at", "id");
