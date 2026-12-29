# demo-parser-service

Turns an uploaded CS2 demo into numbers. It takes `demo.uploaded` from RabbitMQ, downloads the file
from object storage, parses it, and publishes `demo.parsed` (stats per player) or `demo.failed` (a
reason code). It has no database and no HTTP routes except `GET /health`.

## Flow

```
browser ──PUT──▶ object storage ◀──────────── download ───────────┐
   │                                                              │
   └─ complete ─▶ demo-service ── demo.uploaded ──▶ demo-parser-service
                     ▲  ▲                                 │
                     │  └── demo.processing / demo.failed ┤
                     └───────────── demo.parsed ──────────┴──▶ stats-service
```

One message, one demo at a time per pod (`prefetchCount: 1`). More throughput = more pods.

1. Check the event. The object key must be `<steam64Id>/<demoId>.dem`.
2. Publish `demo.processing`.
3. Stream the file to a new folder in `TMP_DIR`. No such file → done, publish nothing.
4. Zstandard file (recognised by its bytes, not its name) → unpack, at most `MAX_UNPACKED_BYTES`.
5. Check the header and that the file is complete.
6. Parse in a **child process** with an empty environment, killed after `PARSE_TIMEOUT_MS`. The parser
   is native code reading a file from a user: if it crashes or hangs, only the child is lost, and it
   never sees a password.
7. Check that the file still exists. If the player deleted their account meanwhile, publish nothing.
8. Publish the result and always delete the temporary files.

The same message twice is harmless: demo-service deletes the file after `demo.parsed`, so the second
time ends at step 3. If the file is still there, the same result is published again, and the
consumers skip it.

## Whose stats are published

All players who played at least one round (at most 10; with a substitute, the ones with the fewest
rounds are left out, never the uploader). Only numbers and Steam64 IDs, **never names**.

Most of them never agreed to anything, so they must not be stored. This service can't tell who is
registered: it has no database, and services don't call each other. **stats-service** knows, from
`player.linked` / `player.unlinked`. It keeps the uploader and the registered players and drops the
rest. Nothing here logs a Steam64 ID, a name, the object key or the parser's error text; only the
`demoId` and a reason code.

## `matchKey`

Identifies the match itself, so stats-service stores it once per player, whoever uploads it:

```
SHA-256( <map> | <sorted Steam64 IDs of everyone who played> | <winner of each round: T,CT,…> )
```

The server's recording and a player's own, or `.dem` and `.dem.zst`, give the same key. The server
name is left out, because a player's own recording may name it differently.

## Failures

| Situation | Result |
|---|---|
| Not a demo, damaged Zstandard data, unpacked size over the limit | `demo.failed` `INVALID_FILE` |
| File cut off, or no finished round | `demo.failed` `INCOMPLETE` |
| The uploader is not among the players | `demo.failed` `PLAYER_NOT_IN_DEMO` |
| The child process crashes or times out, or the parser throws | `demo.failed` `PARSER_ERROR` |
| Storage, RabbitMQ or the disk fails | Tried again after 15 s, 3 deliveries in total. Then the message is dead-lettered and demo-service's stuck timeout marks the demo FAILED |
| Invalid message | Dead-lettered at once |

The retries are counted by the quorum queue (`x-delivery-limit: 2` = 2 failed deliveries before the
last one). The message must be given back with `reject`, not `nack`: RabbitMQ 4.4 doesn't count a
`nack` with requeue, so it would come back forever (`src/parsing/retry-later.ts`).

## Stats

The definition of each stat is next to its field in `DemoPlayerStats` (`packages/contracts`); the
calculation is in `src/parsing/demo-stats.ts`.

- **CS2's own counters win** (kills, deaths, assists, headshots, damage, utility damage, enemies
  flashed, MVPs, 3K/4K/5K), read one second after the last round. They are calculated from the events
  only for a player who is not in the demo at that point.
- **Everything else is calculated:** rounds, sides, survival, opening duels, trades, KAST, flash
  assists and clutches.
- Rounds before the match starts (knife round, warmup) and rounds that were replayed don't count.
- When a player leaves, a bot takes their place, and dead teammates can control it. CS2 doesn't count
  what they do with it, so it is left out (`is_controlling_bot`).
- Kills and deaths up to 2.5 s after a round still count for that round, as on the scoreboard.

## Configuration

| Variable | Default | |
|---|---|---|
| `PORT` | 3000 | Health endpoint |
| `RABBITMQ_URL` | required | |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | required | Bucket: `cs2-demos` |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | required | Read access is enough |
| `PARSE_TIMEOUT_MS` | 120000 | |
| `MAX_UNPACKED_BYTES` | 1610612736 (1.5 GiB) | |
| `TMP_DIR` | `/tmp` | Needs room for the upload (500 MiB) plus `MAX_UNPACKED_BYTES` |

## Run it locally

```bash
docker compose -f local/docker-compose.yml up -d
cp apps/demo-parser-service/.env.example apps/demo-parser-service/.env
pnpm --filter "demo-parser-service..." build
pnpm --filter demo-parser-service start:dev
```

## Tests

```bash
pnpm --filter demo-parser-service test       # unit tests, no infrastructure needed
```

Never commit a demo file: it contains other players' names and Steam IDs.
