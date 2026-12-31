import { useQuery } from '@tanstack/react-query'
import { mapStatsQuery, statsProfileQuery } from '../api/stats'
import { useImportState, type ImportState } from '../importState'
import { MIN_MATCHES, mapLabel, rankMaps } from '../maps'
import { MapBanner } from './MapBanner'
import { MapScene } from './MapScene'
import { MapTable } from './MapTable'
import { PerformanceSection } from './PerformanceSection'

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const primaryButton = `min-h-11 cursor-pointer rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-hover disabled:cursor-default disabled:opacity-60 ${focusRing}`
// Raised and grey, so it is easy to tell from the pink primary button.
const secondaryButton = `min-h-11 cursor-pointer rounded-[9px] bg-[#232938] px-4 text-sm font-semibold text-text shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_4px_10px_-4px_#000] hover:bg-[#2b3244] disabled:cursor-default disabled:opacity-60 ${focusRing}`

/**
 * A bar that moves while we don't know how long something takes. role="progressbar" without
 * aria-valuenow tells screen readers that the progress is unknown.
 */
function ImportProgressBar() {
  return (
    <div
      role="progressbar"
      aria-label="Importing matches"
      className="well h-1.5 w-full max-w-72 overflow-hidden"
    >
      <div className="h-full w-2/5 animate-indeterminate rounded-full bg-accent motion-reduce:w-full motion-reduce:animate-none" />
    </div>
  )
}

/** The import button, plus a progress bar and a status line that screen readers announce. */
function ImportButton({ state, label, primary }: { state: ImportState; label: string; primary: boolean }) {
  let message = ''
  // Automatic: one quiet line while it runs. Its errors and time-out are already null.
  if (state.automatic && state.busy) message = 'Checking for new matches…'
  else if (state.starting) message = 'Starting the import…'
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
    // Lighter than text-muted, as this line can lie near the bottom of the scene.
    <p className="mt-8 text-sm text-[#c3c8d4]">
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
  // From ImportProvider in App, so a running import survives switching pages.
  const importState = useImportState()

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
        {/* No map to show yet: the neutral fallback scene. */}
        <MapScene mapName={null} short />
        <section className="panel mt-16 flex flex-col items-start gap-4 px-6 py-7 lg:p-10">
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
        <MapScene mapName={null} short />
        <section className="panel mt-16 flex flex-col items-start gap-4 px-6 py-7 lg:p-10">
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
      {/* The light behind the recommended map's 3D model (the model itself is in MapBanner). */}
      <MapScene mapName={ranked[0].mapName} />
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
