import { Fragment, type ReactNode } from 'react'
import type { MapStats } from '../api/stats'
import { MIN_MATCHES, NO_VALUE, formatRating, mapLabel } from '../maps'
import { mapTheme } from '../mapThemes'
import { followLink, pageHref } from '../usePage'
import { MapThumb } from './MapThumb'

interface MapTableProps {
  /** Ranked maps, best first (from rankMaps). */
  ranked: MapStats[]
  /** Maps with too few matches to rank. */
  unranked: MapStats[]
  /** Shown next to the heading (import time and the "Import again" button). */
  actions: ReactNode
}

/** Kills / deaths from the raw counts. No value with 0 deaths (can't divide by 0). */
function formatKd(map: MapStats): string {
  return map.deaths === 0 ? NO_VALUE : (map.kills / map.deaths).toFixed(2)
}

function formatAdr(map: MapStats): string {
  return map.averageDamagePerRound === null ? NO_VALUE : map.averageDamagePerRound.toFixed(1)
}

/** headshotPercentage is 0–1. */
function formatHeadshots(map: MapStats): string {
  return map.headshotPercentage === null ? NO_VALUE : `${Math.round(map.headshotPercentage * 100)}%`
}

// whitespace-nowrap: headers stay on one line; the table scrolls sideways when narrow.
const headCell = 'px-3 py-3.5 text-sm font-medium whitespace-nowrap text-muted'
const mapLinkClass =
  'rounded-sm underline decoration-[#565e72] underline-offset-[5px] hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** A map name that opens the map's details page (a real link, so new tab works). */
function MapLink({ mapName }: { mapName: string }) {
  return (
    <a href={pageHref('map', mapName)} onClick={event => followLink(event, 'map', mapName)} className={mapLinkClass}>
      {mapLabel(mapName)}
    </a>
  )
}

/** In the table: the map's picture and its name, both inside one link. */
function MapLinkWithThumb({ mapName }: { mapName: string }) {
  return (
    <a
      href={pageHref('map', mapName)}
      onClick={event => followLink(event, 'map', mapName)}
      className="group flex items-center gap-4 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <MapThumb mapName={mapName} />
      <span className="underline decoration-[#565e72] underline-offset-[5px] group-hover:decoration-current">
        {mapLabel(mapName)}
      </span>
    </a>
  )
}
const bodyCell = 'px-3 py-3 text-right'

/** Every ranked map with its win rate and stats, best first. */
export function MapTable({ ranked, unranked, actions }: MapTableProps) {
  return (
    <section>
      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="maps-table-heading" className="text-2xl font-bold tracking-tight">
          Your maps by win rate
        </h2>
        {actions}
      </div>

      {/* Scrolls sideways inside its own box on a phone. Focusable, so it can scroll by keyboard. */}
      <div
        role="region"
        aria-labelledby="maps-table-heading"
        tabIndex={0}
        className="panel overflow-x-auto focus-visible:outline-2 focus-visible:outline-accent"
      >
        <table className="w-full min-w-215 text-base tabular-nums">
          <thead>
            <tr className="border-b border-raised-border">
              <th scope="col" className={`${headCell} w-[24%] pl-5 text-left`}>Map</th>
              <th scope="col" className={`${headCell} w-[22%] text-left`}>Win rate</th>
              <th scope="col" className={`${headCell} w-[15%] text-right`}>Won, lost, tied</th>
              <th scope="col" className={`${headCell} w-[12%] text-right`}>Leetify Rating</th>
              <th scope="col" className={`${headCell} w-[9%] text-right`}>K/D</th>
              <th scope="col" className={`${headCell} w-[9%] text-right`}>ADR</th>
              <th scope="col" className={`${headCell} w-[9%] pr-6 text-right`}>HS%</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map(map => {
              const winPercent = Math.round(map.winrate * 100)
              return (
                <tr key={map.mapName} className="border-b border-raised-border last:border-b-0 hover:bg-white/3">
                  <th scope="row" className="py-3 pr-3 pl-5 text-left font-bold">
                    <MapLinkWithThumb mapName={map.mapName} />
                  </th>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3.5">
                      <b className="w-10">{winPercent}%</b>
                      {/* A sunken track with a bar in the map's own colour. The number says it all. */}
                      <span aria-hidden="true" className="well h-2.5 flex-1">
                        <span
                          className="block h-2.5 rounded-[5px] shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]"
                          style={{ width: `${winPercent}%`, backgroundColor: mapTheme(map.mapName).accent }}
                        />
                      </span>
                    </div>
                  </td>
                  <td className={bodyCell}>
                    {map.wins}–{map.losses}–{map.ties}
                  </td>
                  {/* Calculated by MapPick from the match ratings (see the note under the page). */}
                  <td className={bodyCell}>{formatRating(map.averageLeetifyRating)}</td>
                  <td className={bodyCell}>{formatKd(map)}</td>
                  <td className={bodyCell}>{formatAdr(map)}</td>
                  <td className={`${bodyCell} pr-6`}>{formatHeadshots(map)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {unranked.length > 0 && (
        <p className="mt-4.5 text-muted">
          Not ranked yet, a map needs {MIN_MATCHES} matches:{' '}
          {unranked.map((map, index) => (
            <Fragment key={map.mapName}>
              {index > 0 && ', '}
              <MapLink mapName={map.mapName} /> ({map.matches})
            </Fragment>
          ))}
          .
        </p>
      )}
    </section>
  )
}
