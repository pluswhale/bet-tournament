export type InvalidEventReason =
  | 'malformed_json'
  | 'unknown_event_type'
  | 'invalid_payload'
  | 'unknown_currency'
  | 'settled_in_future'
  | 'tournament_closed'
  | 'conflicting_duplicate';

/** A message that no retry can fix: it goes to the dead-letter queue at once (D-15). */
export class InvalidEventError extends Error {
  constructor(
    readonly reason: InvalidEventReason,
    readonly details?: string,
  ) {
    super(details ? `${reason}: ${details}` : reason);
    this.name = 'InvalidEventError';
  }
}
