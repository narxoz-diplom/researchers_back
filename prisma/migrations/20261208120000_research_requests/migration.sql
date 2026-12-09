-- CreateEnum
CREATE TYPE "ResearchRequestStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'DONE', 'REJECTED');

-- CreateTable
CREATE TABLE "ResearchRequest" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "organization" TEXT,
    "problem" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "dataInfo" TEXT,
    "deadline" TEXT,
    "language" TEXT NOT NULL DEFAULT 'ru',
    "status" "ResearchRequestStatus" NOT NULL DEFAULT 'NEW',
    "adminNote" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResearchRequest_status_createdAt_idx" ON "ResearchRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ResearchRequest_userId_idx" ON "ResearchRequest"("userId");

-- AddForeignKey
ALTER TABLE "ResearchRequest" ADD CONSTRAINT "ResearchRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
