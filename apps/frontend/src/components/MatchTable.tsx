import type { RefObject } from 'react'
import type { Match } from '../api/stats'
import {
  MATCH_RESULT,
  formatCount,
  formatDataSource,
  formatDate,
  formatMatchAdr,
  formatMatchHeadshots,
  formatRating,
  formatTime,
  mapLabel,
} from '../maps'
import { followLink, pageHref } from '../usePage'
import { MapThumb } from './MapThumb'

interface MatchTableProps {
  /** The loaded matches, newest first. */
  matches: Match[]
  /** The focusable scroll box, so the page can move focus here (e.g. when the button disappears). */
  regionRef: RefObject<HTMLDivElement | null>
}

// whitespace-nowrap: dates and headers stay on one line; the table scrolls sideways when narrow.
const headCell = 'px-3 py-3.5 text-sm font-medium whitespace-nowrap text-muted'
const bodyCell = 'px-3 py-3.25 text-right whitespace-nowrap'
// Same look as the map links in MapTable.
const mapLinkClass =
  'rounded-sm underline decoration-[#565e72] underline-offset-[5px] hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Every loaded match on all maps, newest first. Each rating is Leetify's own, only formatted. */
export function MatchTable({ matches, regionRef }: MatchTableProps) {
  return (
    <div
      ref={regionRef}
      role="region"
      aria-label="All matches"
      tabIndex={0}
      className="panel overflow-x-auto focus-visible:outline-2 focus-visible:outline-accent"
    >
      <table className="w-full min-w-240 text-base tabular-nums">
        <thead>
          <tr className="border-b border-raised-border">
            <th scope="col" className={`${headCell} w-[17%] pl-6 text-left`}>Date</th>
            <th scope="col" className={`${headCell} w-[13%] text-left`}>Map</th>
            <th scope="col" className={`${headCell} w-[15%] text-left`}>Result</th>
            <th scope="col" className={`${headCell} w-[13%] text-right`}>Leetify Rating</th>
            <th scope="col" className={`${headCell} w-[13%] text-right`}>K / D / A</th>
            <th scope="col" className={`${headCell} w-[8%] text-right`}>ADR</th>
            <th scope="col" className={`${headCell} w-[8%] text-right`}>HS%</th>
            <th scope="col" className={`${headCell} w-[13%] pl-6 text-left`}>Played on</th>
          </tr>
        </thead>
        <tbody>
          {matches.map(match => {
            const result = MATCH_RESULT[match.outcome]
            return (
              <tr key={match.matchId} className="border-b border-raised-border last:border-b-0 hover:bg-white/3">
                <th scope="row" className="py-3.25 pr-3 pl-6 text-left font-medium whitespace-nowrap">
                  {formatDate(match.finishedAt)}{' '}
                  <span className="font-normal text-muted">{formatTime(match.finishedAt)}</span>
                </th>
                <td className="px-3 py-3.25 font-bold whitespace-nowrap">
                  {/* The map's small picture before its name. Decorative: the name is the link. */}
                  <span className="flex items-center gap-3">
                    <MapThumb mapName={match.mapName} size="small" />
                    <a
                      href={pageHref('map', match.mapName)}
                      onClick={event => followLink(event, 'map', match.mapName)}
                      className={mapLinkClass}
                    >
                      {mapLabel(match.mapName)}
                    </a>
                  </span>
                </td>
                <td className="px-3 py-3.25 whitespace-nowrap">
                  <b className={result.className}>{result.word}</b> {match.roundsWon}–{match.roundsLost}
                </td>
                <td className={`${bodyCell} font-semibold`}>{formatRating(match.leetifyRating)}</td>
                <td className={bodyCell}>
                  {match.kills} / {match.deaths} / {formatCount(match.assists)}
                </td>
                <td className={bodyCell}>{formatMatchAdr(match)}</td>
                <td className={bodyCell}>{formatMatchHeadshots(match)}</td>
                <td className="py-3.25 pr-6 pl-6 whitespace-nowrap text-muted">{formatDataSource(match.dataSource)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
