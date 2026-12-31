import { useQuery } from '@tanstack/react-query'
import { recentMatchesQuery, type Match, type MapStats } from '../api/stats'
import { mapLabel } from '../maps'
import { followLink, pageHref } from '../usePage'
import { MapArt } from './MapArt'

interface MapBannerProps {
  steam64Id: string
  /** The best ranked map: the one we recommend. */
  map: MapStats
}

// The letter is always shown, so the result does not depend on seeing the colour.
const OUTCOME_TILES: Record<Match['outcome'], { letter: string; word: string; className: string }> = {
  win: { letter: 'W', word: 'Win', className: 'bg-success/20 text-success' },
  loss: { letter: 'L', word: 'Loss', className: 'bg-danger/20 text-danger' },
  tie: { letter: 'T', word: 'Tie', className: 'bg-border text-muted' },
}

/** The recommendation: "Play Inferno", its win rate, and the latest results on it. */
export function MapBanner({ steam64Id, map }: MapBannerProps) {
  const recent = useQuery(recentMatchesQuery(steam64Id, map.mapName))
  const label = mapLabel(map.mapName)
  const winPercent = Math.round(map.winrate * 100)

  return (
    <section className="flex flex-wrap overflow-hidden rounded-2xl bg-card">
      <div className="flex basis-full flex-col items-start justify-center gap-4.5 px-6 py-7 lg:flex-1 lg:basis-110 lg:p-10">
        <h1 className="text-[44px] leading-[1.02] font-extrabold tracking-tighter lg:text-6xl">Play {label}</h1>
        <p className="max-w-[42ch] text-lg text-text/80">
          Your highest win rate: {winPercent}% over {map.matches} matches.
        </p>

        {/* Hidden while loading or if it fails: the recommendation works without it. */}
        {recent.isSuccess && recent.data.length > 0 && (
          <div className="mt-1.5 flex flex-col gap-2">
            <h2 id="recent-results" className="text-sm font-normal text-muted">
              Last {recent.data.length} {recent.data.length === 1 ? 'match' : 'matches'} on {label}, newest first
            </h2>
            <ol aria-labelledby="recent-results" className="flex flex-wrap gap-1.5">
              {recent.data.map(match => {
                const tile = OUTCOME_TILES[match.outcome]
                return (
                  <li
                    key={match.matchId}
                    className={`w-7.5 rounded-md text-center text-[13px] leading-7.5 font-bold ${tile.className}`}
                  >
                    <span aria-hidden="true">{tile.letter}</span>
                    <span className="sr-only">{tile.word}</span>
                  </li>
                )
              })}
            </ol>
          </div>
        )}

        {/* A link styled as a button: it goes to another page, it doesn't do an action. */}
        <a
          href={pageHref('map', map.mapName)}
          onClick={event => followLink(event, 'map', map.mapName)}
          className="mt-1 rounded-lg bg-accent px-5 py-3 font-bold text-bg hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          See your {label} matches
        </a>
      </div>

      {/* Right of the text on wide screens, as tall as the banner (at least 300 px); full width
          and 260 px high under it on a phone. The SVG fills this box. */}
      <div className="relative h-65 shrink-0 basis-full lg:h-auto lg:min-h-75 lg:basis-95 lg:self-stretch">
        <MapArt mapName={map.mapName} className="absolute inset-0 h-full w-full" />
      </div>
    </section>
  )
}
