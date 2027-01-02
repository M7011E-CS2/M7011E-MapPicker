import { useEffect, useState, type MouseEvent } from 'react'

// The current page lives in the query string: `/` is Maps, `/?page=matches` (all matches),
// `/?page=demos` (uploaded demos), `/?page=friends`, `/?page=settings`, `/?page=profile`, and one
// map's details are `/?page=map&map=de_inferno`.
// A friend link also has a friend code: `/?page=friends&friend=7K4Q-92XD` (read by AddFriend).
// Never name a parameter `code`: that is the name of Keycloak's login code, and Keycloak refuses to
// send someone who logs in back to an address that has it.
// - Not paths like /matches: production nginx uses its default config, so refreshing such a
//   path would give 404.
// - Not hashes: Keycloak returns its login data in the URL hash, and DemosPanel uses hash
//   links to jump to a match.

export type Page = 'maps' | 'matches' | 'demos' | 'friends' | 'settings' | 'profile' | 'map'

interface PageLocation {
  page: Page
  /** Only for page 'map': the map name from the URL. User input: check it before using it. */
  map: string | null
}

/** Reads the page from the current URL. Anything unknown (or a map page without a map) shows Maps. */
function readLocation(): PageLocation {
  const params = new URLSearchParams(window.location.search)
  const page = params.get('page')
  const map = params.get('map')
  if (page === 'map' && map) {
    return { page: 'map', map }
  }
  if (page === 'matches' || page === 'demos' || page === 'friends' || page === 'settings' || page === 'profile') {
    return { page, map: null }
  }
  return { page: 'maps', map: null }
}

/** The URL of a page, for `<a href>`, so "open in new tab" and refresh both work. */
export function pageHref(page: Page, map?: string): string {
  if (page === 'maps') {
    return '/'
  }
  if (page === 'map' && map) {
    // URLSearchParams encodes the map name, so any value is safe in the URL.
    return `/?${new URLSearchParams({ page: 'map', map })}`
  }
  return `/?page=${page}`
}

/**
 * True for a plain left click. Ctrl/Cmd/Shift/Alt clicks and middle clicks are left to the
 * browser, so opening a link in a new tab or window still works.
 */
export function isPlainLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/**
 * Goes to another page: adds a history entry, tells usePage, and starts at the top.
 * Usable from any component, so links deep in the tree need no navigate prop.
 * usePage listens to `popstate` (what the browser fires on Back and Forward), so we fire the
 * same event after pushState, which does not fire it by itself.
 */
function navigateTo(page: Page, map?: string): void {
  const href = pageHref(page, map)
  if (href !== window.location.pathname + window.location.search) {
    window.history.pushState(null, '', href)
  }
  window.dispatchEvent(new PopStateEvent('popstate'))
  window.scrollTo(0, 0)
}

/** onClick for an `<a href={pageHref(...)}>`: plain left clicks stay in the app, others go to the browser. */
export function followLink(event: MouseEvent, page: Page, map?: string): void {
  if (!isPlainLeftClick(event)) return
  event.preventDefault()
  navigateTo(page, map)
}

/** The current page (and map), and a function that goes to another page. */
export function usePage() {
  const [location, setLocation] = useState<PageLocation>(readLocation)

  // Back, Forward and navigateTo() change the URL without reloading: read it again.
  useEffect(() => {
    const onPopState = () => setLocation(readLocation())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  return { page: location.page, map: location.map, navigate: navigateTo }
}
