# CLAUDE.md

@AGENTS.md

AGENTS.md (imported above) holds the rules and the **target** architecture.
This file describes what **actually exists** and what is not obvious from the code.
README.md is the command cheat sheet.

## What exists today

| Path | State |
|---|---|
| `apps/user-service` | Most complete service: users CRUD, TypeORM migration, RabbitMQ. Template for new services |
| `apps/stats-service` | Scaffold: one placeholder entity. Waiting for the Leetify data format |
| `apps/frontend` | One dashboard page that lists users from user-service |
| `packages/contracts` | Exchange/queue names, event names and event types |
| `packages/auth`, `packages/tsconfig` | Empty: only a `package.json` |
| `local/` | Postgres 17 and RabbitMQ 4 only; no Redis or Keycloak yet |

Not created yet: the other services listed in AGENTS.md, `docs/`, `load-tests/`.
Deployment files (Helm charts, values, Argo CD) are in a separate repo,
`M7011E-CS2/M7011E-GitOps`. README sections that refer to `deploy/` in this repo,
or to `deploy: image tag` commits on this repo's `main`, are outdated.

## Commands: differences from AGENTS.md

- Nest services have no `dev` script. Use `pnpm --filter <service> start:dev`.
  Only the frontend and `contracts` have `dev`.
- **Build `contracts` first.** Services import its compiled `dist/`, so after a fresh
  clone or a change to its source, run `pnpm --filter contracts build`
  (or `pnpm --filter "<service>..." build`).
- Run one test: `pnpm --filter user-service exec vitest run src/health/health.controller.spec.ts`
  (or add `-t "<test name>"`).
- Root `pnpm test` always fails: `packages/auth` and `packages/tsconfig` have placeholder
  test scripts that `exit 1`. Test per package instead.
- Lint is oxlint (type-aware) in Nest services and ESLint in the frontend.
  `contracts` has no lint or test script; the frontend has no test script.
- Node 24 is the target (Docker image).

## Local setup

1. `docker compose -f local/docker-compose.yml up -d`
2. `cp apps/<service>/.env.example apps/<service>/.env`
3. `pnpm --filter contracts build`, then `pnpm --filter <service> start:dev`

- Ports: user-service 3000, stats-service 3001, Postgres 5432, RabbitMQ 5672
  (dashboard 15672).
- Each service's database and login come from one SQL file in `local/postgres-init/`.
  Postgres runs these **only on an empty volume**. After adding one, either create the
  database by hand or reset with `docker compose -f local/docker-compose.yml down -v`
  (this deletes all local data, including RabbitMQ's).
- `user-service` needs `DATABASE_URL` (startup fails without it); `MessagingModule`
  needs `RABBITMQ_URL`.

## How the pieces fit

**HTTP:** browser → `/api/users/*` → ingress (Vite proxy in dev) **strips the prefix** →
user-service. Controllers therefore mount at the root (`@Controller()`): `/api/users/<id>`
arrives as `GET /<id>`. A new service called from the frontend needs its own entry in
`apps/frontend/vite.config.ts`.

Because of the root-level `GET /:id`, `HealthController` is registered in `AppModule`
itself: root module routes are registered before imported modules' routes.
Keep fixed paths such as `/health` and `/metrics` there.

**Database:** TypeORM with `synchronize: false`; migrations run on startup. There is no
file globbing: list every entity **and** migration explicitly in the service's
`app.module.ts`.

**Messaging:** `@golevelup/nestjs-rabbitmq`.
- Publish: `AmqpConnection.publish(EXCHANGE, Events.X, event, { persistent: true })`.
  Every event extends `EventEnvelope` (`eventId` is what consumers deduplicate on).
- Consume: `@RabbitSubscribe` on a provider, with a durable queue named
  `<service>.<purpose>` and `deadLetterExchange: DEAD_LETTER_EXCHANGE`.
- A handler that throws is NACKed straight to `mappick.dead-letters`. The retries
  required by AGENTS.md are not implemented yet.
- Always import names from `contracts`; never write exchange or routing key strings inline.
- `connectionInitOptions: { wait: false }` lets a service start while RabbitMQ is down.

**Frontend:** all requests go through `apiFetch` in `src/api/client.ts` (throws `ApiError`;
the Keycloak token will be added there). One file per backend service in `src/api/`,
exposing TanStack Query `queryOptions` and query keys. 4xx responses are not retried.

**CI/CD:** a push to `main` runs `.github/workflows/build.yml`: build images → push to GHCR
tagged with the commit SHA → commit the tag to `values/<service>.yaml` in the GitOps repo →
Argo CD deploys. CI runs **no lint or tests**, so run them locally. To deploy a service,
add it to `SERVICES` in the workflow and add its values file in the GitOps repo
(currently only `user-service` and `frontend`). All Nest services share the root
`Dockerfile` (`--build-arg SERVICE=<name>`); a service's own `Dockerfile` takes precedence.

## Code conventions

- ESM everywhere. In backend and `packages/` code, relative imports must end in `.js`.
- Event types used in decorated method signatures need `type` imports
  (`type UserDeletedEvent`), because `isolatedModules` and `emitDecoratorMetadata` are on.
- Vitest, not Jest: use `vi.fn()`. Unit tests sit beside the code as `*.spec.ts`;
  e2e tests are `test/*.e2e-spec.ts` and boot the full `AppModule`, so they need
  local infrastructure running. `createNestApplication()` in tests skips `main.ts`,
  so register the `ValidationPipe` there too when testing 400s.
- Nested `apps/*/AGENTS.md` files are NestJS boilerplate. Their first-party package list
  is useful, but the root AGENTS.md wins: pnpm rather than npm, ask before adding
  dependencies. They also mention NestJS Observe, which is not installed.

## Known gaps (2 Dec 2026; remove when fixed)

- **user-service does not start:** `MessagingModule` is not imported in its `AppModule`,
  so Nest cannot inject `AmqpConnection` into `UsersService`.
- stats-service has only `/health`: no database or RabbitMQ connection yet (schema not designed).
- user-service's `e2e` test still expects the scaffold's `Hello World!` from `GET /`.
- No authentication: every endpoint is public, and `POST /` takes the user id from the
  body rather than the JWT.
- No `/metrics` or Swagger. `/health` does not check the database.
- `UsersService.remove` deletes the row and then publishes: if publishing fails,
  `user.deleted` is lost.
- `users.username` copies Keycloak's `preferred_username`, which conflicts with
  architecture rule 9 in AGENTS.md (team decision needed).
