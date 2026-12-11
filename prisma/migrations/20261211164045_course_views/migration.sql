-- Course page opens for the admin dashboard (see CourseView in schema.prisma).
-- CreateTable
CREATE TABLE "CourseView" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "userId" TEXT,
    "viewerKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourseView_createdAt_idx" ON "CourseView"("createdAt");

-- CreateIndex
CREATE INDEX "CourseView_courseId_createdAt_idx" ON "CourseView"("courseId", "createdAt");

-- CreateIndex
CREATE INDEX "CourseView_viewerKey_courseId_createdAt_idx" ON "CourseView"("viewerKey", "courseId", "createdAt");

-- AddForeignKey
ALTER TABLE "CourseView" ADD CONSTRAINT "CourseView_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseView" ADD CONSTRAINT "CourseView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
