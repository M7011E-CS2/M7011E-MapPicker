import { followLink, pageHref } from '../usePage'

interface MatchesTabsProps {
  /** The page that is shown now. */
  current: 'matches' | 'demos'
}

const TABS = [
  { page: 'matches', label: 'All matches' },
  { page: 'demos', label: 'Uploaded demos' },
] as const

/**
 * Switches between all imported matches and uploaded demos. These are links to two pages (each
 * with its own URL, so refresh and Back work), not an ARIA tab widget: no role="tab".
 */
export function MatchesTabs({ current }: MatchesTabsProps) {
  return (
    <nav aria-label="Matches" className="mt-5.5 mb-8 inline-flex flex-wrap gap-1 rounded-xl bg-elevated p-1">
      {TABS.map(tab => {
        const active = tab.page === current
        return (
          <a
            key={tab.page}
            href={pageHref(tab.page)}
            onClick={event => followLink(event, tab.page)}
            aria-current={active ? 'page' : undefined}
            className={`rounded-lg px-4 py-2.75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              active ? 'bg-border font-semibold text-text' : 'font-medium text-muted hover:text-text'
            }`}
          >
            {tab.label}
          </a>
        )
      })}
    </nav>
  )
}
