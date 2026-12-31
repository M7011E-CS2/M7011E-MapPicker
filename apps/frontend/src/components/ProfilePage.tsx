import { useQuery } from '@tanstack/react-query'
import { statsProfileQuery, type StatsProfile } from '../api/stats'
import { formatDate, formatTime } from '../maps'
import { followLink, pageHref } from '../usePage'
import { Avatar } from './Avatar'
import { MapRanks } from './MapRanks'
import { FaceitRank, PremierPlate } from './PlayerRanks'
import { ProgressChart } from './ProgressChart'
import { SkillRatings } from './SkillRatings'

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const primaryButton = `min-h-11 cursor-pointer rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-hover ${focusRing}`
const headingClass = 'text-[44px] leading-[1.05] font-extrabold tracking-tighter break-words'

interface ProfilePageProps {
  steam64Id: string
  /** The Keycloak username. Empty until Keycloak has loaded the profile. */
  username: string
  /** From user-service's GET /me; null = no picture (Avatar shows the initial). */
  avatarUrl: string | null
}

/** "1,284 matches on Leetify, 52% won": Leetify's own totals, only written out. */
function matchSummary(profile: StatsProfile): string {
  const matches = `${profile.totalMatches.toLocaleString('en-US')} ${profile.totalMatches === 1 ? 'match' : 'matches'}`
  return `${matches} on Leetify, ${Math.round(profile.winrate * 100)}% won`
}

/** Leetify's developer guidelines require this wherever their data is shown. */
function LeetifyAttribution({ updatedAt }: { updatedAt: string }) {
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
      . Updated {formatDate(updatedAt)}, {formatTime(updatedAt)}.
    </p>
  )
}

/** Who the player is in numbers: ranks, progress over time, skill ratings and rank per map. */
export function ProfilePage({ steam64Id, username, avatarUrl }: ProfilePageProps) {
  // null = nothing imported yet (stats-service answers 404, see getStatsProfile).
  const profile = useQuery(statsProfileQuery(steam64Id))
  const heading = <h1 className={headingClass}>{username || 'Your profile'}</h1>

  if (profile.isPending) {
    return (
      <>
        {heading}
        <p role="status" className="mt-4 text-muted">
          Loading your profile…
        </p>
      </>
    )
  }

  // Only without data: a failed background refetch keeps the profile that is already on screen.
  if (profile.data === undefined) {
    return (
      <>
        {heading}
        <div role="alert" className="mt-6 flex flex-col items-start gap-4">
          <p className="text-muted">Could not load your profile. Try again in a moment.</p>
          <button type="button" onClick={() => profile.refetch()} className={primaryButton}>
            Try again
          </button>
        </div>
      </>
    )
  }

  // Nothing imported yet: the import button is on the Maps page.
  if (profile.data === null) {
    return (
      <>
        {heading}
        <section className="panel mt-8 flex flex-col items-start gap-3 px-6 py-7 lg:p-10">
          <h2 className="text-2xl font-bold tracking-tight">No Leetify data yet</h2>
          <p className="max-w-[48ch] text-muted">
            Import your matches on the{' '}
            <a
              href={pageHref('maps')}
              onClick={event => followLink(event, 'maps')}
              className={`rounded-sm font-semibold text-text underline decoration-muted underline-offset-4 hover:text-accent-hover ${focusRing}`}
            >
              Maps page
            </a>{' '}
            to see your ranks and ratings here.
          </p>
        </section>
      </>
    )
  }

  const { ranks, skillRatings, updatedAt } = profile.data
  return (
    <>
      <section className="panel flex flex-wrap items-center gap-x-10 gap-y-7 px-6 py-7 lg:px-9 lg:py-8">
        <div className="flex min-w-0 flex-[1_1_380px] items-center gap-5.5">
          <Avatar url={avatarUrl} name={username} className="size-22 text-[34px]" />
          <div className="min-w-0">
            {heading}
            <p className="mt-2 text-text/80">{matchSummary(profile.data)}</p>
          </div>
        </div>
        {/* A rank Leetify didn't send is left out. */}
        {(ranks.premier !== null || ranks.faceit !== null) && (
          <dl className="flex flex-wrap items-center gap-x-9 gap-y-5">
            {ranks.premier !== null && <PremierPlate rating={ranks.premier} size="large" />}
            {ranks.faceit !== null && <FaceitRank level={ranks.faceit} elo={ranks.faceitElo} size="large" />}
          </dl>
        )}
      </section>

      <ProgressChart steam64Id={steam64Id} />

      {/* Side by side when there is room, below each other on small screens. Each section hides
          itself when it has nothing to show; the other then fills the row (flex-grow). */}
      <div className="flex flex-wrap gap-x-10">
        <SkillRatings ratings={skillRatings} />
        <MapRanks steam64Id={steam64Id} competitive={ranks.competitive} />
      </div>

      <LeetifyAttribution updatedAt={updatedAt} />
    </>
  )
}
