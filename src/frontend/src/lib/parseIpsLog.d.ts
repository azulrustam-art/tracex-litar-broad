export interface SubsystemKeywordDef {
  keyword: string;
  pattern: RegExp;
}

export interface PanicReport {
  format: 'ips-ndjson' | 'json' | 'json-fallback' | 'plain';
  header: Record<string, unknown> | null;
  bugType: string | number | null;
  timestamp: string | null;
  osVersion: string | null;
  product: string | null;
  boardModel: string | null;
  boardModels: string[];
  panicString: string;
  panicSummary: string;
  missingSensors: string[];
  keywords: string[];
  refDesMentions: string[];
  parseWarnings: string[];
}

export interface AnalyzedPanicReport extends PanicReport {
  fileName: string;
  fileSize: number;
  parsedAt: string;
}

export const SUBSYSTEM_KEYWORDS: SubsystemKeywordDef[];
export function extractBoardModels(text: string): string[];
export function extractRefDesMentions(text: string): string[];
export function extractSubsystemKeywords(text: string): string[];
export function parseIpsLog(rawText: string): PanicReport;
export function analyzePanicFile(
  fileOrInput: File | Blob | { name?: string; content: string } | string,
): Promise<AnalyzedPanicReport>;
