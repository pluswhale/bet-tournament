import { parseTournamentConfig } from './tournament-config.js';

const valid = () => ({
  tournament: {
    id: 'winter-cup',
    startsAt: '2026-12-01T00:00:00Z',
    endsAt: '2027-01-01T00:00:00Z',
    finalizationGraceHours: 24,
  },
  rates: { USD: '1', EUR: '1.08', USDT: '1' },
});

describe('parseTournamentConfig', () => {
  it('parses rates as decimals and computes the acceptance deadline', () => {
    const config = parseTournamentConfig(valid());

    expect(config.ratesToUsd.get('EUR')?.toString()).toBe('1.08');
    expect(config.acceptEventsUntil.toISOString()).toBe(
      '2027-01-02T00:00:00.000Z',
    );
  });

  it.each([
    ['a negative rate', { EUR: '-1.08' }],
    ['a zero rate', { EUR: '0' }],
    ['a number instead of a string', { EUR: 1.08 }],
    ['a lowercase currency code', { eur: '1.08' }],
  ])('rejects %s', (_case, rates) => {
    const config = valid();
    expect(() =>
      parseTournamentConfig({
        ...config,
        rates: { ...config.rates, ...rates },
      }),
    ).toThrow(/Invalid tournament config/);
  });

  it('requires USD with a rate of 1', () => {
    const config = valid();
    expect(() =>
      parseTournamentConfig({ ...config, rates: { USD: '2' } }),
    ).toThrow(/rates.USD must be "1"/);
  });

  it('rejects a window that ends before it starts', () => {
    const config = valid();
    config.tournament.endsAt = config.tournament.startsAt;
    expect(() => parseTournamentConfig(config)).toThrow(
      /endsAt must be later than startsAt/,
    );
  });

  it('rejects dates without a time zone', () => {
    const config = valid();
    config.tournament.startsAt = '2026-12-01T00:00:00';
    expect(() => parseTournamentConfig(config)).toThrow(
      /Invalid tournament config/,
    );
  });
});
