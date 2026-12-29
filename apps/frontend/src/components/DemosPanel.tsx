import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ApiError } from '../api/client'
import {
  completeDemo,
  createDemo,
  DEMO_MATCHES_LIMIT,
  DEMO_MAX_BYTES,
  DEMO_MIN_BYTES,
  demoKeys,
  demoMatchesQuery,
  demoQuery,
  demosQuery,
  UploadError,
  uploadToStorage,
  type Demo,
  type DemoFailReason,
  type DemoMatch,
} from '../api/demos'

const buttonPrimary =
  'rounded-lg bg-accent px-4 py-2 font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50'
const card = 'rounded-xl border border-border bg-card px-6 py-5 shadow-lg shadow-black/35'
const cardTitle = 'mb-4 text-xs font-semibold tracking-widest text-muted uppercase'

/**
 * demo-service marks a demo PARSED and stats-service stores the stats at about the same time, but
 * independently. So long after PARSED, a missing match still means "on its way".
 */
const SAVING_MS = 15_000

const FAIL_REASONS: Record<DemoFailReason, string> = {
  INVALID_FILE: 'This file is not a CS2 demo, or it is damaged.',
  INCOMPLETE: 'The demo is incomplete. Download it again and retry.',
  PLAYER_NOT_IN_DEMO: 'You did not play in this match, so there are no stats for you.',
  PARSER_ERROR: 'The demo could not be read. Try again later.',
}

/** Turns an error from any of the three upload steps into a sentence for the user. */
function uploadErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'The server did not accept that file.'
    if (error.status === 409) return 'Link your Steam account before uploading demos.'
    if (error.status === 429) return 'Too many uploads in progress. Wait for one to finish and try again.'
  }
  if (error instanceof UploadError) return 'The upload was interrupted. Check your connection and try again.'
  return 'Could not upload the demo. Try again in a moment.'
}

function percent(part: number, total: number): string {
  return total === 0 ? '–' : `${Math.round((part / total) * 100)}%`
}

const matchRowId = (demoId: string) => `demo-match-${demoId}`

