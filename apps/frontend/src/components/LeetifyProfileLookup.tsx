import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { playerProfileQuery, STEAM64_ID_PATTERN, type PlayerProfile } from '../api/leetify'

// TODO(demo): REDO THIS FLOW. Demo-only lookup that reads directly from leetify-service.
// In the real flow the "Import" button posts to user-service, which publishes import.requested,
// and this card shows the stored result of profile.imported instead. See src/api/leetify.ts.

/** Turns API errors into a message a user understands. */
function errorMessage(error: Error): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'That is not a valid Steam64 ID.'
    if (error.status === 404) return 'No Leetify profile found for this Steam64 ID.'
    if (error.status === 503) return 'Leetify is unavailable right now. Try again in a moment.'
  }
  return 'Could not load the profile. Is leetify-service running?'
}

/** Ranks are shown exactly as Leetify reports them (no rescaling); null → "–". */
function formatRank(value: number | null): string {
  return value === null ? '–' : String(value)
}

export function LeetifyProfileLookup() {
  const [input, setInput] = useState('')
  const [steam64Id, setSteam64Id] = useState<string | null>(null) // the ID we actually fetch
  const [inputError, setInputError] = useState<string | null>(null)

  // Only runs once an ID has been submitted (enabled). Same ID twice → served from the query cache.
  const { data, error, isFetching } = useQuery({
    ...playerProfileQuery(steam64Id ?? ''),
    enabled: steam64Id !== null,
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = input.trim()
    // Validate in the browser for quick feedback; the backend validates again (never trust the client).
    if (!STEAM64_ID_PATTERN.test(value)) {
      setInputError('A Steam64 ID is exactly 17 digits, e.g. 76561198034202275.')
      return
    }
    setInputError(null)
    setSteam64Id(value)
  }

  return (
    <section className="rounded-xl border border-border bg-card px-6 py-5 shadow-lg shadow-black/35 transition-colors hover:bg-card-hover">
      <h2 className="mb-4 text-xs font-semibold tracking-widest text-muted uppercase">Leetify profile</h2>

      <form onSubmit={handleSubmit} className="mb-5 flex gap-2" noValidate>
        <label htmlFor="steam64-id" className="sr-only">
          Steam64 ID
        </label>
        <input
          id="steam64-id"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          inputMode="numeric"
          autoComplete="off"
          placeholder="Steam64 ID"
          maxLength={17}
          aria-invalid={inputError !== null}
          aria-describedby={inputError ? 'steam64-id-error' : undefined}
          className="min-w-0 flex-1 rounded-lg border border-border bg-elevated px-3 py-2 font-mono text-sm placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent"
        />
        <button
          type="submit"
          disabled={isFetching}
          className="rounded-lg bg-accent px-4 py-2 font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isFetching ? 'Fetching…' : 'Fetch'}
        </button>
      </form>

      {inputError && (
        <p id="steam64-id-error" className="mb-4 text-sm text-danger" role="alert">
          {inputError}
        </p>
      )}
      {!inputError && error && (
        <p className="mb-4 text-sm text-danger" role="alert">
          {errorMessage(error)}
        </p>
      )}
      {!inputError && !error && data && <ProfileDetails profile={data} />}

      {/* Required by Leetify's developer guidelines wherever their data is shown. */}
      <a
        href="https://leetify.com/"
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-muted underline-offset-2 hover:underline"
      >
        Data Provided by Leetify
      </a>
    </section>
  )
}

function ProfileDetails({ profile }: { profile: PlayerProfile }) {
  const rows: Array<[label: string, value: string]> = [
    ['Win rate', `${(profile.winrate * 100).toFixed(1)}%`],
    ['Matches', String(profile.totalMatches)],
    ['Premier', formatRank(profile.ranks.premier)],
    ['FACEIT level', formatRank(profile.ranks.faceit)],
    ['FACEIT Elo', formatRank(profile.ranks.faceitElo)],
    ['Leetify rating', formatRank(profile.ranks.leetify)],
  ]

  return (
    <div className="mb-4">
      {/* Rendered as text, never as HTML (XSS): the name comes from an external API. */}
      <p className="mb-3 text-lg font-bold break-words">{profile.name}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="text-right font-mono font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
