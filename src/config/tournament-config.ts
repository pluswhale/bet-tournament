import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Decimal } from 'decimal.js';
import { z } from 'zod';

const positiveDecimalString = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'must be a decimal string, e.g. "1.08"')
  .refine((value) => new Decimal(value).gt(0), 'must be greater than 0');

export const tournamentFileSchema = z
  .object({
    tournament: z.object({
      id: z
        .string()
        .min(1)
        .max(64)
        .regex(/^[A-Za-z0-9._:-]+$/),
      startsAt: z.iso.datetime({ offset: true }),
      endsAt: z.iso.datetime({ offset: true }),
      finalizationGraceHours: z
        .number()
        .int()
        .min(0)
        .max(24 * 30),
    }),
    rates: z
      .record(z.string().regex(/^[A-Z][A-Z0-9]{2,9}$/), positiveDecimalString)
      .refine((rates) => rates.USD === '1', 'rates.USD must be "1"'),
  })
  .refine(
    ({ tournament }) =>
      Date.parse(tournament.endsAt) > Date.parse(tournament.startsAt),
    { message: 'endsAt must be later than startsAt', path: ['tournament'] },
  );

export interface TournamentConfig {
  id: string;
  startsAt: Date;
  endsAt: Date;
  acceptEventsUntil: Date;
  ratesToUsd: ReadonlyMap<string, Decimal>;
}

export const TOURNAMENT_CONFIG = Symbol('TOURNAMENT_CONFIG');

export function parseTournamentConfig(raw: unknown): TournamentConfig {
  const parsed = tournamentFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Invalid tournament config:\n${z.prettifyError(parsed.error)}`,
    );
  }
  const { tournament, rates } = parsed.data;
  const endsAt = new Date(tournament.endsAt);
  return {
    id: tournament.id,
    startsAt: new Date(tournament.startsAt),
    endsAt,
    acceptEventsUntil: new Date(
      endsAt.getTime() + tournament.finalizationGraceHours * 3_600_000,
    ),
    ratesToUsd: new Map(
      Object.entries(rates).map(([code, rate]) => [code, new Decimal(rate)]),
    ),
  };
}

export function loadTournamentConfig(path: string): TournamentConfig {
  const file = readFileSync(resolve(path), 'utf8');
  return parseTournamentConfig(JSON.parse(file));
}
