import { InvalidEventError } from '../scoring/invalid-event.error.js';
import { backoffMs, decideOnFailure, MAX_ATTEMPTS } from './retry-policy.js';

describe('decideOnFailure', () => {
  it('dead-letters an invalid event at once, with its reason', () => {
    expect(
      decideOnFailure(new InvalidEventError('unknown_currency'), 1),
    ).toEqual({ action: 'dead_letter', reason: 'unknown_currency' });
  });

  it('retries a temporary error with exponential backoff', () => {
    expect(decideOnFailure(new Error('connection refused'), 1)).toEqual({
      action: 'retry',
      reason: 'transient',
      delayMs: 1_000,
    });
    expect(decideOnFailure(new Error('timeout'), 4)).toMatchObject({
      delayMs: 8_000,
    });
  });

  it('dead-letters after the last attempt', () => {
    expect(decideOnFailure(new Error('still down'), MAX_ATTEMPTS)).toEqual({
      action: 'dead_letter',
      reason: 'retries_exhausted',
    });
  });

  it('caps the backoff', () => {
    expect(backoffMs(10)).toBe(16_000);
  });
});
