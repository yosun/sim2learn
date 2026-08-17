import type { IntelligenceStageTrace } from '../src/core/ai/intelligenceSchemas.ts';

export type ServerIntelligenceDiagnostic = Readonly<{
  traceId?: string;
  trace: IntelligenceStageTrace;
}>;

const MAX_DIAGNOSTICS = 1_000;
const diagnostics: ServerIntelligenceDiagnostic[] = [];

export function recordServerIntelligenceDiagnostic(record: ServerIntelligenceDiagnostic): void {
  diagnostics.push(structuredClone(record));
  if (diagnostics.length > MAX_DIAGNOSTICS) diagnostics.shift();
}

export function readServerIntelligenceDiagnostics(traceId?: string): ServerIntelligenceDiagnostic[] {
  const records = traceId
    ? diagnostics.filter(record => record.traceId === traceId)
    : diagnostics;
  return structuredClone(records);
}

export function clearServerIntelligenceDiagnostics(): void {
  diagnostics.length = 0;
}
