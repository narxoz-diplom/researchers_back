-- Monthly AI article reviews per user (see ArticleReviewUsage in schema.prisma).
-- CreateTable
CREATE TABLE "ArticleReviewUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "tokenCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ArticleReviewUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArticleReviewUsage_userId_periodStart_key" ON "ArticleReviewUsage"("userId", "periodStart");

-- AddForeignKey
ALTER TABLE "ArticleReviewUsage" ADD CONSTRAINT "ArticleReviewUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
