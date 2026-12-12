# leetify-service

Fetches CS2 match data from the [Leetify public API](https://api-public.cs-prod.leetify.com)
and caches it in Redis. Data Provided by Leetify.

- **Stateless:** no database. Redis is only a cache, and everything in it can be refetched.
- **Port:** `3002` by default (`PORT`).

## Run locally

```bash
docker compose -f local/docker-compose.yml up -d   # from the repo root (Redis, RabbitMQ)
cp apps/leetify-service/.env.example apps/leetify-service/.env
pnpm --filter leetify-service start:dev
curl localhost:3002/health
```

## Endpoints

| Method | Path      | Auth   | Description         |
|--------|-----------|--------|---------------------|
| GET    | `/health` | public | Liveness/readiness, plus Redis status. |

## Events (RabbitMQ, exchange `mappick.events`)

| Direction | Routing key        | Payload (`packages/contracts`) |
|-----------|--------------------|--------------------------------|
| consumes  | `import.requested` | `ImportRequestedEvent` `{ userId, steam64Id }` |
| publishes | `profile.imported` | `ProfileImportedEvent` `{ userId, steam64Id, winrate, totalMatches, ranks, skillRatings }` |
| publishes | `matches.imported` | `MatchesImportedEvent` `{ userId, steam64Id, matches }` |

Queue `leetify-service.import-requested` (durable, dead-letters to `mappick.dlx`).

| Case | Result |
|------|--------|
| Profile fetched | publish `profile.imported`, ack |
| Invalid message (bad Steam64 ID / no userId) | nack → dead-letter queue |
| Player not on Leetify (404) | ack, nothing published |
| Leetify unavailable after 3 tries | nack → dead-letter queue |

The Steam64 ID and Steam name are not forwarded: only user-service stores the Steam ID.

## Redis cache

Cache-aside in `LeetifyService`: read Redis → on a miss call Leetify → store with a TTL.
Leetify errors (404, unavailable) are never cached. If Redis is down, every request goes
straight to Leetify and `/health` reports `"redis": "down"` but still returns 200.

| Key                         | Default TTL | Env variable                |
|-----------------------------|-------------|-----------------------------|
| `leetify:profile:{steam64}` | 10 min      | `CACHE_TTL_PROFILE_SECONDS` |
| `leetify:matches:{steam64}` | 5 min       | `CACHE_TTL_MATCHES_SECONDS` |
| `leetify:match:{gameId}`    | 7 days      | `CACHE_TTL_MATCH_SECONDS`   |

## Tests

```bash
pnpm --filter leetify-service test       # unit
pnpm --filter leetify-service test:e2e   # e2e / failure tests
pnpm --filter leetify-service test:cov   # coverage
```
