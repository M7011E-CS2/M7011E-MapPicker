# stats-service API

stats-service stores each player's Leetify profile and recent matches (received as RabbitMQ
events) and serves them per player. **Data Provided by Leetify.** It also stores matches parsed from
uploaded CS2 demos; those stats are computed by MapPick, not by Leetify.

The ingress strips the `/api/stats` prefix, so a public path like `/api/stats/players/{steam64Id}`
reaches the service as `/players/{steam64Id}`. The full OpenAPI spec is served at
`/api/stats/docs` (Swagger UI) and `/api/stats/docs-json`.

## Design decision: the player comes from the URL

- **user-service owns the link** between a Keycloak user and a Steam64 ID. stats-service never
  knows which user is asking; it only answers questions about a player, identified by Steam64 ID.
- **The frontend** gets the caller's Steam64 ID from user-service (`GET /api/users/me`) and calls
  stats-service with it.
- **Any logged-in user may read any player's stats.** This is intentional: Leetify data is
  effectively public, and the squad feature needs teammates' stats.
- **A JWT is still required** on every route except the public ones (global `JwtAuthGuard` from
  `packages/auth`). It is used only for authentication; stats-service reads nothing from the token.

## Endpoints

| Method | Public path | Auth | Responses |
|---|---|---|---|
| GET | `/api/stats/players/{steam64Id}` | JWT | 200 profile · 400 · 401 · 404 unknown player |
| GET | `/api/stats/players/{steam64Id}/history` | JWT | 200 list · 400 · 401 |
| GET | `/api/stats/players/{steam64Id}/maps` | JWT | 200 list · 400 · 401 |
| GET | `/api/stats/players/{steam64Id}/matches` | JWT | 200 list · 400 · 401 |
| GET | `/api/stats/players/{steam64Id}/demos` | JWT | 200 list · 400 · 401 |
| GET | `/api/stats/health` | public | 200 `{ "status": "ok", "database": "up" \| "down" }` |
| GET | `/api/stats/docs` | public | Swagger UI |
| GET | `/api/stats/docs-json` | public | OpenAPI spec (JSON) |

An **unknown player** gets 404 on the profile route, but 200 with an empty array on `history`,
`maps`, `matches` and `demos`.

### Parameters

| Name | In | Routes | Rules |
|---|---|---|---|
| `steam64Id` | path | all `/players` routes | Required. `^7656119\d{10}$` (17 digits). Otherwise 400. |
| `from` | query | `history` | Optional ISO 8601 date-time. Only snapshots at or after it. |
| `to` | query | `history` | Optional ISO 8601 date-time. Only snapshots at or before it. |
| `map` | query | `matches` | Optional, at most 32 characters, e.g. `de_inferno`. |
| `limit` | query | `matches` | Optional integer 1–200, default 50. |
| `offset` | query | `matches` | Optional integer 0–100000, default 0. Skips that many matches first, to page through older ones. |
| `limit` | query | `demos` | Optional integer 1–100, default 20. |

Unknown query parameters are rejected with 400 (`forbidNonWhitelisted`).

### Status codes

| Code | When |
|---|---|
| 200 | Success |
| 400 | Invalid `steam64Id`, invalid date, `limit` out of range, or an unknown query parameter |
| 401 | Missing, invalid or expired Keycloak token. Checked before 400. |
| 404 | `GET /players/{steam64Id}` only: nothing imported for this player |

## Responses

All values are Leetify's own unless marked "computed by MapPick" (everything on `demos` is). MapPick never recalculates or
alters Leetify's scores.

### `GET /players/{steam64Id}`: latest profile

```json
{
  "winrate": 0.4333,
  "totalMatches": 3662,
  "ranks": {
    "premier": 26235,
    "faceit": 10,
    "faceitElo": 3555,
    "leetify": 2.68,
    "wingman": 18,
    "renown": 12000,
    "competitive": [{ "mapName": "de_inferno", "rank": 17 }]
  },
  "skillRatings": {
    "aim": 92.1,
    "positioning": 61.4,
    "utility": 55.2,
    "clutch": 0.14,
    "opening": 0.03,
    "ctLeetify": 0.05,
    "tLeetify": 0.02
  },
  "updatedAt": "2026-12-08T12:00:00.000Z"
}
```

Ranks and skill ratings can be `null` when Leetify has no value.

### `GET /players/{steam64Id}/history`: profile over time

One entry per import, oldest first. Same fields as the profile, plus `takenAt`; no
`competitive` ranks and no `updatedAt`.

```json
[
  {
    "takenAt": "2026-12-08T11:00:00.000Z",
    "winrate": 0.4,
    "totalMatches": 3662,
    "ranks": { "premier": 26235, "faceit": null, "faceitElo": null, "leetify": 2.68, "wingman": 18, "renown": null },
    "skillRatings": { "aim": 92.1, "positioning": 61.4, "utility": 55.2, "clutch": 0.14, "opening": 0.03, "ctLeetify": 0.05, "tLeetify": 0.02 }
  }
]
```

### `GET /players/{steam64Id}/maps`: per-map totals

Most played map first.

```json
[
  {
    "mapName": "de_inferno",
    "matches": 3,
    "wins": 2,
    "losses": 1,
    "ties": 0,
    "winrate": 0.6667,
    "kills": 60,
    "deaths": 30,
    "headshotPercentage": 0.5,
    "averageDamagePerRound": 80,
    "rounds": 60,
    "averageLeetifyRating": 0.0712,
    "multi3k": 3,
    "multi4k": 0,
    "multi5k": 0,
    "lastPlayedAt": "2026-12-03T20:00:00.000Z"
  }
]
```

