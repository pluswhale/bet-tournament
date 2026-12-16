import { parseTournamentConfig } from '../config/tournament-config.js';
import { parseBetSettled } from './bet-events.schema.js';
import { InvalidEventError } from './invalid-event.error.js';
import { scoreSettlement } from './scoring.js';

const config = parseTournamentConfig({
  tournament: {
    id: 'cup',
    startsAt: '2026-12-01T00:00:00Z',
    endsAt: '2027-01-01T00:00:00Z',
    finalizationGraceHours: 24,
  },
  rates: { USD: '1', EUR: '1.08', PLN: '0.25' },
});

const now = new Date('2026-12-15T00:00:00Z');

const event = (overrides: Record<string, unknown> = {}) =>
  parseBetSettled({
    betId: 'bet-1',
    playerId: 'player-1',
    currency: 'USD',
    stake: '5',
    winAmount: '10',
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

describe('scoreSettlement', () => {
  it('converts to USD, keeps the rate and floors the points', () => {
    const result = scoreSettlement(
      event({ currency: 'EUR', winAmount: '10' }),
      config,
      now,
    );

    expect(result.rateToUsd.toString()).toBe('1.08');
    expect(result.winUsd.toString()).toBe('10.8');
    expect(result.points).toBe(10n);
    expect(result.excludedReason).toBeNull();
  });

  it('drops fractional dollars per bet', () => {
    expect(
      scoreSettlement(event({ winAmount: '0.99' }), config, now).points,
    ).toBe(0n);
    expect(
      scoreSettlement(event({ winAmount: '7.99' }), config, now).points,
    ).toBe(7n);
  });

  it('is exact where binary floats are not', () => {
    // In JS, 100 * 0.29 === 28.999999999999996, so Math.floor would give 28.
    const withRate = parseTournamentConfig({
      tournament: {
        id: 'cup',
        startsAt: '2026-12-01T00:00:00Z',
        endsAt: '2027-01-01T00:00:00Z',
        finalizationGraceHours: 24,
      },
      rates: { USD: '1', XYZ: '0.29' },
    });
    const result = scoreSettlement(
      event({ currency: 'XYZ', winAmount: 100 }),
      withRate,
      now,
    );
    expect(result.winUsd.toString()).toBe('29');
    expect(result.points).toBe(29n);
  });

  it('gives 0 points to a losing bet', () => {
    expect(scoreSettlement(event({ winAmount: 0 }), config, now).points).toBe(
      0n,
    );
  });

  it.each([
    ['before the start', '2026-11-30T23:59:59.999Z'],
    ['exactly at the end', '2027-01-01T00:00:00Z'],
  ])('excludes a bet settled %s', (_case, settledAt) => {
    const result = scoreSettlement(
      event({ settledAt }),
      config,
      new Date('2027-01-01T01:00:00Z'),
    );
    expect(result.points).toBe(0n);
    expect(result.excludedReason).toBe('outside_window');
  });

  it('counts a bet settled exactly at the start', () => {
    const result = scoreSettlement(
      event({ settledAt: '2026-12-01T00:00:00Z' }),
      config,
      now,
    );
    expect(result.points).toBe(10n);
  });

  it('accepts a late event within the grace period', () => {
    const result = scoreSettlement(
      event({ settledAt: '2026-12-31T23:00:00Z' }),
      config,
      new Date('2027-01-01T23:00:00Z'),
    );
    expect(result.points).toBe(10n);
  });

  it('rejects events after the grace period', () => {
    expect(
      reasonOf(() =>
        scoreSettlement(event(), config, new Date('2027-01-02T00:00:00Z')),
      ),
    ).toBe('tournament_closed');
  });

  it('rejects an unknown currency', () => {
    expect(
      reasonOf(() => scoreSettlement(event({ currency: 'JPY' }), config, now)),
    ).toBe('unknown_currency');
  });

  it('rejects a bet settled more than 5 minutes in the future', () => {
    expect(
      reasonOf(() =>
        scoreSettlement(
          event({ settledAt: '2026-12-15T00:05:01Z' }),
          config,
          now,
        ),
      ),
    ).toBe('settled_in_future');
    expect(
      reasonOf(() =>
        scoreSettlement(
          event({ settledAt: '2026-12-15T00:04:59Z' }),
          config,
          now,
        ),
      ),
    ).toBe('none');
  });
});
