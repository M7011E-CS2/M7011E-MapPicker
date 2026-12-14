import { useQuery } from '@tanstack/react-query'
import { healthQuery } from '../api/users'

type Status = 'not checked' | 'checking' | 'online' | 'database down' | 'offline'

// Full class strings (not built dynamically) so Tailwind can find them when scanning.
const badgeStyles: Record<Status, string> = {
  'not checked': 'bg-elevated text-muted',
  checking: 'bg-elevated text-muted',
  online: 'bg-success/10 text-success',
  'database down': 'bg-danger/10 text-danger',
  offline: 'bg-danger/10 text-danger',
}

/** Calls the user-service's GET /health on click: frontend → ingress → user-service → Postgres. */
export function UserServiceStatus() {
  const { data, error, isFetching, refetch } = useQuery(healthQuery())

  const status: Status = isFetching
    ? 'checking'
    : error
      ? 'offline'
      : data === undefined
        ? 'not checked'
        : data.database === 'up'
          ? 'online'
          : 'database down'

  return (
    <section className="rounded-xl border border-border bg-card px-6 py-5 shadow-lg shadow-black/35 transition-colors hover:bg-card-hover">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-widest text-muted uppercase">User service</h2>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeStyles[status]}`}
        >
          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
          {status}
        </span>
      </div>

      {error && (
        <p className="mb-5 font-mono text-sm font-semibold text-danger" role="alert">
          {error.message}
        </p>
      )}

      <button
        type="button"
        onClick={() => refetch()}
        disabled={isFetching}
        className="rounded-lg bg-accent px-4 py-2 font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isFetching ? 'Checking…' : 'Check health'}
      </button>
    </section>
  )
}
