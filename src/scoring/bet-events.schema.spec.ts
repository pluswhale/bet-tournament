import { parseBetRollback, parseBetSettled } from './bet-events.schema.js';
import { InvalidEventError } from './invalid-event.error.js';

const settled = (overrides: Record<string, unknown> = {}) => ({
  betId: 'bet-1',
  playerId: 'player-1',
  currency: 'EUR',
  stake: 10,
  winAmount: '25.5',
  settledAt: '2026-12-10T12:00:00Z',
  ...overrides,
});

const reasonOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof InvalidEventError ? error.reason : 'other';
  }
  return 'none';
};

describe('parseBetSettled', () => {
  it('turns numbers and strings into exact decimals', () => {
    const event = parseBetSettled(settled({ stake: 0.1, winAmount: '0.2' }));

    expect(event.stake.plus(event.winAmount).toString()).toBe('0.3');
    expect(event.settledAt.toISOString()).toBe('2026-12-10T12:00:00.000Z');
  });

  it('ignores fields it does not know', () => {
    expect(() => parseBetSettled(settled({ gameId: 'slots-1' }))).not.toThrow();
  });

  it.each([
    ['a missing field', { playerId: undefined }],
    ['a negative amount', { winAmount: -1 }],
    ['more than 8 decimal places', { winAmount: '1.123456789' }],
    ['an amount above 10^12', { winAmount: '1000000000000.01' }],
    ['an exponent notation number', { winAmount: 1e-7 }],
    ['a lowercase currency', { currency: 'eur' }],
    ['a time without a time zone', { settledAt: '2026-12-10T12:00:00' }],
    ['an empty bet id', { betId: '' }],
    ['a bet id with spaces', { betId: 'bet 1' }],
  ])('rejects %s as invalid_payload', (_case, overrides) => {
    expect(reasonOf(() => parseBetSettled(settled(overrides)))).toBe(
      'invalid_payload',
    );
  });
});

describe('parseBetRollback', () => {
  it('needs only betId', () => {
    expect(parseBetRollback({ betId: 'bet-1' })).toEqual({ betId: 'bet-1' });
  });

  it('rejects a rollback without betId', () => {
    expect(reasonOf(() => parseBetRollback({}))).toBe('invalid_payload');
  });
});
