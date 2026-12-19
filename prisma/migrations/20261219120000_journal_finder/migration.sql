-- Scopus Journal Finder: searches, favourites, open journal cache and admin-loaded Scopus data.
-- CreateEnum
CREATE TYPE "JournalDataKind" AS ENUM ('SCOPUS', 'METRICS');

-- CreateEnum
CREATE TYPE "ScopusSourceStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'DISCONTINUED');

-- AlterTable
ALTER TABLE "PlatformAiSettings" ADD COLUMN     "openAlexEncryptedKey" TEXT,
ADD COLUMN     "openAlexKeyHint" TEXT;

-- CreateTable
CREATE TABLE "JournalSearchUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "searchCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JournalSearchUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalSearch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "results" JSONB NOT NULL,
    "advice" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalSearch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Journal" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Journal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FavoriteJournal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "journalId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FavoriteJournal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalDataImport" (
    "id" TEXT NOT NULL,
    "kind" "JournalDataKind" NOT NULL,
    "label" TEXT NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),

    CONSTRAINT "JournalDataImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScopusSource" (
    "id" SERIAL NOT NULL,
    "importId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "issn" TEXT,
    "eissn" TEXT,
    "status" "ScopusSourceStatus" NOT NULL,
    "coverage" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ScopusSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalMetric" (
    "id" SERIAL NOT NULL,
    "importId" TEXT NOT NULL,
    "issn" TEXT NOT NULL,
    "quartile" TEXT,
    "citeScore" DOUBLE PRECISION,
    "sjr" DOUBLE PRECISION,

    CONSTRAINT "JournalMetric_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JournalSearchUsage_userId_periodStart_key" ON "JournalSearchUsage"("userId", "periodStart");

-- CreateIndex
CREATE INDEX "JournalSearch_userId_createdAt_idx" ON "JournalSearch"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FavoriteJournal_userId_journalId_key" ON "FavoriteJournal"("userId", "journalId");

-- CreateIndex
CREATE INDEX "JournalDataImport_kind_isActive_idx" ON "JournalDataImport"("kind", "isActive");

-- CreateIndex
CREATE INDEX "ScopusSource_importId_issn_idx" ON "ScopusSource"("importId", "issn");

-- CreateIndex
CREATE INDEX "ScopusSource_importId_eissn_idx" ON "ScopusSource"("importId", "eissn");

-- CreateIndex
CREATE UNIQUE INDEX "ScopusSource_importId_sourceId_key" ON "ScopusSource"("importId", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalMetric_importId_issn_key" ON "JournalMetric"("importId", "issn");

-- AddForeignKey
ALTER TABLE "JournalSearchUsage" ADD CONSTRAINT "JournalSearchUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalSearch" ADD CONSTRAINT "JournalSearch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FavoriteJournal" ADD CONSTRAINT "FavoriteJournal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FavoriteJournal" ADD CONSTRAINT "FavoriteJournal_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "Journal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopusSource" ADD CONSTRAINT "ScopusSource_importId_fkey" FOREIGN KEY ("importId") REFERENCES "JournalDataImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalMetric" ADD CONSTRAINT "JournalMetric_importId_fkey" FOREIGN KEY ("importId") REFERENCES "JournalDataImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

