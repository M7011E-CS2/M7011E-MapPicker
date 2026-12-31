# recommendation-service

Ranks CS2 maps for a lobby of players and pushes live updates to the lobby over a
WebSocket. Data Provided by Leetify.

- **Stateless:** no database. Redis only (cache, everything in it can be rebuilt).
- **Port:** `3006` locally (`PORT` in `.env`; 3003 is stats-service).

> **Status:** player stats are received and stored (`player-stats/`). Ranking and lobbies
> are still empty modules; each module file lists what it will contain.

## Run locally

```bash
docker compose -f local/docker-compose.yml up -d   # from the repo root (Redis, RabbitMQ)
cp apps/recommendation-service/.env.example apps/recommendation-service/.env
pnpm --filter recommendation-service start:dev
curl localhost:3006/health
```

## Structure

```
src/
  main.ts                 bootstrap, reads PORT
  app.setup.ts            global ValidationPipe (shared with e2e tests)
  app.module.ts           wires the modules below
  redis/                  one shared Redis connection (REDIS_CLIENT)
  messaging/              RabbitMQ connection, exchange, dead-letter queue
  health/                 GET /health (public, Kubernetes probes), reports Redis state
  player-stats/           Redis copy of wins/losses per player and map (from stats events)
  ranking/                ranks maps for a set of players (pure logic, no I/O)
  lobby/                  lobbies + members: REST, and WebSocket for live rankings
test/
  app.e2e-spec.ts         e2e / failure tests
```

## Endpoints

| Method | Path      | Auth   | Description        |
|--------|-----------|--------|--------------------|
| GET    | `/health` | public | Liveness/readiness, plus Redis status (always 200) |

## Events (RabbitMQ, exchange `mappick.events`)

| Direction | Routing key            | Payload (`packages/contracts`) | Queue |
|-----------|------------------------|--------------------------------|-------|
| consumes  | `map_winrate.updated` | `MapWinrateUpdatedEvent` `{ steam64Id, maps }` | `recommendation-service.map-winrate-updated` |
| consumes  | `player.unlinked`     | `PlayerUnlinkedEvent` `{ steam64Id }` | `recommendation-service.player-unlinked` |

stats-service publishes `map_winrate.updated` after every `matches.imported`, with the player's
full per-map totals. Both queues are durable and dead-letter to `mappick.dlx`.

| Case | Result |
|------|--------|
| Newer or same snapshot (by `occurredAt`) | stored in Redis, ack |
| Older snapshot (out-of-order delivery) | skipped, ack |
| Invalid message | nack → dead-letter queue |
| Redis down | nack → dead-letter queue |
| `player.unlinked` | player's copy deleted (GDPR), ack |

## Redis

One hash per player, no TTL: `recommendation:player-stats:{steam64Id}` → `{ version, maps }`,
where `version` is the event's `occurredAt` in epoch ms.
A Lua script compares and writes in one atomic step, so an older snapshot never overwrites
a newer one, even with several pods. Read with `PlayerStatsStore.getMany(steam64Ids)`.

## Tests

```bash
pnpm --filter recommendation-service test       # unit
pnpm --filter recommendation-service test:e2e   # e2e / failure tests
pnpm --filter recommendation-service test:cov   # coverage
```
