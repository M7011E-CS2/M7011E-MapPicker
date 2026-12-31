import { useEffect, useState, type MouseEvent } from 'react'

// The current page lives in the query string: `/` is Maps, `/?page=matches`, `/?page=settings`.
// - Not paths like /matches: production nginx uses its default config, so refreshing such a
//   path would give 404.
// - Not hashes: Keycloak returns its login data in the URL hash, and DemosPanel uses hash
//   links to jump to a match.

export type Page = 'maps' | 'matches' | 'settings'

/** Reads the page from the current URL. Anything unknown (or missing) shows Maps. */
function readPage(): Page {
  const value = new URLSearchParams(window.location.search).get('page')
  if (value === 'matches' || value === 'settings') {
    return value
  }
  return 'maps'
}

/** The URL of a page, for `<a href>`, so "open in new tab" and refresh both work. */
export function pageHref(page: Page): string {
  return page === 'maps' ? '/' : `/?page=${page}`
}

/**
 * True for a plain left click. Ctrl/Cmd/Shift/Alt clicks and middle clicks are left to the
 * browser, so opening a link in a new tab or window still works.
 */
export function isPlainLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/** The current page, and a function that goes to another page and adds a history entry. */
export function usePage() {
  const [page, setPage] = useState<Page>(readPage)

  // Back and Forward change the URL without reloading: read the page from it again.
  useEffect(() => {
    const onPopState = () => setPage(readPage())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = (next: Page) => {
    if (next !== readPage()) {
      window.history.pushState(null, '', pageHref(next))
    }
    setPage(next)
    window.scrollTo(0, 0)
  }

  return { page, navigate }
}
