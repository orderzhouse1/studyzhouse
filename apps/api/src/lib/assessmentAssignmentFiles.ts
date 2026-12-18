import {
  describeAssessmentAssignmentPdf,
  type AssessmentAssignmentPdfMeta,
} from "./assessmentAssignmentPdfStorage.js";
import { prisma } from "./prisma.js";

export const MAX_ACTIVE_ASSIGNMENT_FILES = 20;
export const MAX_ASSIGNMENT_FILES_PER_UPLOAD = 10;

export type AssignmentFileSource = "stored" | "legacy";

export type AssignmentFileRow = {
  id: string;
  assessmentId: string;
  provider: string;
  key: string;
  url: string | null;
  originalFileName: string;
  mimeType: string;
  size: number;
  label: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
};

export type AssignmentFileAdminView = {
  id: string | null;
  source: AssignmentFileSource;
  originalFileName: string;
  label: string | null;
  mimeType: string;
  size: number | null;
  sortOrder: number;
  status: "available" | "missing";
  createdAt: string | null;
  canDelete: boolean;
  canRename: boolean;
};

export type AssignmentFileStudentView = {
  id: string | null;
  source: AssignmentFileSource;
  originalFileName: string;
  label: string | null;
  size: number | null;
};

export type LegacyAssignmentMeta = AssessmentAssignmentPdfMeta & {
  id: string;
  assignmentPdfSize?: number | null;
  assignmentPdfUploadedAt?: Date | null;
  assignmentPdfMimeType?: string | null;
};

export type AssignmentFileState = {
  active: AssignmentFileRow[];
  hasAnyRows: boolean;
};

function isMissingFileTable(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  if (e.code === "P2021" || e.code === "P2022") return true;
  return /AssessmentAssignmentFile/i.test(e.message ?? "");
}

export function assignmentFileRowToMeta(
  row: Pick<
    AssignmentFileRow,
    "provider" | "key" | "url" | "originalFileName" | "mimeType"
  >,
): AssessmentAssignmentPdfMeta {
  const provider = row.provider.trim().toLowerCase();
  const unresolved = provider === "unresolved";
  return {
    assignmentPdfPath: provider === "local" ? row.key : null,
    assignmentPdfOriginalName: row.originalFileName,
    assignmentPdfProvider: unresolved ? null : row.provider,
    assignmentPdfKey: unresolved ? null : row.key,
    assignmentPdfUrl: row.url,
    assignmentPdfMimeType: row.mimeType,
  };
}

export function assignmentFileStatus(
  row: Pick<
    AssignmentFileRow,
    "provider" | "key" | "url" | "originalFileName" | "mimeType"
  >,
): "available" | "missing" {
  return describeAssessmentAssignmentPdf(assignmentFileRowToMeta(row)) ===
    "available"
    ? "available"
    : "missing";
}

function sortRows(rows: AssignmentFileRow[]): AssignmentFileRow[] {
  return rows
    .slice()
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
}

/**
 * Active rows are the source of truth once any row exists.
 * Before that, a single virtual file is derived from the legacy columns.
 * Missing legacy objects stay missing; this never marks them available.
 */
export function adminAssignmentFileViews(
  assessment: LegacyAssignmentMeta,
  activeRows: AssignmentFileRow[],
  hasAnyRows: boolean,
): AssignmentFileAdminView[] {
  const active = sortRows(activeRows.filter((row) => row.isActive));
  if (active.length > 0) {
    return active.map((row) => ({
      id: row.id,
      source: "stored" as const,
      originalFileName: row.originalFileName,
      label: row.label,
      mimeType: row.mimeType,
      size: row.size,
      sortOrder: row.sortOrder,
      status: assignmentFileStatus(row),
      createdAt: row.createdAt.toISOString(),
      canDelete: true,
      canRename: true,
    }));
  }
  if (hasAnyRows) return [];

  const legacyStatus = describeAssessmentAssignmentPdf(assessment);
  if (legacyStatus === "none") return [];
  return [
    {
      id: null,
      source: "legacy",
      originalFileName: assessment.assignmentPdfOriginalName || "assignment.pdf",
      label: null,
      mimeType: assessment.assignmentPdfMimeType || "application/pdf",
      size: assessment.assignmentPdfSize ?? null,
      sortOrder: 0,
      status: legacyStatus === "available" ? "available" : "missing",
      createdAt: assessment.assignmentPdfUploadedAt?.toISOString() ?? null,
      canDelete: false,
      canRename: false,
    },
  ];
}

