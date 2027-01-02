import { useQuery } from '@tanstack/react-query'
import type { ComponentProps, ReactNode } from 'react'
import type { Friend } from '../api/friends'
import { mapStatsQuery, statsProfileQuery } from '../api/stats'
import { mapLabel, rankMaps } from '../maps'
import { Avatar } from './Avatar'
import { MapThumb } from './MapThumb'
import { FaceitRank } from './PlayerRanks'

// A friend's row, and the small parts that every list on the Friends page shares.

const VARIANTS = {
  primary: 'rounded-[9px] bg-accent px-4 text-bg hover:bg-accent-hover',
  secondary:
    'rounded-[9px] bg-[#232938] px-4 shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_4px_10px_-4px_#000] hover:bg-[#2b3244]',
  /** Looks like text: for actions that should not draw attention. */
  quiet: 'rounded-sm px-2 text-muted hover:text-text',
}

interface ActionButtonProps extends ComponentProps<'button'> {
  variant?: keyof typeof VARIANTS
  size?: 'normal' | 'large'
  /** The action is running: clicks do nothing. Not `disabled`, which would lose keyboard focus. */
  busy?: boolean
}

export function ActionButton({
  variant = 'secondary',
  size = 'normal',
  busy = false,
  type = 'button',
  onClick,
  className = '',
  ...rest
}: ActionButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-disabled={busy}
      onClick={busy ? event => event.preventDefault() : onClick}
      className={`flex-none cursor-pointer text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:cursor-default aria-disabled:opacity-60 ${size === 'large' ? 'min-h-12 text-[15px]' : 'min-h-10'} ${VARIANTS[variant]} ${className}`}
    />
  )
}

/** Shown in a panel whose list could not be loaded. The rest of the page still works. */
export function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-muted">{text}</p>
      <ActionButton onClick={onRetry}>Try again</ActionButton>
    </div>
  )
}

// `!`: these replace Avatar's own grey. Dark letters on light colours are easy to read.
const AVATAR_COLOURS = ['bg-[#7fe0b8]!', 'bg-[#7fc8f0]!', 'bg-[#a99be8]!', 'bg-[#ff8a6b]!']

/**
 * The first letter on a colour. friend-service has no pictures.
 * The colour comes from the user ID, so it stays the same when the name changes, and two people with
 * the same name often get different colours.
 */
export function FriendAvatar({ userId, name }: { userId: string; name: string }) {
  const sum = Array.from(userId).reduce((total, character) => total + character.charCodeAt(0), 0)
  return <Avatar url={null} name={name} className={`size-11 text-text ${AVATAR_COLOURS[sum % AVATAR_COLOURS.length]} text-bg!`} />
}

/**
 * The FACEIT level as a ring. Nothing if the player has none, or stats-service did not answer.
 * FaceitRank also writes the level next to the ring. Here that text is for screen readers only.
 */
export function FaceitLevel({ steam64Id }: { steam64Id: string }) {
  const profile = useQuery(statsProfileQuery(steam64Id))
  const level = profile.data?.ranks?.faceit ?? null
  if (level === null) return null
  return (
    <dl className="flex-none [&>div>div]:sr-only">
      <FaceitRank level={level} elo={null} />
    </dl>
  )
}

/** The map with the best win rate. Nothing if no map has enough matches, or the stats did not load. */
function BestMap({ steam64Id }: { steam64Id: string }) {
  const maps = useQuery(mapStatsQuery(steam64Id))
  const best = maps.data ? rankMaps(maps.data).ranked[0] : undefined
  if (!best) return null
  return (
    <div className="mt-1.5 flex items-center gap-2 sm:mt-0">
      <MapThumb mapName={best.mapName} size="small" />
      <dl className="leading-tight">
        <dt className="text-sm text-muted">Best map</dt>
        <dd className="font-semibold">
          {mapLabel(best.mapName)}, {Math.round(best.winrate * 100)}%
        </dd>
      </dl>
    </div>
  )
}

interface FriendRowProps {
  friend: Friend
  /** false while the row asks a question, which then gets the room. */
  showStats: boolean
  /** The button, or the question, on the right. */
  children: ReactNode
}

/** One friend: picture, name, FACEIT level and best map. Below 640 px the best map is under the name. */
export function FriendRow({ friend, showStats, children }: FriendRowProps) {
  return (
    <li className="flex min-h-17.5 flex-wrap items-center gap-x-3.5 border-t border-raised-border py-3 first:border-t-0">
      <FriendAvatar userId={friend.userId} name={friend.displayName} />
      <span className="min-w-0 flex-1 font-semibold break-words">{friend.displayName}</span>
      {showStats && (
        <>
          <div className="hidden sm:block">
            <FaceitLevel steam64Id={friend.steam64Id} />
          </div>
          {/* A fixed width from 640 px, so the levels stand in line when a friend has no best map. */}
          <div className="order-last basis-full pl-14 sm:order-none sm:w-45 sm:basis-auto sm:pl-0">
            <BestMap steam64Id={friend.steam64Id} />
          </div>
        </>
      )}
      {children}
    </li>
  )
}
