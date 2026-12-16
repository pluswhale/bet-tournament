# bet-event-consumption Specification

## Purpose
Defines how the service receives bet events from RabbitMQ and what happens to a
message on success, on a permanent error and on a temporary error, so that no
event is lost and no broken message blocks the queue.

## Requirements

### Requirement: Queue topology
The service SHALL declare a durable topic exchange `bets`, a durable quorum queue
`tournament.bet-events` bound to it with the routing keys `bet.settled` and
`bet.rollback`, and a durable quorum dead-letter queue `tournament.bet-events.dead`.
The event type SHALL be taken from the message `type` property, or from the routing key
when the property is absent.

#### Scenario: Event published to the exchange
- **WHEN** a producer publishes a `bet.settled` message to `bets` with routing key `bet.settled`
- **THEN** the service receives and processes it

### Requirement: Acknowledge after commit
A message SHALL be acknowledged only after the database transaction for it has committed.

#### Scenario: Crash before acknowledgement
- **WHEN** the process stops after the commit and before the acknowledgement
- **THEN** the message is delivered again and the second processing changes nothing

### Requirement: Permanent errors are dead-lettered at once
A message that is not valid JSON, has an unknown type, fails validation or conflicts with
stored data SHALL be moved to `tournament.bet-events.dead` without retries, with the
reason in the `x-error` header.

#### Scenario: Malformed message
- **WHEN** a message body is not valid JSON
- **THEN** it is in the dead-letter queue with an `x-error` header and the main queue is not blocked

### Requirement: Temporary errors are retried
A message that fails for a temporary reason (for example, the database is unavailable)
SHALL be retried up to 5 attempts with exponential backoff, counting attempts in the
`x-attempt` header, and then moved to the dead-letter queue. A message whose delivery
kills the consumer SHALL be dead-lettered by the broker after 5 deliveries.

#### Scenario: Database briefly unavailable
- **WHEN** the first attempt fails because the database is unreachable and the second succeeds
- **THEN** the event is processed once and acknowledged

### Requirement: Graceful stop of consumption
On shutdown the service SHALL stop receiving new messages and finish messages in flight
before it closes its connections.

#### Scenario: Shutdown during processing
- **WHEN** the service receives `SIGTERM` while handling a message
- **THEN** the message is either acknowledged after commit or delivered again later

### Requirement: Consumer can be disabled
When `CONSUMER_ENABLED` is false the service SHALL NOT consume messages.

#### Scenario: API-only instance
- **WHEN** the service starts with `CONSUMER_ENABLED=false`
- **THEN** it serves HTTP and does not register a consumer
