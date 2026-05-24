-- CreateTable
CREATE TABLE "RoleInvitation" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "token" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "note" TEXT,
    "status" "InviteStatus" NOT NULL DEFAULT 'PENDING',
    "respondedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "invitedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoleInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RoleInvitation_token_key" ON "RoleInvitation"("token");

-- CreateIndex
CREATE INDEX "RoleInvitation_email_idx" ON "RoleInvitation"("email");

-- CreateIndex
CREATE INDEX "RoleInvitation_invitedById_idx" ON "RoleInvitation"("invitedById");

-- CreateIndex
CREATE INDEX "RoleInvitation_status_idx" ON "RoleInvitation"("status");

-- AddForeignKey
ALTER TABLE "RoleInvitation"
ADD CONSTRAINT "RoleInvitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
