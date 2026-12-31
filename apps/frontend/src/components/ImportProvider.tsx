import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { ApiError } from '../api/client'
import { statsKeys, statsProfileQuery } from '../api/stats'
import { importErrorMessage, requestImport } from '../api/users'
import { ImportContext, type ImportState } from '../importState'

/** After an import is requested, ask for the profile this often, for at most this long. */
const IMPORT_POLL_MS = 5_000
const IMPORT_POLL_DURATION_MS = 60_000
/**
 * leetify-service sends the profile and the matches as two separate events, so a new profile
 * can arrive before the matches are stored. Wait this long after the profile changes.
 */
const IMPORT_SETTLE_MS = 10_000

/**
 * Automatic import: data older than this counts as stale, and after an automatic try we wait
 * at least this long before the next one.
 */
const AUTO_IMPORT_AFTER_MS = 60 * 60 * 1000 // 1 hour

/** Who started the running (or last) import. */
type ImportTrigger = 'auto' | 'user'

// When the last automatic try was, per Steam64 ID. In localStorage, not React state, so the
// hour also holds after a reload or a new tab. Only a timestamp: no personal data.
const lastAutoTryKey = (steam64Id: string) => `mappick:last-auto-import:${steam64Id}`

function readLastAutoTry(steam64Id: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(lastAutoTryKey(steam64Id)))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null // storage blocked (e.g. some private modes): fall back to "never tried"
  }
}

function writeLastAutoTry(steam64Id: string, time: number): void {
  try {
    window.localStorage.setItem(lastAutoTryKey(steam64Id), String(time))
  } catch {
    // Storage blocked: the try still happens, the hour is then only kept until a reload.
  }
}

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
 * after a successful request, refetch the profile every 5 s:
 * - The import is finished when the profile's `updatedAt` changes (stats-service sets it on every
 *   import). Then all stats are refetched right away, and once more after a short wait for the
 *   matches.
 * - After 60 s without a change, stop and say so.
 *
 * Only the profile is polled, not all stats: the Matches page can have many pages of matches
 * loaded, and each page would be fetched again every 5 s.
 */
function useImport(steam64Id: string, deletingAccount: boolean): ImportState {
  const queryClient = useQueryClient()
  // null = nothing imported yet. A failed fetch keeps the last data, or leaves it undefined.
  const profile = useQuery(statsProfileQuery(steam64Id))
  const updatedAt = profile.data?.updatedAt

  // When the last import was started; a new value restarts the polling. null = never started.
  const [startedAt, setStartedAt] = useState<number | null>(null)
  // The import time when the import was requested, to notice when it changes.
  const [updatedAtBefore, setUpdatedAtBefore] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<'finished' | 'timed-out' | null>(null)
  // True when the request found an import that was already running (see startOrJoinImport).
  const [joinedRunningImport, setJoinedRunningImport] = useState(false)

  // The variable says who started it; mutation.variables keeps it while the import runs.
  // <result, error, variable>: the variable is only remembered, the request doesn't need it.
  const mutation = useMutation<'started' | 'already-running', Error, ImportTrigger>({
    mutationFn: () => startOrJoinImport(),
    onSuccess: result => {
      setJoinedRunningImport(result === 'already-running')
      setUpdatedAtBefore(updatedAt ?? null)
      setOutcome(null)
      setStartedAt(Date.now())
    },
  })

  const polling = startedAt !== null && outcome === null
  const profileChanged = polling && updatedAt != null && updatedAt !== updatedAtBefore

  // Refetch the profile every 5 s while polling; give up after 60 s.
  useEffect(() => {
    if (!polling) return
    const refreshProfile = () => queryClient.invalidateQueries({ queryKey: statsKeys.profile(steam64Id) })
    const interval = window.setInterval(refreshProfile, IMPORT_POLL_MS)
    const giveUp = window.setTimeout(() => setOutcome('timed-out'), IMPORT_POLL_DURATION_MS)
    // Runs when polling stops, restarts, or the provider unmounts: no timer is left behind.
    return () => {
      window.clearInterval(interval)
      window.clearTimeout(giveUp)
    }
  }, [polling, startedAt, steam64Id, queryClient])

  // The profile changed: refetch all stats now, then once more after a short wait for the
  // matches, and finish. statsKeys.all covers every stats query (maps, matches, profile).
  useEffect(() => {
    if (!profileChanged) return
    queryClient.invalidateQueries({ queryKey: statsKeys.all })
    const finish = window.setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: statsKeys.all })
      setOutcome('finished')
    }, IMPORT_SETTLE_MS)
    return () => window.clearTimeout(finish)
  }, [profileChanged, queryClient])

  const busy = mutation.isPending || polling
  const automatic = mutation.variables === 'auto'
  const { mutate } = mutation // stable across renders, so safe as an effect dependency

  // Automatic import. It starts when the profile query has just fetched successfully, no import
  // is running, the account is not being deleted, and the data is missing (null = never
  // imported) or more than 1 hour old. It checks only when the profile has fetched anyway (first
  // load, and TanStack Query's refetch when the tab gets focus again): it never polls just to
  // find out. 1 hour: Leetify only has new data after the player has played, and each import
  // costs Leetify API calls. After a try, the next one waits at least 1 hour, also when it
  // failed, or a Leetify outage or a player who isn't on Leetify would give a new request on
  // every focus. Silent on failure: the user didn't ask for it, and the button still works.
  // StrictMode runs this effect twice on mount: the timestamp is written before mutate, so the
  // second run sees the try and skips.
  useEffect(() => {
    if (!profile.isSuccess || busy || deletingAccount) return
    const now = Date.now()
    const data = profile.data
    const stale = data === null || now - new Date(data.updatedAt).getTime() > AUTO_IMPORT_AFTER_MS
    if (!stale) return
    const lastTry = readLastAutoTry(steam64Id)
    if (lastTry !== null && now - lastTry < AUTO_IMPORT_AFTER_MS) return
    writeLastAutoTry(steam64Id, now)
    mutate('auto')
    // dataUpdatedAt changes on every successful fetch, also when the data is the same.
  }, [profile.isSuccess, profile.data, profile.dataUpdatedAt, busy, deletingAccount, steam64Id, mutate])

  return {
    start: () => mutate('user'),
    busy,
    starting: mutation.isPending,
    automatic,
    joinedRunningImport,
    // Automatic: silent on failure (see above).
    error: mutation.isError && !automatic ? importErrorMessage(mutation.error) : null,
    outcome: automatic && outcome === 'timed-out' ? null : outcome,
  }
}

/**
 * Holds the import state for the whole app, so a running import survives switching pages, and
 * starts an import by itself when the data is stale (see useImport).
 * App renders it once onboarding is done, with key={steam64Id}: a new Steam64 ID starts fresh.
 */
interface ImportProviderProps {
  steam64Id: string
  /** True while the account is being deleted: no automatic import then. */
  deletingAccount: boolean
  children: ReactNode
}

export function ImportProvider({ steam64Id, deletingAccount, children }: ImportProviderProps) {
  const state = useImport(steam64Id, deletingAccount)
  return <ImportContext.Provider value={state}>{children}</ImportContext.Provider>
}