/** Upload CS2 demos, follow them through the queue, and see the stats that came out. */
export function DemosPanel({ steam64Id }: { steam64Id: string }) {
  const queryClient = useQueryClient()
  const demos = useQuery(demosQuery())

  // `now` only ticks while a demo was parsed moments ago, to know when "saving" is over.
  const [now, setNow] = useState(() => Date.now())
  const justParsed = (demo: Demo) =>
    demo.status === 'PARSED' && demo.finishedAt !== null && now - Date.parse(demo.finishedAt) < SAVING_MS
  const saving = demos.data?.some(justParsed) ?? false
  const matches = useQuery(demoMatchesQuery(steam64Id, saving))

  useEffect(() => {
    if (!saving) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [saving])

  // When another upload becomes PARSED: load its stats right away.
  const parsedIds = (demos.data ?? []).filter((d) => d.status === 'PARSED').map((d) => d.id).join()
  useEffect(() => {
    if (parsedIds) void queryClient.invalidateQueries({ queryKey: demoKeys.matches(steam64Id) })
  }, [parsedIds, steam64Id, queryClient])

  return (
    <div className="mt-5 flex flex-col gap-5">
      <section className={card}>
        <h2 className={cardTitle}>Upload a demo</h2>
        <UploadForm />
      </section>

      <section className={card}>
        <h2 className={cardTitle}>My uploads</h2>
        {demos.isPending && <p className="text-muted">Loading…</p>}
        {demos.isError && (
          <p className="text-sm text-danger" role="alert">
            Could not load your uploads.
          </p>
        )}
        {demos.data?.length === 0 && <p className="text-muted">Nothing uploaded yet.</p>}
        <ul className="flex flex-col gap-3">
          {demos.data?.map((demo) => (
            <li key={demo.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="text-sm">
                {new Date(demo.createdAt).toLocaleString()} · {Math.round(demo.sizeBytes / 1024 / 1024)} MB
              </span>
              <span className="text-sm text-muted">
                <UploadStatus demo={demo} matches={matches.data} saving={justParsed(demo)} />
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <h2 className={cardTitle}>My demo matches</h2>
        {matches.isPending && <p className="text-muted">Loading…</p>}
        {matches.isError && (
          <p className="text-sm text-danger" role="alert">
            Could not load your demo matches.
          </p>
        )}
        {matches.data?.length === 0 && <p className="text-muted">No matches from demos yet.</p>}
        <div className="flex flex-col gap-2">
          {matches.data?.map((match) => (
            <MatchRow key={match.demoId} match={match} />
          ))}
        </div>
      </section>
    </div>
  )
}

function UploadForm() {
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [progress, setProgress] = useState(0) // 0–1

  const upload = useMutation({
    mutationFn: async (file: File) => {
      setProgress(0)
      const { demoId, uploadUrl } = await createDemo(file.size, new Date(file.lastModified).toISOString())
      await uploadToStorage(uploadUrl, file, setProgress)
      return completeDemo(demoId)
    },
    // Also after a failure: the upload may already exist as PENDING.
    onSettled: () => queryClient.invalidateQueries({ queryKey: demoKeys.list() }),
  })

  function handleFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // so choosing the same file again still triggers a change
    if (!file) return
    upload.reset()

    // Quick feedback only; the server checks the size and the real bytes again.
    if (!/\.dem(\.zst)?$/i.test(file.name)) {
      setFileError('Choose a .dem or .dem.zst file.')
      return
    }
    if (file.size > DEMO_MAX_BYTES) {
      setFileError('That demo is too large (max 500 MB).')
      return
    }
    if (file.size < DEMO_MIN_BYTES) {
      setFileError('That file is too small to be a demo.')
      return
    }
    setFileError(null)
    upload.mutate(file)
  }

  const error = fileError ?? (upload.error ? uploadErrorMessage(upload.error) : null)

  return (
    <>
      <p className="mb-4 text-muted">
        Upload a CS2 demo (.dem or .dem.zst, max 500 MB) to see your stats from that match.
      </p>
      {/* ".zst" and not ".dem.zst": browsers only compare the last part of the name. */}
      <input
        ref={fileInput}
        type="file"
        accept=".dem,.zst"
        onChange={handleFileChosen}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        disabled={upload.isPending}
        className={buttonPrimary}
      >
        {upload.isPending ? 'Uploading…' : 'Choose demo'}
      </button>
      {upload.isPending && (
        <div className="mt-4 flex items-center gap-3">
          <progress value={progress} max={1} aria-label="Upload progress" className="h-2 w-full accent-accent" />
          <span className="w-24 text-right text-sm text-muted">
            {progress < 1 ? `${Math.floor(progress * 100)}%` : 'Checking…'}
          </span>
        </div>
      )}
      {error && (
        <p className="mt-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

interface UploadStatusProps {
  demo: Demo
  matches: DemoMatch[] | undefined
  /** Parsed only moments ago: a missing match may still arrive. */
  saving: boolean
}

function UploadStatus({ demo, matches, saving }: UploadStatusProps) {
  if (demo.status === 'PENDING') return <>Waiting for the upload</>
  if (demo.status === 'QUEUED' || demo.status === 'PROCESSING') return <QueueStatus demo={demo} />
  if (demo.status === 'FAILED') {
    return <span className="text-danger">{FAIL_REASONS[demo.failReason ?? 'PARSER_ERROR']}</span>
  }
  if (matches?.some((match) => match.demoId === demo.id)) {
    return (
      <a href={`#${matchRowId(demo.id)}`} className="font-semibold text-accent underline">
        See your stats
      </a>
    )
  }
  if (saving) return <>Saving your stats…</>
  // Parsed, but no match under this demo: it was stored earlier from another upload. That is only
  // certain when the whole list was loaded; otherwise the match may just be further back.
  if (matches && matches.length < DEMO_MATCHES_LIMIT) return <>Already in your matches</>
  return <>Processed</>
}

function QueueStatus({ demo }: { demo: Demo }) {
  const { data } = useQuery(demoQuery(demo.id))
  const estimate = data?.estimatedSecondsLeft === undefined ? '' : `, about ${data.estimatedSecondsLeft} s`
  if (demo.status === 'PROCESSING') return <>Reading the demo{estimate}</>
  const ahead = data?.queuePosition
  return (
    <>
      In the queue
      {ahead !== undefined && (ahead === 0 ? ', next up' : `, ${ahead} ahead of you`)}
      {estimate}
    </>
  )
}

const OUTCOME = {
  win: { label: 'Win', className: 'text-success' },
  loss: { label: 'Loss', className: 'text-danger' },
  tie: { label: 'Tie', className: 'text-muted' },
}

/** One match: the main numbers, and every stat when opened. */
function MatchRow({ match }: { match: DemoMatch }) {
  const rounds = match.roundsWon + match.roundsLost
  const outcome = OUTCOME[match.outcome]
  const details: [string, string | number][] = [
    ['Source', match.dataSource],
    ['CT rounds', `${match.ctRoundsWon}–${match.ctRoundsLost}`],
    ['T rounds', `${match.tRoundsWon}–${match.tRoundsLost}`],
    ['CT kills', match.ctKills],
    ['T kills', match.tKills],
    ['Headshot kills', match.headshotKills],
    ['Total damage', match.totalDamage],
    ['Utility damage', match.utilityDamage],
    ['Rounds survived', match.roundsSurvived],
    ['KAST rounds', match.kastRounds],
    ['MVPs', match.mvps],
    ['3K / 4K / 5K', `${match.multi3k} / ${match.multi4k} / ${match.multi5k}`],
    ['Opening kills', match.openingKills],
    ['Opening deaths', match.openingDeaths],
    ['Trade kills', match.tradeKills],
    ['Clutches won', match.clutchesWon],
    ['Flash assists', match.flashAssists],
    ['Enemies flashed', match.enemiesFlashed],
  ]

  return (
    // scroll-mt: keeps the row clear of the sticky header when jumped to from "My uploads".
    <details id={matchRowId(match.demoId)} className="scroll-mt-20 rounded-lg border border-border bg-elevated px-4 py-3">
      <summary className="cursor-pointer">
        <span className="font-semibold">{match.mapName}</span>{' '}
        <span className={outcome.className}>
          {outcome.label} {match.roundsWon}–{match.roundsLost}
        </span>{' '}
        <span className="text-sm text-muted">
          · {new Date(match.playedAt).toLocaleDateString()} ·{' '}
          {match.uploadedByPlayer ? 'uploaded by you' : "from a teammate's upload"}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-5 text-sm">
          <span>
            K/D/A {match.kills}/{match.deaths}/{match.assists}
          </span>
          <span>ADR {match.damagePerRound.toFixed(1)}</span>
          <span>KAST {percent(match.kastRounds, rounds)}</span>
          <span>HS {percent(match.headshotKills, match.kills)}</span>
        </span>
      </summary>
      <dl className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 border-t border-border pt-3 text-sm">
        {details.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
