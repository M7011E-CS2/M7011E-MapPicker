import { useRef, useState } from 'react'
import { MAP_MATCHES_LIMIT, type Match } from '../api/stats'
import { NO_VALUE, formatDate, formatRating } from '../maps'

interface MapMatchTableProps {
  /** The loaded matches on this map, NEWEST first (at most MAP_MATCHES_LIMIT). */
  matches: Match[]
  /** How many matches the player has on the map in total (from /maps). */
  totalMatches: number
  /** e.g. "Inferno". */
  label: string
}

/** Rows shown before "Show all". */
const FIRST_ROWS = 8

const RESULT = {
  win: { word: 'Win', className: 'text-success' },
  loss: { word: 'Loss', className: 'text-danger' },
  tie: { word: 'Tie', className: 'text-muted' },
} as const

function formatCount(value: number | null): string {
  return value === null ? NO_VALUE : String(value)
}

/** Headshot kills / kills for one match, from the raw counts. */
function formatHeadshots(match: Match): string {
  if (match.headshotKills === null || match.kills === 0) return NO_VALUE
  return `${Math.round((match.headshotKills / match.kills) * 100)}%`
}

const headCell = 'px-3 py-3.5 text-sm font-medium whitespace-nowrap text-muted'
const bodyCell = 'px-3 py-3.25 text-right'

/** Every loaded match on one map, newest first: 8 rows, then all of them on request. */
export function MapMatchTable({ matches, totalMatches, label }: MapMatchTableProps) {
  const [showAll, setShowAll] = useState(false)
  // The button disappears after a click: move focus to the table so keyboard users aren't lost.
  const tableRegion = useRef<HTMLDivElement>(null)
  const rows = showAll ? matches : matches.slice(0, FIRST_ROWS)

  // More than 200 on the map: only the latest 200 are loaded, so say that.
  const buttonText =
    totalMatches > MAP_MATCHES_LIMIT
      ? `Show the latest ${matches.length} matches`
      : `Show all ${matches.length} matches`

  return (
    <section>
      <h2 id="map-matches-heading" className="mb-3.5 text-2xl font-bold tracking-tight">
        Matches on {label}
      </h2>
      <div
        ref={tableRegion}
        role="region"
        aria-labelledby="map-matches-heading"
        tabIndex={0}
        className="overflow-x-auto rounded-xl bg-elevated focus-visible:outline-2 focus-visible:outline-accent"
      >
        <table className="w-full min-w-195 text-base tabular-nums">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={`${headCell} w-[19%] pl-6 text-left`}>Date</th>
              <th scope="col" className={`${headCell} w-[19%] text-left`}>Result</th>
              <th scope="col" className={`${headCell} w-[14%] text-right`}>Leetify Rating</th>
              <th scope="col" className={`${headCell} w-[10%] text-right`}>Kills</th>
              <th scope="col" className={`${headCell} w-[10%] text-right`}>Deaths</th>
              <th scope="col" className={`${headCell} w-[11%] text-right`}>Assists</th>
              <th scope="col" className={`${headCell} w-[11%] text-right`}>ADR</th>
              <th scope="col" className={`${headCell} w-[11%] pr-6 text-right`}>HS%</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(match => {
              const result = RESULT[match.outcome]
              return (
                <tr key={match.matchId} className="border-b border-card-hover last:border-b-0">
                  <th scope="row" className="py-3.25 pr-3 pl-6 text-left font-medium whitespace-nowrap">
                    {formatDate(match.finishedAt)}
                  </th>
                  <td className="px-3 py-3.25 whitespace-nowrap">
                    <b className={result.className}>{result.word}</b> {match.roundsWon}–{match.roundsLost}
                  </td>
                  {/* Leetify's own rating for this match, only formatted (× 100). */}
                  <td className={`${bodyCell} font-semibold`}>{formatRating(match.leetifyRating)}</td>
                  <td className={bodyCell}>{match.kills}</td>
                  <td className={bodyCell}>{match.deaths}</td>
                  <td className={bodyCell}>{formatCount(match.assists)}</td>
                  <td className={bodyCell}>
                    {match.damagePerRound === null ? NO_VALUE : match.damagePerRound.toFixed(1)}
                  </td>
                  <td className={`${bodyCell} pr-6`}>{formatHeadshots(match)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {!showAll && matches.length > FIRST_ROWS && (
        <button
          type="button"
          onClick={() => {
            setShowAll(true)
            tableRegion.current?.focus()
          }}
          className="mt-4 min-h-11 cursor-pointer rounded-lg border border-border px-4.5 font-semibold hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {buttonText}
        </button>
      )}
    </section>
  )
}
