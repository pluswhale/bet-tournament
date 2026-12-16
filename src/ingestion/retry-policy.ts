import { InvalidEventError } from '../scoring/invalid-event.error.js';

export const MAX_ATTEMPTS = 5;

/** 1, 2, 4, 8 seconds, capped at 16 (D-16). */
export const backoffMs = (attempt: number): number =>
  Math.min(1_000 * 2 ** (attempt - 1), 16_000);

export type FailureDecision =
  | { action: 'dead_letter'; reason: string }
  | { action: 'retry'; reason: 'transient'; delayMs: number };

export function decideOnFailure(
  error: unknown,
  attempt: number,
): FailureDecision {
  if (error instanceof InvalidEventError) {
    return { action: 'dead_letter', reason: error.reason };
  }
  if (attempt < MAX_ATTEMPTS) {
    return {
      action: 'retry',
      reason: 'transient',
      delayMs: backoffMs(attempt),
    };
  }
  return { action: 'dead_letter', reason: 'retries_exhausted' };
}
