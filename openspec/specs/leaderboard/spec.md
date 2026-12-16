# leaderboard Specification

## Purpose
Defines the HTTP API that shows tournament standings: the top 100 players and
the position of the calling player.

## Requirements

### Requirement: Top 100
`GET /leaderboard` SHALL return the tournament id, the time the standings were read,
and up to 100 entries with `position`, `playerId` and `points`, ordered by points
descending, then by the time the player reached those points ascending, then by
`playerId` ascending. Players with 0 points SHALL NOT be listed.

#### Scenario: Ordering with a tie
- **WHEN** players A and B both have 50 points and A reached 50 points earlier
- **THEN** A has a smaller position than B

#### Scenario: More than 100 players
- **WHEN** 150 players have points
- **THEN** the response lists exactly 100 entries with positions 1 to 100

### Requirement: Caller position
When the request has a valid `X-Player-Id` header, the response SHALL include `player`
with that player's position, id and points. The position SHALL be 1 plus the number of
players ranked strictly above, using the same order as the top. When the player has no
points, `player` SHALL be `null`. Without the header, `player` SHALL be `null`.

#### Scenario: Player outside the top 100
- **WHEN** the caller is ranked 120th
- **THEN** `player.position` is 120 and the top still has 100 entries

#### Scenario: Unknown player
- **WHEN** `X-Player-Id` names a player without points
- **THEN** the response is 200 and `player` is `null`

### Requirement: Header validation
A present but invalid `X-Player-Id` (empty, longer than 64 characters, or with
characters other than letters, digits and `._:-`) SHALL be rejected with 400.

#### Scenario: Invalid header
- **WHEN** `X-Player-Id` is `bad id!`
- **THEN** the response is 400

### Requirement: Freshness
The top 100 MAY be served from a cache no older than `LEADERBOARD_CACHE_TTL_MS`.
The caller position SHALL be read from the database on every request.

#### Scenario: Cached top
- **WHEN** two requests arrive within the cache lifetime
- **THEN** the second one returns the same top without a new top query

### Requirement: Protection and documentation
The endpoint SHALL be rate limited per client and SHALL answer 429 above the limit.
Responses SHALL carry standard security headers. The API SHALL be described in OpenAPI at `/docs`.

#### Scenario: Rate limit
- **WHEN** a client exceeds `THROTTLE_LIMIT` requests within `THROTTLE_TTL_MS`
- **THEN** the next request is answered with 429
