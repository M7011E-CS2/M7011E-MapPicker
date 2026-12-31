import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { allMatchesQuery, mapStatsQuery } from '../api/stats'
import { joinMatchPages, mapLabel, matchTotals } from '../maps'
import { followLink, pageHref } from '../usePage'
import { MatchTable } from './MatchTable'

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const primaryButton = `min-h-11 cursor-pointer rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-hover ${focusRing}`
const secondaryButton = `min-h-11 cursor-pointer rounded-[9px] bg-[#232938] shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_4px_10px_-4px_#000] hover:bg-[#2b3244] px-4.5 font-semibold aria-disabled:cursor-default aria-disabled:opacity-60 ${focusRing}`

/** "192 matches: 101 won, 88 lost and 3 tied." */
function summaryText(totals: { matches: number; wins: number; losses: number; ties: number }): string {
  const matches = totals.matches === 1 ? '1 match' : `${totals.matches} matches`
  return `${matches}: ${totals.wins} won, ${totals.losses} lost and ${totals.ties} tied.`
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
    </p>
  )
}

/**
 * Every imported Leetify match, newest first, 50 at a time, optionally on one map.
 * Demo matches are not mixed in: they have other fields and no shared match ID, so the same
 * game could show up twice.
 */
export function MatchesPage({ steam64Id }: { steam64Id: string }) {
  // null = all maps. Component state: the filter is not part of the URL.
  const [mapName, setMapName] = useState<string | null>(null)
  // The totals per map give the summary and the filter options without an extra request.
  const maps = useQuery(mapStatsQuery(steam64Id))
  // Each map has its own cache entry, and no placeholder data: while a newly chosen map loads,
  // the list is empty ("Loading…"), so the old map's matches never show under the new name.
  const matches = useInfiniteQuery(allMatchesQuery(steam64Id, mapName))
  const tableRegion = useRef<HTMLDivElement>(null)

  // Most played first.
  const mapOptions = maps.data ? [...maps.data].sort((a, b) => b.matches - a.matches) : []
  const allTotals = maps.data ? matchTotals(maps.data, null) : null
  const chosenTotals = maps.data ? matchTotals(maps.data, mapName) : null

  const loadMore = async () => {
    // aria-disabled instead of disabled while loading: a disabled button loses keyboard focus.
    if (matches.isFetchingNextPage) return
    const result = await matches.fetchNextPage()
    // Everything is shown: the button disappears, so move focus to the table.
    if (!result.hasNextPage && !result.isFetchNextPageError) {
      tableRegion.current?.focus()
    }
  }

  const filter = maps.data !== undefined && allTotals !== null && chosenTotals !== null && (
    // Hidden if only the /maps request failed: the list below still works without it.
    <div className="mb-3.5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <p className="text-lg text-text/80">{summaryText(chosenTotals)}</p>
      <label className="flex items-center gap-3 text-muted">
        Map
        {/* appearance-none: the browser's own arrow differs per browser and crowds the text, so we
            draw one chevron ourselves and leave room for it with pr-10. */}
        <span className="relative flex">
          <select
            value={mapName ?? ''}
            onChange={event => setMapName(event.target.value === '' ? null : event.target.value)}
            className={`min-h-11 cursor-pointer appearance-none rounded-lg border border-raised-border bg-raised py-2 pr-10 pl-3 font-semibold text-text ${focusRing}`}
          >
            <option value="">All maps ({allTotals.matches})</option>
            {mapOptions.map(map => (
              <option key={map.mapName} value={map.mapName}>
                {mapLabel(map.mapName)} ({map.matches})
              </option>
            ))}
          </select>
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted"
          >
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </label>
    </div>
  )

  // Error screen only when nothing is loaded: a failed background refetch keeps the list.
  if (matches.data === undefined && matches.isError) {
    return (
      <>
        {filter}
        <div role="alert" className="flex flex-col items-start gap-4">
          <p className="text-muted">Could not load your matches. Try again in a moment.</p>
          <button type="button" onClick={() => matches.refetch()} className={primaryButton}>
            Try again
          </button>
        </div>
        <LeetifyAttribution />
      </>
    )
  }

  if (matches.data === undefined) {
    return (
      <>
        {filter}
        <p role="status" className="text-muted">
          Loading your matches…
        </p>
      </>
    )
  }

  const list = joinMatchPages(matches.data.pages)

  if (list.length === 0) {
    return (
      <>
        <div className="flex flex-col items-start gap-3">
          <h2 className="text-2xl font-bold tracking-tight">No matches imported yet</h2>
          <p className="text-muted">
            Import your matches from Leetify on the{' '}
            <a
              href={pageHref('maps')}
              onClick={event => followLink(event, 'maps')}
              className={`rounded-sm font-semibold text-text underline underline-offset-4 ${focusRing}`}
            >
              Maps page
            </a>
            .
          </p>
        </div>
        <LeetifyAttribution />
      </>
    )
  }

  return (
    <>
      {filter}
      <MatchTable matches={list} regionRef={tableRegion} />

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
        {matches.hasNextPage && (
          // One button for "more" and "try again", so keyboard focus stays on it either way.
          <button
            type="button"
            onClick={loadMore}
            aria-disabled={matches.isFetchingNextPage}
            className={secondaryButton}
          >
            {matches.isFetchingNextPage
              ? 'Loading…'
              : matches.isFetchNextPageError
                ? 'Try again'
                : 'Show more matches'}
          </button>
        )}
        <span role="status" className="text-muted">
          {chosenTotals ? `Showing ${list.length} of ${chosenTotals.matches}` : `Showing ${list.length} matches`}
        </span>
        {/* Loading more failed: the list stays, the button above tries again. */}
        {matches.isFetchNextPageError && !matches.isFetchingNextPage && (
          <p role="alert" className="text-danger">
            Could not load more matches.
          </p>
        )}
      </div>

      <LeetifyAttribution />
    </>
  )
}
