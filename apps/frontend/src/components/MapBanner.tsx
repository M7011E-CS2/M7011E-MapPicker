import { useQuery } from '@tanstack/react-query'
import { recentMatchesQuery, type Match, type MapStats } from '../api/stats'
import { mapLabel } from '../maps'
import { followLink, pageHref } from '../usePage'

interface MapBannerProps {
  steam64Id: string
  /** The best ranked map: the one we recommend. */
  map: MapStats
}

// The letter is always shown, so the result does not depend on seeing the colour.
// Solid tiles with white letters (at least 6:1), so they stay readable on any scene.
const OUTCOME_TILES: Record<Match['outcome'], { letter: string; word: string; className: string }> = {
  win: { letter: 'W', word: 'Win', className: 'bg-[#1f6b4f]' },
  loss: { letter: 'L', word: 'Loss', className: 'bg-[#7a2f3d]' },
  tie: { letter: 'T', word: 'Tie', className: 'bg-[#3a4152]' },
}

/** The recommendation: "Play Inferno", its win rate, and the latest results on it. */
export function MapBanner({ steam64Id, map }: MapBannerProps) {
  const recent = useQuery(recentMatchesQuery(steam64Id, map.mapName))
  const label = mapLabel(map.mapName)
  const winPercent = Math.round(map.winrate * 100)

  // No box: the text stands directly on the map's scene (MapsPage renders the scene). The space
  // below lets the next panel overlap the bottom of the scene.
  return (
    <section className="mt-8 mb-10 flex flex-col items-start">
      <h1 className="text-[56px] leading-[0.95] font-extrabold tracking-[-0.05em] sm:text-[92px]">Play {label}</h1>
      <p className="mt-4.5 max-w-[42ch] text-[19px] text-[#e3e6ed]">
        Your highest win rate: {winPercent}% over {map.matches} matches.
      </p>

      {/* Hidden while loading or if it fails: the recommendation works without it. */}
      {recent.isSuccess && recent.data.length > 0 && (
        <div className="mt-5.5 flex flex-col gap-2">
          <h2 id="recent-results" className="text-sm font-normal text-[#c3c8d4]">
            Last {recent.data.length} {recent.data.length === 1 ? 'match' : 'matches'} on {label}, newest first
          </h2>
          <ol aria-labelledby="recent-results" className="flex flex-wrap gap-1.5">
            {recent.data.map(match => {
              const tile = OUTCOME_TILES[match.outcome]
              return (
                <li
                  key={match.matchId}
                  className={`w-8 rounded-[7px] text-center text-sm leading-8 font-bold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18)] ${tile.className}`}
                >
                  <span aria-hidden="true">{tile.letter}</span>
                  <span className="sr-only">{tile.word}</span>
                </li>
              )
            })}
          </ol>
        </div>
      )}

      {/* A link styled as a button: it goes to another page, it doesn't do an action. Pink, because
          it is something to click. */}
      <a
        href={pageHref('map', map.mapName)}
        onClick={event => followLink(event, 'map', map.mapName)}
        className="mt-7 rounded-[9px] bg-accent px-5.5 py-3.5 font-bold text-[#1b0610] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_10px_24px_-10px_var(--color-accent)] hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        See your {label} matches
      </a>
    </section>
  )
}
