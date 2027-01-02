import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { friendRequestsQuery } from '../api/friends'
import keycloak from '../keycloak'
import { isPlainLeftClick, pageHref, type Page } from '../usePage'
import { Avatar } from './Avatar'
import { PlayerRanks } from './PlayerRanks'

interface AppHeaderProps {
  page: Page
  onNavigate: (page: Page) => void
  username: string
  avatarUrl: string | null
  /** Without a display name the user can't have friend requests, so we don't ask for them. */
  hasDisplayName: boolean
}

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Top bar: app name, the main pages, and an account menu (Your profile, Settings, Log out). */
export function AppHeader({ page, onNavigate, username, avatarUrl, hasDisplayName }: AppHeaderProps) {
  // If friend-service is down there is no data, so no number: the header looks as usual.
  const requests = useQuery({ ...friendRequestsQuery(), enabled: hasDisplayName })
  const receivedCount = (hasDisplayName && requests.data?.received.length) || 0
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null) // the button and the menu together
  const buttonRef = useRef<HTMLButtonElement>(null)

  // While the menu is open: Escape closes it and gives focus back to the button,
  // and a click anywhere outside the button and menu closes it.
  useEffect(() => {
    if (!menuOpen) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        buttonRef.current?.focus()
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [menuOpen])

  // A real <a href>, so new tab and refresh work. A plain left click stays in the app.
  const handleLinkClick = (event: MouseEvent, target: Page) => {
    setMenuOpen(false)
    if (!isPlainLeftClick(event)) return
    event.preventDefault()
    onNavigate(target)
  }

  const navLinkClass = (target: Page) =>
    `flex items-center gap-1.75 rounded-sm border-b-2 px-3 pt-2 pb-3 sm:pt-5 sm:pb-4.5 ${focusRing} ${
      page === target
        ? 'border-accent font-semibold text-text'
        : // Lighter than text-muted: the header is see-through, with a scene behind it.
          'border-transparent font-medium text-[#c9ced9] hover:text-text'
    }`

  return (
    // See-through, so a map's scene shows behind it. relative z-20: the header and its account
    // menu lie above the panels.
    <header className="relative z-20 border-b border-white/8 bg-[rgb(11_13_18/0.66)]">
      <div className="mx-auto flex min-h-16 max-w-280 flex-wrap items-center gap-x-8 px-4 pt-1.5 sm:px-6 sm:pt-0">
        <a
          href={pageHref('maps')}
          onClick={event => handleLinkClick(event, 'maps')}
          className={`rounded-sm text-lg font-extrabold tracking-tight ${focusRing}`}
        >
          MapPick
        </a>

        {/* Below 640 px the links don't fit next to the name and the picture: they get their own row.
            -mx-3 puts the first link's text in line with the name above it. */}
        <nav aria-label="Main" className="order-last -mx-3 flex basis-full gap-1 sm:order-none sm:mx-0 sm:basis-auto">
          <a
            href={pageHref('maps')}
            onClick={event => handleLinkClick(event, 'maps')}
            aria-current={page === 'maps' ? 'page' : undefined}
            className={navLinkClass('maps')}
          >
            Maps
          </a>
          <a
            href={pageHref('matches')}
            onClick={event => handleLinkClick(event, 'matches')}
            aria-current={page === 'matches' ? 'page' : undefined}
            className={navLinkClass('matches')}
          >
            Matches
          </a>
          <a
            href={pageHref('friends')}
            onClick={event => handleLinkClick(event, 'friends')}
            aria-current={page === 'friends' ? 'page' : undefined}
            className={navLinkClass('friends')}
          >
            Friends
            {receivedCount > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-bold text-bg">
                <span aria-hidden="true">{receivedCount}</span>
                <span className="sr-only">
                  {receivedCount === 1 ? '1 friend request' : `${receivedCount} friend requests`}
                </span>
              </span>
            )}
          </a>
        </nav>

        {/* Right side: the ranks (wide screens only) and the account button. */}
        <div className="ml-auto flex items-center gap-6">
          <PlayerRanks placement="header" />

          <div ref={menuRef} className="relative">
            <button
              ref={buttonRef}
              type="button"
              aria-label="Account menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? 'account-menu' : undefined}
              onClick={() => setMenuOpen(open => !open)}
              // The ring keeps the button visible when Avatar shows its fallback letter, whose background
              // is the same colour as the header.
              className={`block cursor-pointer rounded-full ring-1 ring-muted/60 hover:ring-muted ${focusRing}`}
            >
              <Avatar url={avatarUrl} name={username} className="size-11" />
            </button>

            {menuOpen && (
              <div
                id="account-menu"
                className="absolute top-13.5 right-0 z-10 w-55 rounded-xl border border-border bg-card-hover p-2 shadow-xl shadow-black/50"
              >
                <p className="px-3 pt-2 pb-2.5 font-bold break-words">{username}</p>
                {/* Below 640 px the header bar has no room for the ranks, so they are shown here. */}
                <PlayerRanks placement="menu" />
                <a
                  href={pageHref('profile')}
                  onClick={event => handleLinkClick(event, 'profile')}
                  aria-current={page === 'profile' ? 'page' : undefined}
                  className={`block rounded-lg px-3 py-2.75 font-medium hover:bg-card ${focusRing}`}
                >
                  Your profile
                </a>
                <a
                  href={pageHref('settings')}
                  onClick={event => handleLinkClick(event, 'settings')}
                  aria-current={page === 'settings' ? 'page' : undefined}
                  className={`block rounded-lg px-3 py-2.75 font-medium hover:bg-card ${focusRing}`}
                >
                  Settings
                </a>
                <div className="mt-2 border-t border-border pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      keycloak.logout()
                    }}
                    className={`block w-full cursor-pointer rounded-lg px-3 py-2.75 text-left font-medium hover:bg-card ${focusRing}`}
                  >
                    Log out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
