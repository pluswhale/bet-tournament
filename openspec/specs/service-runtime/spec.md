# service-runtime Specification

## Purpose
Defines how the service starts, reports its health and metrics, logs, and stops,
so that it can be run and operated safely in a container platform.

## Requirements

### Requirement: Configuration is validated at startup
The service SHALL validate environment variables and the tournament config file
when it starts, and SHALL exit with a non-zero code and a readable error if any
value is missing or invalid.

#### Scenario: Invalid currency rate
- **WHEN** the tournament config contains a rate that is not a positive decimal string
- **THEN** the service exits at startup and the error names the invalid field

#### Scenario: Tournament window is inverted
- **WHEN** `endsAt` is not later than `startsAt`
- **THEN** the service exits at startup

### Requirement: Liveness and readiness probes
The service SHALL expose `GET /health` that answers 200 while the process is running,
without touching dependencies, and `GET /ready` that answers 200 only when the
database and the message broker are reachable, and 503 otherwise.

#### Scenario: Broker is down
- **WHEN** RabbitMQ is unreachable
- **THEN** `GET /health` answers 200 and `GET /ready` answers 503

### Requirement: Prometheus metrics
The service SHALL expose `GET /metrics` in the Prometheus text format, including
default process metrics.

#### Scenario: Metrics are scraped
- **WHEN** a client requests `GET /metrics`
- **THEN** the response has content type `text/plain` and contains `process_cpu_user_seconds_total`

### Requirement: Structured logs
The service SHALL write logs as one JSON object per line to stdout.

#### Scenario: Startup log
- **WHEN** the service starts
- **THEN** every log line it writes is valid JSON

### Requirement: Graceful shutdown
On `SIGTERM` the service SHALL stop accepting new work, finish work in flight
within a grace period, close its connections, and exit with code 0.

#### Scenario: Shutdown signal
- **WHEN** the process receives `SIGTERM` while idle
- **THEN** it exits with code 0 within the grace period
