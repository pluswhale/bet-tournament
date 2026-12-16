import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { InvalidEventError } from './invalid-event.error.js';

const MAX_AMOUNT = new Decimal('1e12');

const identifier = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._:-]+$/, 'only letters, digits and . _ : -');

// JSON numbers are accepted, but turned into exact decimals right away (D-04).
const amount = z
  .union([z.number(), z.string()])
  .transform((value) => String(value))
  .pipe(
    z
      .string()
      .regex(
        /^\d+(\.\d{1,8})?$/,
        'must be a non-negative decimal with at most 8 decimal places',
      ),
  )
  .transform((value) => new Decimal(value))
  .refine((value) => value.lte(MAX_AMOUNT), 'must not exceed 10^12');

const timestamp = z.iso
  .datetime({ offset: true, message: 'must be ISO 8601 with a time zone' })
  .transform((value) => new Date(value));

export const betSettledSchema = z.object({
  betId: identifier,
  playerId: identifier,
  currency: z.string().regex(/^[A-Z][A-Z0-9]{2,9}$/, 'must be a currency code'),
  stake: amount,
  winAmount: amount,
  settledAt: timestamp,
});

// The task gives no schema for rollbacks; only betId is required (D-12).
export const betRollbackSchema = z.object({
  betId: identifier,
  rolledBackAt: timestamp.optional(),
});

export type BetSettled = z.output<typeof betSettledSchema>;
export type BetRollback = z.output<typeof betRollbackSchema>;

function parse<T extends z.ZodType>(schema: T, payload: unknown): z.output<T> {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new InvalidEventError(
      'invalid_payload',
      result.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; '),
    );
  }
  return result.data;
}

export const parseBetSettled = (payload: unknown): BetSettled =>
  parse(betSettledSchema, payload);

export const parseBetRollback = (payload: unknown): BetRollback =>
  parse(betRollbackSchema, payload);
