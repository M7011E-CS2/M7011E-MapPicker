# recommendation-service

Ranks CS2 maps for a lobby of players and pushes live updates to the lobby over a
WebSocket. Data Provided by Leetify.

- **Stateless:** no database. Redis only (cache, everything in it can be rebuilt).
- **Port:** `3003` by default (`PORT`).

> **Status: skeleton.** Only `GET /health` works. The feature modules are empty;
> each module file lists what it will contain.

## Run locally

```bash
cp apps/recommendation-service/.env.example apps/recommendation-service/.env
pnpm --filter recommendation-service start:dev
curl localhost:3003/health
```

## Structure

```
src/
  main.ts                 bootstrap, reads PORT
  app.setup.ts            global ValidationPipe (shared with e2e tests)
  app.module.ts           wires the modules below
  health/                 GET /health (public, Kubernetes probes)
  player-stats/           Redis copy of wins/losses per player and map (from stats events)
  ranking/                ranks maps for a set of players (pure logic, no I/O)
  lobby/                  lobbies + members: REST, and WebSocket for live rankings
test/
  app.e2e-spec.ts         e2e / failure tests
```

## Endpoints

| Method | Path      | Auth   | Description        |
|--------|-----------|--------|--------------------|
| GET    | `/health` | public | Liveness/readiness |

## Tests

```bash
pnpm --filter recommendation-service test       # unit
pnpm --filter recommendation-service test:e2e   # e2e / failure tests
pnpm --filter recommendation-service test:cov   # coverage
```