- `winrate`, `headshotPercentage` and `averageDamagePerRound` are computed by MapPick from raw counts.
- `rounds` is the number of rounds played on the map (`rounds_won + rounds_lost`, summed).
- `averageLeetifyRating` is **calculated by MapPick, not a score from Leetify**: the player's own
  match ratings on this map, weighted by rounds (`SUM(rating × rounds) / SUM(rounds)`), on
  Leetify's raw scale (e.g. `0.0342`). A match rating is already a per-round average, so a long
  match counts more than a short one. `null` if the matches have no rounds. It is never averaged
  across players, and no other Leetify score is averaged.
- `headshotPercentage` and `averageDamagePerRound` count only matches that have the detail data.
  They are `null` if none do.

### `GET /players/{steam64Id}/matches`: match list

Newest first, at most `limit` matches, optionally only on `map`. Matches with the same
`finishedAt` are ordered by `matchId`, so the order is the same on every request. To page
through all matches, ask for `offset=0`, then `offset=50`, `offset=100` … (with `limit=50`)
until a page comes back with fewer than `limit` matches.

```json
[
  {
    "matchId": "m2",
    "finishedAt": "2026-12-03T20:00:00.000Z",
    "mapName": "de_nuke",
    "dataSource": "matchmaking",
    "outcome": "loss",
    "roundsWon": 13,
    "roundsLost": 7,
    "kills": 20,
    "deaths": 10,
    "leetifyRating": 0.0712,
    "ctLeetifyRating": 0.081,
    "tLeetifyRating": 0.062,
    "assists": 5,
    "headshotKills": 10,
    "totalDamage": 1600,
    "damagePerRound": 80,
    "roundsSurvived": 8,
    "mvps": 3,
    "multi3k": 1,
    "multi4k": 0,
    "multi5k": 0
  }
]
```

The detail fields (from `assists` on, and the CT/T ratings) are `null` for matches imported before
they were stored.

### `GET /players/{steam64Id}/demos`: matches from uploaded demos

Newest first, at most `limit`. Computed by MapPick from the demo file; each stat is defined next to
its field in `DemoPlayerStats` (`packages/contracts`). `uploadedByPlayer` is `false` when the match
came from another player's upload.

```json
[
  {
    "demoId": "0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a",
    "uploadedByPlayer": true,
    "playedAt": "2026-12-20T19:30:00.000Z",
    "mapName": "de_nuke",
    "dataSource": "faceit",
    "outcome": "win",
    "roundsWon": 13,
    "roundsLost": 7,
    "kills": 24,
    "deaths": 15,
    "assists": 6,
    "headshotKills": 11,
    "totalDamage": 2010,
    "damagePerRound": 100.5,
    "roundsSurvived": 9,
    "mvps": 4,
    "multi3k": 2,
    "multi4k": 1,
    "multi5k": 0,
    "ctRoundsWon": 8,
    "ctRoundsLost": 4,
    "tRoundsWon": 5,
    "tRoundsLost": 3,
    "ctKills": 14,
    "tKills": 10,
    "openingKills": 4,
    "openingDeaths": 2,
    "tradeKills": 5,
    "kastRounds": 15,
    "utilityDamage": 142,
    "flashAssists": 2,
    "enemiesFlashed": 9,
    "clutchesWon": 1
  }
]
```

- **Not part of `maps`, `matches` or `map_winrate.updated`:** the same match may also be imported
  from Leetify and would count twice.
- **Whose stats are stored:** a demo holds 10 players. Only the uploader and players with a linked
  account (`registered_players`, kept up to date by `player.linked` / `player.unlinked`) are stored.
  The others are dropped on arrival and never logged. An uploader who has unlinked is dropped too.
- **Each match once per player:** `matchKey` identifies the match itself, so a second upload or
  another recording adds nothing.

## Events consumed (RabbitMQ)

stats-service has no write endpoints. Its data arrives through these events on the
`mappick.events` exchange (payload types in `packages/contracts`):

| Event | Effect |
|---|---|
| `profile.imported` | Adds a history snapshot; updates the latest profile and competitive ranks if the event is newer |
| `matches.imported` | Stores the matches; duplicates are skipped (idempotent). Then publishes `map_winrate.updated` |
| `demo.parsed` | Stores the demo match for the uploader and the registered players in it; the rest is dropped |
| `player.linked` | Remembers the player as registered, if the event is newer than the stored state |
| `player.unlinked` | Deletes everything stored for that Steam64 ID (GDPR) and remembers it as not registered |

Invalid messages are dead-lettered without retry.

## Events published (RabbitMQ)

| Event | When | Consumer |
|---|---|---|
| `map_winrate.updated` | After every successful `matches.imported` | recommendation-service |

`map_winrate.updated` (`MapWinrateUpdatedEvent` in `packages/contracts`) carries the player's **full current**
per-map totals, most played map first, not only what changed:

```json
{
  "eventId": "3f1c…",
  "occurredAt": "2026-12-14T12:00:00.000Z",
  "steam64Id": "76561198034202275",
  "maps": [
    { "mapName": "de_inferno", "matches": 2, "wins": 1, "losses": 1, "ties": 0 },
    { "mapName": "de_nuke", "matches": 1, "wins": 0, "losses": 0, "ties": 1 }
  ]
}
```

- **Consumers overwrite** what they hold for that `steam64Id`. A duplicate delivery is harmless;
  use `occurredAt` to skip an event older than the one already applied.
- **Published only after the matches are stored**, as a persistent message. If publishing fails,
  the incoming `matches.imported` goes to the dead-letter queue. Replaying it skips the stored
  matches and publishes again.
- **Deletion is not sent as `map_winrate.updated`.** Consumers that keep player data should listen to
  `player.unlinked` themselves.

## Known gap

AGENTS.md requires `GET /metrics` on every service. stats-service does not expose it yet.
