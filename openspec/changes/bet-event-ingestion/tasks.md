## 1. Scoring

- [ ] 1.1 Add zod schemas for `bet.settled` and `bet.rollback` with decimal parsing; verify with unit tests for valid and invalid payloads
- [ ] 1.2 Add `scoreSettlement` (rate, USD amount, floor, window, deadline, future check); verify with unit tests including precision and boundaries

## 2. Persistence

- [ ] 2.1 Add the repository with the settle and rollback transactions in raw SQL; verify with integration tests on Postgres (duplicate, conflict, rollback, tombstone, concurrency)

## 3. Consumer

- [ ] 3.1 Declare the topology and consume with manual ack and prefetch; verify a published event is processed in an integration test
- [ ] 3.2 Add dead-lettering for permanent errors and retry with backoff for temporary ones; verify malformed and invalid messages reach the DLQ with `x-error`
- [ ] 3.3 Drain in-flight messages on shutdown and honour `CONSUMER_ENABLED`; verify with a unit test of the drain logic
- [ ] 3.4 Record metrics for processed and failed events; verify counters change in an integration test
