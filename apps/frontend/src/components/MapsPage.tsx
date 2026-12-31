import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { mapStatsQuery, statsKeys, statsProfileQuery } from '../api/stats'
import { importErrorMessage, requestImport } from '../api/users'
import { MIN_MATCHES, mapLabel, rankMaps } from '../maps'
import { MapBanner } from './MapBanner'
import { MapTable } from './MapTable'
import { PerformanceSection } from './PerformanceSection'

/** After "Import again", ask for fresh stats this often, for at most this long. */
const IMPORT_POLL_MS = 5_000
const IMPORT_POLL_DURATION_MS = 60_000
/**
 * leetify-service sends the profile and the matches as two separate events, so a new profile
 * can arrive before the matches are stored. Keep polling this long after the profile changes.
 */
const IMPORT_SETTLE_MS = 10_000

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const primaryButton = `min-h-11 cursor-pointer rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-hover disabled:cursor-default disabled:opacity-60 ${focusRing}`
const secondaryButton = `min-h-11 cursor-pointer rounded-lg border border-border px-3.5 text-sm font-semibold text-text hover:bg-card disabled:cursor-default disabled:opacity-60 ${focusRing}`

/**
 * Asks user-service for an import. 429 means an import was requested less than a minute ago
 * (user-service's cooldown), so one is almost certainly still running: not an error for us.
 * We wait for that one exactly like for a new one.
 */
async function startOrJoinImport(): Promise<'started' | 'already-running'> {
  try {
    await requestImport()
    return 'started'
  } catch (error) {
    if (error instanceof ApiError && error.status === 429) {
      return 'already-running'
    }
    throw error
  }
}

/**
 * Starts a Leetify import. The import runs in the background (user-service publishes an event,
 * leetify-service fetches, stats-service stores), so we can't wait for the request. Instead,
 * after a successful request, refetch the stats every 5 s:
 * - The import is finished when the profile's `updatedAt` changes (stats-service sets it on every
 *   import), plus a short wait for the matches.
 * - After 60 s without a change, stop and say so.
 *
 * `updatedAt`: the current import time, undefined/null if nothing is imported yet.
 */
function useImport(updatedAt: string | null | undefined) {
  const queryClient = useQueryClient()
  // When the last import was started; a new value restarts the polling. null = never started.
  const [startedAt, setStartedAt] = useState<number | null>(null)
  // The import time when the button was clicked, to notice when it changes.
  const [updatedAtBefore, setUpdatedAtBefore] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<'finished' | 'timed-out' | null>(null)

  // True when the click found an import that was already running (see startOrJoinImport).
  const [joinedRunningImport, setJoinedRunningImport] = useState(false)

  const mutation = useMutation({
    mutationFn: startOrJoinImport,
    onSuccess: result => {
      setJoinedRunningImport(result === 'already-running')
      setUpdatedAtBefore(updatedAt ?? null)
      setOutcome(null)
      setStartedAt(Date.now())
    },
  })

  const polling = startedAt !== null && outcome === null
  const profileChanged = polling && updatedAt != null && updatedAt !== updatedAtBefore

  // Refetch every 5 s while polling; give up after 60 s.
  useEffect(() => {
    if (!polling) return
    // statsKeys.all covers the maps, recent matches and profile queries.
    const refresh = () => queryClient.invalidateQueries({ queryKey: statsKeys.all })
    const interval = window.setInterval(refresh, IMPORT_POLL_MS)
    const giveUp = window.setTimeout(() => setOutcome('timed-out'), IMPORT_POLL_DURATION_MS)
    // Runs when polling stops, restarts, or the page unmounts: no timer is left behind.
    return () => {
      window.clearInterval(interval)
      window.clearTimeout(giveUp)
    }
  }, [polling, startedAt, queryClient])

  // The profile changed: wait a little for the matches, refetch one last time, and finish.
  useEffect(() => {
    if (!profileChanged) return
    const finish = window.setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: statsKeys.all })
      setOutcome('finished')
    }, IMPORT_SETTLE_MS)
    return () => window.clearTimeout(finish)
  }, [profileChanged, queryClient])

  return {
    start: () => mutation.mutate(),
    /** The request is on its way, or the import is running in the background. */
    busy: mutation.isPending || polling,
    starting: mutation.isPending,
    joinedRunningImport,
    error: mutation.isError ? importErrorMessage(mutation.error) : null,
    outcome,
  }
}

type ImportState = ReturnType<typeof useImport>

/**
 * A bar that moves while we don't know how long something takes. role="progressbar" without
 * aria-valuenow tells screen readers that the progress is unknown.
 */
function ImportProgressBar() {
  return (
    <div
      role="progressbar"
      aria-label="Importing matches"
      className="h-1.5 w-full max-w-72 overflow-hidden rounded-full bg-border"
    >
      <div className="h-full w-2/5 animate-indeterminate rounded-full bg-accent motion-reduce:w-full motion-reduce:animate-none" />
    </div>
  )
}

