export interface LabColumn {
  name: string;
  label: string;
  type: 'numeric' | 'categorical' | 'text' | 'date';
  missing: number;
  unique: number;
  personal: 'email' | 'iin' | 'phone' | 'name' | null;
  grouping?: boolean;
  scale?: boolean;
  identifier?: boolean;
  min?: number;
  max?: number;
  mean?: number;
  sd?: number;
  outliers?: number;
  levels?: { value: string; label: string; count: number }[];
}

export interface TableProfile {
  kind: 'table';
  rows: number;
  duplicates: number;
  missingCells: number;
  columns: LabColumn[];
  preview: string[][];
}

export interface TextProfile {
  kind: 'text';
  characters: number;
  words: number;
  preview: string;
}

export type LabProfile = TableProfile | TextProfile;

export interface LabTable {
  title: string;
  columns: string[];
  rows: string[][];
  note: string;
}

export interface LabResult {
  title: string;
  method: { name: string; why: string };
  n: number | null;
  checks: { name: string; status: string; text: string }[];
  tables: LabTable[];
  charts: { title: string; png?: string; plotly?: string }[];
  summary: string[];
  recommendations: string[];
  code: { python: string; r: string; spss: string };
  output?: string;
  failed?: string;
}

/** What the assistant offers: a ready analysis or a piece of code. */
export interface LabOffer {
  kind: string;
  params: Record<string, unknown>;
  why: string;
}
