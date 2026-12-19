-- CreateTable
CREATE TABLE "KzJournalSearch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "results" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KzJournalSearch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KzJournalSearchUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "searchCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KzJournalSearchUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FavoriteKzJournal" (
    "userId" TEXT NOT NULL,
    "journalId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FavoriteKzJournal_pkey" PRIMARY KEY ("userId","journalId")
);

-- CreateIndex
CREATE INDEX "KzJournalSearch_userId_createdAt_idx" ON "KzJournalSearch"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KzJournalSearchUsage_userId_periodStart_key" ON "KzJournalSearchUsage"("userId", "periodStart");

-- AddForeignKey
ALTER TABLE "KzJournalSearch" ADD CONSTRAINT "KzJournalSearch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KzJournalSearchUsage" ADD CONSTRAINT "KzJournalSearchUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FavoriteKzJournal" ADD CONSTRAINT "FavoriteKzJournal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

