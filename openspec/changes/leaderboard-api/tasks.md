## 1. Read model

- [ ] 1.1 Add the leaderboard repository (top and position queries); verify with an e2e test for ties and a player outside the top 100
- [ ] 1.2 Add the service with the cached top; verify with a unit test that a second call within the TTL does not query

## 2. HTTP

- [ ] 2.1 Add `GET /leaderboard` with header validation and response DTOs; verify 200, 400 and `player: null` in e2e tests
- [ ] 2.2 Add `configureApp` with Swagger, Helmet and the throttler; verify `/docs-json` lists the route and 429 above the limit
