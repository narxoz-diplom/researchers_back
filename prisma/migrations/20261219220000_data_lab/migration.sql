-- CreateEnum
CREATE TYPE "LabStatus" AS ENUM ('RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "ProPaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- CreateTable
CREATE TABLE "LabProject" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "goal" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabProject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabFile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "suffix" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "isText" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "dataKey" TEXT NOT NULL,
    "profileKey" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabAnalysis" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fileId" TEXT,
    "fileName" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "params" JSONB NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "status" "LabStatus" NOT NULL DEFAULT 'RUNNING',
    "resultKey" TEXT,
    "error" TEXT,
    "interpretation" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "LabAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabMessage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromUser" BOOLEAN NOT NULL,
    "text" TEXT NOT NULL,
    "offers" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabUsage" (
    "userId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "aiCount" INTEGER NOT NULL DEFAULT 0,
    "runCount" INTEGER NOT NULL DEFAULT 0,
    "tokenCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LabUsage_pkey" PRIMARY KEY ("userId","day")
);

-- CreateTable
CREATE TABLE "LabDemoUse" (
    "userId" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabDemoUse_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "LabSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProPayment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "days" INTEGER NOT NULL,
    "status" "ProPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,

    CONSTRAINT "ProPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LabProject_userId_updatedAt_idx" ON "LabProject"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "LabFile_userId_idx" ON "LabFile"("userId");

-- CreateIndex
CREATE INDEX "LabFile_projectId_idx" ON "LabFile"("projectId");

-- CreateIndex
CREATE INDEX "LabFile_expiresAt_idx" ON "LabFile"("expiresAt");

-- CreateIndex
CREATE INDEX "LabAnalysis_userId_createdAt_idx" ON "LabAnalysis"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "LabAnalysis_projectId_createdAt_idx" ON "LabAnalysis"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "LabAnalysis_createdAt_idx" ON "LabAnalysis"("createdAt");

-- CreateIndex
CREATE INDEX "LabAnalysis_expiresAt_idx" ON "LabAnalysis"("expiresAt");

-- CreateIndex
CREATE INDEX "LabMessage_projectId_createdAt_idx" ON "LabMessage"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "LabUsage_day_idx" ON "LabUsage"("day");

-- CreateIndex
CREATE INDEX "ProPayment_userId_status_idx" ON "ProPayment"("userId", "status");

-- CreateIndex
CREATE INDEX "ProPayment_status_createdAt_idx" ON "ProPayment"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "LabProject" ADD CONSTRAINT "LabProject_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabFile" ADD CONSTRAINT "LabFile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabFile" ADD CONSTRAINT "LabFile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "LabProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabAnalysis" ADD CONSTRAINT "LabAnalysis_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabAnalysis" ADD CONSTRAINT "LabAnalysis_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "LabProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabAnalysis" ADD CONSTRAINT "LabAnalysis_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "LabFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabMessage" ADD CONSTRAINT "LabMessage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "LabProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabUsage" ADD CONSTRAINT "LabUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabDemoUse" ADD CONSTRAINT "LabDemoUse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProPayment" ADD CONSTRAINT "ProPayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProPayment" ADD CONSTRAINT "ProPayment_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

