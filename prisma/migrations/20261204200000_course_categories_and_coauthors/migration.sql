-- A course may belong to several landing sections and several authors.
-- "category" (single) becomes "categories" (array); co-authors live in CourseCoAuthor,
-- while authorId stays the owning author with edit rights.

-- AlterTable: category -> categories, keeping existing data
ALTER TABLE "Course" ADD COLUMN "categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "Course"
SET "categories" = ARRAY["category"]
WHERE "category" IS NOT NULL AND "category" <> '';

DROP INDEX IF EXISTS "Course_status_category_idx";

ALTER TABLE "Course" DROP COLUMN "category";

-- CreateIndex
CREATE INDEX "Course_status_idx" ON "Course"("status");

-- CreateTable
CREATE TABLE "CourseCoAuthor" (
    "courseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orderNumber" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseCoAuthor_pkey" PRIMARY KEY ("courseId","userId")
);

-- CreateIndex
CREATE INDEX "CourseCoAuthor_userId_idx" ON "CourseCoAuthor"("userId");

-- AddForeignKey
ALTER TABLE "CourseCoAuthor" ADD CONSTRAINT "CourseCoAuthor_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseCoAuthor" ADD CONSTRAINT "CourseCoAuthor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
