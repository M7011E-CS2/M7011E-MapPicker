import { useQuery } from '@tanstack/react-query'
import { statsProfileQuery } from '../api/stats'
import { meQuery } from '../api/users'

// The player's CS2 Premier rating and FACEIT level and Elo, as Leetify reports them.
// Drawn with our own shapes and colours: no Valve or FACEIT badges, logos or rank images.

/** Colours for one Premier tier: dark background, light text (at least 4.5:1 on it). */
interface PremierTier {
  /** The lowest rating in this tier. */
  start: number
  name: string
  background: string
  label: string
  number: string
  bar: string
  track: string
}

/** Each tier is 5,000 rating wide; the last one (30,000+) has no end. Lowest first. */
const TIER_WIDTH = 5000
const PREMIER_TIERS: PremierTier[] = [
  { start: 0, name: 'grey', background: '#23262d', label: '#c3c8d4', number: '#e6e8ee', bar: '#9aa1b0', track: '#3a3f4a' },
  { start: 5000, name: 'light blue', background: '#142f3d', label: '#a9dcf2', number: '#c4ebff', bar: '#6cc8f0', track: '#24495c' },
  { start: 10000, name: 'blue', background: '#16264a', label: '#b0c6f2', number: '#c8d9ff', bar: '#5b8cf5', track: '#2a3f6e' },
  { start: 15000, name: 'purple', background: '#2b1c45', label: '#cdb4ee', number: '#dcc0ff', bar: '#b57bff', track: '#46306b' },
  { start: 20000, name: 'pink', background: '#3d1530', label: '#f2b3da', number: '#ffc6e8', bar: '#f06bbd', track: '#5e2550' },
  { start: 25000, name: 'red', background: '#401818', label: '#f5b5b5', number: '#ffc9c9', bar: '#f05a5a', track: '#632a2a' },
  { start: 30000, name: 'gold', background: '#3a2c0e', label: '#f0d9a0', number: '#ffe7a8', bar: '#f2c14e', track: '#5c4718' },
]

/**
 * The tier a rating is in, and how far it is to the next tier (0–1).
 * progress = (rating - tier start) / 5,000. The last tier has no next one, so it is always full.
 * Pure: no React, so it can be checked on its own.
 */
function premierTier(rating: number): { tier: PremierTier; progress: number } {
  // The last tier whose start the rating has reached (below 0 counts as the first tier).
  let index = 0
  for (let i = 0; i < PREMIER_TIERS.length; i++) {
    if (rating >= PREMIER_TIERS[i].start) index = i
  }
  const tier = PREMIER_TIERS[index]
  if (index === PREMIER_TIERS.length - 1) {
    return { tier, progress: 1 }
  }
  const progress = (rating - tier.start) / TIER_WIDTH
  return { tier, progress: Math.min(1, Math.max(0, progress)) }
}

/** FACEIT levels go from 1 to 10; the ring around the level fills that far. */
const FACEIT_MAX_LEVEL = 10
/**
 * The colour FACEIT gives each level: 1 white, 2–3 green, 4–7 yellow, 8–9 orange, 10 red.
 * Pure: no React, so it can be checked on its own.
 */
function faceitLevelColour(level: number): string {
  if (level >= 10) return '#fe1f00'
  if (level >= 8) return '#ff6309'
  if (level >= 4) return '#ffc800'
  if (level >= 2) return '#1ce400'
  return '#eeeeee'
}
const FACEIT_RING_TRACK = '#3a4152'

// en-US: always "17,240", the way these ratings are usually written.
const formatRank = (value: number) => value.toLocaleString('en-US')

function PremierPlate({ rating }: { rating: number }) {
  const { tier, progress } = premierTier(rating)
  return (
    <div
      className="relative min-w-21 overflow-hidden rounded-lg px-3 pt-1.25 pb-2 leading-tight"
      style={{ backgroundColor: tier.background }}
    >
      <dt className="text-xs" style={{ color: tier.label }}>
        Premier
      </dt>
      <dd className="text-lg font-extrabold tracking-tight tabular-nums" style={{ color: tier.number }}>
        {formatRank(rating)}
      </dd>
      {/* Progress to the next tier, along the bottom edge. Decoration: the number says it all. */}
      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1" style={{ backgroundColor: tier.track }}>
        <span className="block h-full" style={{ width: `${progress * 100}%`, backgroundColor: tier.bar }} />
      </span>
    </div>
  )
}

/** A ring with the level in it, then the Elo. The ring is decoration, so the level is also in the text. */
function FaceitRank({ level, elo }: { level: number; elo: number | null }) {
  const filled = Math.min(FACEIT_MAX_LEVEL, Math.max(0, level))
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 36 36" className="size-8 flex-none" aria-hidden="true">
        <circle cx="18" cy="18" r="15" fill="none" stroke={FACEIT_RING_TRACK} strokeWidth="3" />
        {/* pathLength 10: the dash is simply `level` long out of 10. Starts at the top. */}
        <circle
          cx="18"
          cy="18"
          r="15"
          fill="none"
          stroke={faceitLevelColour(level)}
          strokeWidth="3"
          pathLength={FACEIT_MAX_LEVEL}
          strokeDasharray={`${filled} ${FACEIT_MAX_LEVEL}`}
          transform="rotate(-90 18 18)"
        />
        <text x="18" y="23" textAnchor="middle" fontSize="14" fontWeight="700" fill="currentColor">
          {level}
        </text>
      </svg>
      <div className="leading-tight">
        <dt className="text-xs text-muted">FACEIT</dt>
        <dd className="font-bold tabular-nums">
          {elo === null ? (
            `Level ${level}`
          ) : (
            <>
              <span className="sr-only">Level {level}, Elo </span>
              {formatRank(elo)}
            </>
          )}
        </dd>
      </div>
    </div>
  )
}

interface PlayerRanksProps {
  /**
   * header: in the header bar, shown from 640 px wide (Tailwind `sm`).
   * menu: in the account menu, shown only below 640 px, where the header bar has no room.
   */
  placement: 'header' | 'menu'
}

const placementClass: Record<PlayerRanksProps['placement'], string> = {
  header: 'hidden items-center gap-4 sm:flex',
  menu: 'flex flex-wrap items-center gap-3.5 border-b border-border px-3 pt-1 pb-3 sm:hidden',
}

/** Premier rating and FACEIT rank from the imported Leetify profile. Nothing if neither is known. */
export function PlayerRanks({ placement }: PlayerRanksProps) {
  // Read the logged-in user from the cache only (enabled: false never fetches): App has already
  // loaded it, and a fetch here could create the user again while the account is being deleted.
  const me = useQuery({ ...meQuery(), enabled: false })
  const steam64Id = me.data?.steam64Id ?? null
  const profile = useQuery({ ...statsProfileQuery(steam64Id ?? ''), enabled: steam64Id !== null })

  // null profile = nothing imported yet. `?.` also covers an older stats-service without ranks.
  const premier = profile.data?.ranks?.premier ?? null
  const faceit = profile.data?.ranks?.faceit ?? null
  const faceitElo = profile.data?.ranks?.faceitElo ?? null
  if (premier === null && faceit === null) {
    return null
  }

  // A description list: each rank is a name (dt) and its value (dd).
  return (
    <dl className={placementClass[placement]}>
      {premier !== null && <PremierPlate rating={premier} />}
      {faceit !== null && <FaceitRank level={faceit} elo={faceitElo} />}
    </dl>
  )
}
