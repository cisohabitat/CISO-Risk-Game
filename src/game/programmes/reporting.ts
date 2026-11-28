import type { ProgrammeRuntime } from '../types'

/** Completion is a recorded status, never the result of rounding progress. */
export function programmeDeliveryPercent(programme: Pick<ProgrammeRuntime, 'status' | 'progress'> & { descoped?: boolean }): number {
  // A programme finished by working round its last stage is not all of it:
  // the review called one "100% delivered" (ff524f9 playtest, CS-24).
  if (programme.status === 'complete') return programme.descoped ? 90 : 100
  return Math.min(99, Math.max(0, Math.round(programme.progress * 100)))
}
