import { PrismaService } from '../../prisma/prisma.service';

/**
 * Co-authors edit a course like its owner; only handing the course to another
 * author stays admin-only.
 */
export async function isCoAuthor(
  prisma: PrismaService,
  courseId: string,
  userId: string,
): Promise<boolean> {
  const count = await prisma.courseCoAuthor.count({
    where: { courseId, userId },
  });
  return count > 0;
}