/** The import button, plus a progress bar and a status line that screen readers announce. */
function ImportButton({ state, label, primary }: { state: ImportState; label: string; primary: boolean }) {
  let message = ''
  if (state.starting) message = 'Starting the import…'
  else if (state.busy && state.joinedRunningImport)
    message = 'An import is already running. The numbers update when it is done…'
  else if (state.busy) message = 'Importing your matches from Leetify…'
  else if (state.error) message = state.error
  else if (state.outcome === 'finished') message = 'Import finished.'
  else if (state.outcome === 'timed-out')
    message = 'No new data yet. The import may take a few more minutes, so check back later.'

  const messageColour = state.error ? 'text-danger' : state.outcome === 'finished' ? 'text-success' : 'text-muted'

  return (
    <div className="flex w-full flex-col items-start gap-2 sm:w-auto sm:items-end">
      <button
        type="button"
        onClick={state.start}
        disabled={state.busy}
        className={primary ? primaryButton : secondaryButton}
      >
        {state.busy ? 'Importing…' : label}
      </button>
      {state.busy && <ImportProgressBar />}
      <p role="status" className={`text-sm ${messageColour}`}>
        {message}
      </p>
    </div>
  )
}

/** Leetify's developer guidelines require this wherever their data is shown. */
function LeetifyAttribution() {
  return (
    <p className="mt-8 text-sm text-muted">
      <a
        href="https://leetify.com/"
        target="_blank"
        rel="noopener noreferrer"
        className={`rounded-sm hover:text-text ${focusRing}`}
      >
        Data Provided by Leetify
      </a>
      . Average ratings are calculated by MapPick from your match ratings.
    </p>
  )
}

/** The home page: which map to play, and every map's numbers. */
export function MapsPage({ steam64Id }: { steam64Id: string }) {
  const maps = useQuery(mapStatsQuery(steam64Id))
  // null = nothing imported yet. Only used for the import time, so a failure just hides it.
  const profile = useQuery(statsProfileQuery(steam64Id))
  const updatedAt = profile.data?.updatedAt
  const importState = useImport(updatedAt)

  if (maps.isPending) {
    return (
      <>
        <h1 className="sr-only">Maps</h1>
        <p role="status" className="text-muted">
          Loading your maps…
        </p>
      </>
    )
  }

  // Only without data: a failed background refetch (e.g. while polling after an import) keeps
  // the maps that are already on screen. TanStack Query keeps the old data in that case.
  if (maps.data === undefined) {
    return (
      <div role="alert" className="flex flex-col items-start gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight">Could not load your maps</h1>
        <p className="text-muted">Try again in a moment.</p>
        <button type="button" onClick={() => maps.refetch()} className={primaryButton}>
          Try again
        </button>
      </div>
    )
  }

  // Nothing imported yet: the first import is the only thing to do.
  if (maps.data.length === 0) {
    return (
      <>
        <section className="flex flex-col items-start gap-4 rounded-2xl bg-card px-6 py-7 lg:p-10">
          <h1 className="text-3xl font-extrabold tracking-tight">No matches imported yet</h1>
          <p className="max-w-[48ch] text-muted">
            Import your matches from Leetify to see your win rate on every map and which map to play.
          </p>
          <ImportButton state={importState} label="Import from Leetify" primary />
        </section>
        <LeetifyAttribution />
      </>
    )
  }

  const { ranked, unranked } = rankMaps(maps.data)

  const importActions = (
    <div className="flex w-full flex-wrap items-start gap-x-3 gap-y-1 text-sm text-muted sm:w-auto">
      {updatedAt && <span className="leading-11">Imported {new Date(updatedAt).toLocaleString()}</span>}
      <ImportButton state={importState} label="Import again" primary={false} />
    </div>
  )

  // Matches exist, but no map has enough of them to recommend one.
  if (ranked.length === 0) {
    return (
      <>
        <section className="flex flex-col items-start gap-4 rounded-2xl bg-card px-6 py-7 lg:p-10">
          <h1 className="text-3xl font-extrabold tracking-tight">
            Play {MIN_MATCHES} matches on a map to get a recommendation
          </h1>
          <p className="text-muted">Matches so far:</p>
          <ul className="flex flex-col gap-1">
            {unranked.map(map => (
              <li key={map.mapName}>
                <span className="font-bold">{mapLabel(map.mapName)}</span>{' '}
                <span className="text-muted">
                  {map.matches} {map.matches === 1 ? 'match' : 'matches'}
                </span>
              </li>
            ))}
          </ul>
          {importActions}
        </section>
        <LeetifyAttribution />
      </>
    )
  }

  return (
    <>
      {/* Separate siblings with a gap, so another section can go between them later. */}
      <div className="flex flex-col gap-11">
        <MapBanner steam64Id={steam64Id} map={ranked[0]} />
        {/* Hides itself when fewer than 2 ranked maps have damage data. */}
        <PerformanceSection ranked={ranked} />
        <MapTable ranked={ranked} unranked={unranked} actions={importActions} />
      </div>
      <LeetifyAttribution />
    </>
  )
}
