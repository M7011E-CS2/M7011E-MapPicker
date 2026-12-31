import { useQuery } from '@tanstack/react-query'
import { mapStatsQuery, type CompetitiveRank } from '../api/stats'
import { mapLabel, mapRanksHighestFirst } from '../maps'
import { followLink, pageHref } from '../usePage'
import { MapThumb } from './MapThumb'

const mapLinkClass =
  'rounded-sm underline decoration-[#565e72] underline-offset-[5px] hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

interface MapRanksProps {
  steam64Id: string
  /** ranks.competitive from the profile: Leetify's skill group per map. */
  competitive: CompetitiveRank[]
}

/** "Rank per map": each map's Competitive skill group, highest first. Hidden if none is known. */
export function MapRanks({ steam64Id, competitive }: MapRanksProps) {
  // Only to know which maps have imported matches: a map's details page would be empty for the
  // others, so they get no link. Loading or failed = no links yet, the ranks still show.
  const maps = useQuery(mapStatsQuery(steam64Id))
  const mapsWithMatches = new Set((maps.data ?? []).filter(map => map.matches > 0).map(map => map.mapName))

  const ranks = mapRanksHighestFirst(competitive)
  if (ranks.length === 0) {
    return null
  }

  return (
    <section className="min-w-0 flex-[1_1_360px]">
      <h2 className="mt-11 mb-3.5 text-2xl font-bold tracking-tight">Rank per map</h2>
      <dl className="panel px-7 py-2">
        {ranks.map(({ mapName, name }, index) => (
          <div
            key={mapName}
            className={`flex items-center justify-between gap-4 py-3 ${index > 0 ? 'border-t border-raised-border' : ''}`}
          >
            <dt className="flex items-center gap-3 font-bold">
              <MapThumb mapName={mapName} size="small" />
              {mapsWithMatches.has(mapName) ? (
                <a
                  href={pageHref('map', mapName)}
                  onClick={event => followLink(event, 'map', mapName)}
                  className={mapLinkClass}
                >
                  {mapLabel(mapName)}
                </a>
              ) : (
                mapLabel(mapName)
              )}
            </dt>
            <dd className="text-right text-text/80">{name}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