/** Students only receive files that can actually be downloaded. No provider URLs or keys. */
export function studentAssignmentFileViews(
  assessment: LegacyAssignmentMeta,
  activeRows: AssignmentFileRow[],
  hasAnyRows: boolean,
): AssignmentFileStudentView[] {
  return adminAssignmentFileViews(assessment, activeRows, hasAnyRows)
    .filter((file) => file.status === "available")
    .map((file) => ({
      id: file.id,
      source: file.source,
      originalFileName: file.originalFileName,
      label: file.label,
      size: file.size,
    }));
}

export function hasDownloadableAssignmentFiles(
  assessment: LegacyAssignmentMeta,
  activeRows: AssignmentFileRow[],
  hasAnyRows: boolean,
): boolean {
  return (
    studentAssignmentFileViews(assessment, activeRows, hasAnyRows).length > 0
  );
}

/** First downloadable file, or the legacy columns when no file rows exist yet. */
export function selectAssignmentDownloadMeta(
  assessment: LegacyAssignmentMeta,
  activeRows: AssignmentFileRow[],
  hasAnyRows: boolean,
): AssessmentAssignmentPdfMeta | null {
  const views = adminAssignmentFileViews(assessment, activeRows, hasAnyRows);
  const first = views.find((file) => file.status === "available");
  if (!first) return null;
  if (first.source === "legacy" || !first.id) return assessment;
  const row = activeRows.find((item) => item.id === first.id);
  return row ? assignmentFileRowToMeta(row) : null;
}

/** Metadata copy for the first file row. Does not change availability. */
export function legacyAssignmentFileCreateData(
  assessment: LegacyAssignmentMeta,
): Omit<AssignmentFileRow, "id" | "createdAt" | "isActive"> & {
  isActive: boolean;
} | null {
  if (describeAssessmentAssignmentPdf(assessment) === "none") return null;
  const providerRaw = assessment.assignmentPdfProvider?.trim();
  const pathOrKey = assessment.assignmentPdfKey || assessment.assignmentPdfPath;
  const provider =
    providerRaw || (assessment.assignmentPdfPath ? "local" : "unresolved");
  return {
    assessmentId: assessment.id,
    provider,
    key: pathOrKey || `unresolved/${assessment.id}`,
    url: assessment.assignmentPdfUrl ?? null,
    originalFileName: (
      assessment.assignmentPdfOriginalName || "assignment.pdf"
    ).slice(0, 255),
    mimeType: assessment.assignmentPdfMimeType || "application/pdf",
    size: assessment.assignmentPdfSize ?? 0,
    label: null,
    sortOrder: 0,
    isActive: true,
  };
}

const fileSelect = {
  id: true,
  assessmentId: true,
  provider: true,
  key: true,
  url: true,
  originalFileName: true,
  mimeType: true,
  size: true,
  label: true,
  sortOrder: true,
  isActive: true,
  createdAt: true,
} as const;

/**
 * Reads file rows. Returns an empty state when the table is not migrated yet
 * so legacy single-file behavior keeps working.
 */
export async function loadAssignmentFileState(
  assessmentId: string,
): Promise<AssignmentFileState> {
  const grouped = await loadAssignmentFileStates([assessmentId]);
  return (
    grouped.get(assessmentId) ?? {
      active: [],
      hasAnyRows: false,
    }
  );
}

export async function loadAssignmentFileStates(
  assessmentIds: string[],
): Promise<Map<string, AssignmentFileState>> {
  const map = new Map<string, AssignmentFileState>();
  for (const id of assessmentIds) {
    map.set(id, { active: [], hasAnyRows: false });
  }
  if (assessmentIds.length === 0) return map;

  const model = prisma.assessmentAssignmentFile;
  if (!model?.findMany) return map;

  try {
    const rows = (await model.findMany({
      where: { assessmentId: { in: assessmentIds } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: fileSelect,
    })) as AssignmentFileRow[];

    for (const row of rows) {
      const state = map.get(row.assessmentId) ?? {
        active: [],
        hasAnyRows: false,
      };
      state.hasAnyRows = true;
      if (row.isActive) state.active.push(row);
      map.set(row.assessmentId, state);
    }
    return map;
  } catch (err) {
    if (isMissingFileTable(err)) return map;
    throw err;
  }
}
