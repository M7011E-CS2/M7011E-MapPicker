import { useQuery } from '@tanstack/react-query'
import { mapMatchesQuery, mapStatsQuery, type MapStats } from '../api/stats'
import { NO_VALUE, formatDate, formatRating, mapLabel, overallStats } from '../maps'
import { followLink, pageHref } from '../usePage'
import { MapArt } from './MapArt'
import { MapFormChart } from './MapFormChart'
import { MapMatchTable } from './MapMatchTable'

interface MapDetailPageProps {
  steam64Id: string
  /** From the URL (`?map=`), so user input: only used after it is found in the player's own maps. */
  mapName: string
}

/** Matches in the form chart. */
const FORM_MATCHES = 20

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const primaryButton = `min-h-11 cursor-pointer rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-hover ${focusRing}`

function formatPercent(value: number | null): string {
  return value === null ? NO_VALUE : `${Math.round(value * 100)}%`
}

function formatKd(kills: number, deaths: number): string {
  return deaths === 0 ? NO_VALUE : (kills / deaths).toFixed(2)
}

function formatAdr(value: number | null): string {
  return value === null ? NO_VALUE : value.toFixed(1)
}

function AllMapsLink() {
  return (
    <a
      href={pageHref('maps')}
      onClick={event => followLink(event, 'maps')}
      className={`inline-block rounded-sm py-2.5 font-semibold text-text/80 hover:text-text ${focusRing}`}
    >
      <span aria-hidden="true">‹ </span>All maps
    </a>
  )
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

/** One of the five numbers: this map's value, and the same number over all maps under it. */
function StatItem({ term, value, overall }: { term: string; value: string; overall: string }) {
  return (
    <div>
      <dt className="text-muted">{term}</dt>
      <dd className="mt-0.5 text-[34px] leading-tight font-extrabold tracking-tight">{value}</dd>
      {/* Hidden when there is nothing to compare with. */}
      {overall !== NO_VALUE && <dd className="mt-1 text-sm text-muted">{overall} on all maps</dd>}
    </div>
  )
}

/** The five numbers for one map, compared with all maps, plus the multi-kill rounds. */
function MapNumbers({ map, allMaps }: { map: MapStats; allMaps: MapStats[] }) {
  const overall = overallStats(allMaps)
  return (
    <>
      {/* Two per row on a phone, as many as fit from sm up. */}
      <dl className="mt-5 grid grid-cols-2 gap-x-8 gap-y-6 rounded-xl bg-elevated px-7 py-6 sm:grid-cols-[repeat(auto-fit,minmax(120px,1fr))]">
        <StatItem term="Win rate" value={formatPercent(map.winrate)} overall={formatPercent(overall.winrate)} />
        <StatItem
          term="Leetify Rating"
          value={formatRating(map.averageLeetifyRating)}
          overall={formatRating(overall.averageLeetifyRating)}
        />
        <StatItem
          term="K/D"
          value={formatKd(map.kills, map.deaths)}
          overall={overall.kd === null ? NO_VALUE : overall.kd.toFixed(2)}
        />
        <StatItem
          term="Damage per round"
          value={formatAdr(map.averageDamagePerRound)}
          overall={formatAdr(overall.averageDamagePerRound)}
        />
        <StatItem
          term="Headshot kills"
          value={formatPercent(map.headshotPercentage)}
          overall={formatPercent(overall.headshotPercentage)}
        />
      </dl>
      <p className="mt-4 text-text/80">
        Rounds with 3 kills: <b>{map.multi3k}</b>. With 4 kills: <b>{map.multi4k}</b>. With 5 kills:{' '}
        <b>{map.multi5k}</b>.
      </p>
      <p className="mt-1.5 text-sm text-muted">
        The average Leetify Rating is calculated by MapPick from your match ratings.
      </p>
    </>
  )
}

/** Everything about one map: totals, the last 20 matches as a chart, and every match. */
export function MapDetailPage({ steam64Id, mapName }: MapDetailPageProps) {
  const maps = useQuery(mapStatsQuery(steam64Id))
  // Check the URL value against the player's own maps before using it for anything.
  const map = maps.data?.find(candidate => candidate.mapName === mapName)
  // One request feeds both the chart and the table. Only for a map the player really has.
  const matches = useQuery({ ...mapMatchesQuery(steam64Id, mapName), enabled: map !== undefined })

  if (maps.isPending) {
    return (
      <>
        <h1 className="sr-only">Map details</h1>
        <p role="status" className="text-muted">
          Loading…
        </p>
      </>
    )
  }

  // Only without data: a failed background refetch keeps what is already on screen.
  if (maps.data === undefined) {
    return (
      <div role="alert" className="flex flex-col items-start gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight">Could not load this map</h1>
        <p className="text-muted">Try again in a moment.</p>
        <button type="button" onClick={() => maps.refetch()} className={primaryButton}>
          Try again
        </button>
      </div>
    )
  }

  // A made-up or old link: the map is not in the player's own list.
  if (map === undefined) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight">You have no matches on this map</h1>
        <AllMapsLink />
      </div>
    )
  }

  const label = mapLabel(map.mapName)
  // The API sends newest first; the chart wants the last 20, oldest first.
  const formMatches = matches.data ? matches.data.slice(0, FORM_MATCHES).reverse() : []

  return (
    <>
      <div className="-mt-4 mb-2">
        <AllMapsLink />
      </div>

      <section className="flex flex-wrap overflow-hidden rounded-2xl bg-card">
        <div className="flex basis-full flex-col justify-center gap-3 px-6 py-7 lg:flex-1 lg:basis-110 lg:px-10 lg:py-9">
          <h1 className="text-[44px] leading-[1.02] font-extrabold tracking-tighter lg:text-6xl">{label}</h1>
          <p className="text-lg text-text/80">
            {map.wins} won, {map.losses} lost and {map.ties} tied in {map.matches} matches.
          </p>
          <p className="text-muted">Last played {formatDate(map.lastPlayedAt)}</p>
        </div>
        {/* At least 380 × 300 from lg (taller with the text), so the roof and sun are not cropped; full width and 200 px high below. */}
        <div className="relative h-50 shrink-0 basis-full lg:h-auto lg:min-h-75 lg:basis-95 lg:self-stretch">
          <MapArt mapName={map.mapName} className="absolute inset-0 h-full w-full" />
        </div>
      </section>

      <MapNumbers map={map} allMaps={maps.data} />

      {/* Only the matches failed: keep everything above, show the problem here. */}
      {/* Error and loading only when no matches are loaded yet: a failed background refetch
          keeps the chart and table that are already on screen. */}
      {matches.isPending && (
        <p role="status" className="mt-11 text-muted">
          Loading your matches…
        </p>
      )}
      {matches.isError && matches.data === undefined && (
        <div role="alert" className="mt-11 flex flex-col items-start gap-4">
          <p className="text-muted">Could not load your matches on {label}.</p>
          <button type="button" onClick={() => matches.refetch()} className={primaryButton}>
            Try again
          </button>
        </div>
      )}
      {matches.data !== undefined && matches.data.length > 0 && (
        <div className="mt-11 flex flex-col gap-11">
          <section>
            <h2 className="mb-3.5 text-2xl font-bold tracking-tight">
              {formMatches.length === 1 ? 'Your last match' : `Your last ${formMatches.length} matches`}
            </h2>
            <MapFormChart matches={formMatches} average={map.averageLeetifyRating} label={label} />
          </section>
          <MapMatchTable matches={matches.data} totalMatches={map.matches} label={label} />
        </div>
      )}

      <LeetifyAttribution />
    </>
  )
}
