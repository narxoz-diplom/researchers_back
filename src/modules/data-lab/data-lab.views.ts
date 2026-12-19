import type {
  LabAnalysis,
  LabFile,
  LabMessage,
  LabProject,
} from '@prisma/client';
import type { AnalysisKind } from './data-lab.constants';
import type { LabOffer } from './data-lab.types';

/** What the owner sees; names in the storage never leave the server. */
export function toProjectView(row: LabProject) {
  return {
    id: row.id,
    topic: row.topic,
    goal: row.goal,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toFileView(row: LabFile) {
  return {
    id: row.id,
    name: row.name,
    size: row.size,
    isText: row.isText,
    isDemo: row.isDemo,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

export function toAnalysisView(row: LabAnalysis) {
  return {
    id: row.id,
    projectId: row.projectId,
    fileId: row.fileId,
    fileName: row.fileName,
    kind: row.kind as AnalysisKind,
    title: row.title,
    status: row.status,
    error: row.error,
    isDemo: row.isDemo,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

export function toMessageView(row: LabMessage) {
  return {
    id: row.id,
    fromUser: row.fromUser,
    text: row.text,
    offers: (row.offers ?? []) as unknown as LabOffer[],
    createdAt: row.createdAt.toISOString(),
  };
}
