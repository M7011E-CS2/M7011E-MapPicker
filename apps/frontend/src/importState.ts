import { createContext, useContext } from 'react'

// The Leetify import's state, shared by the whole app (see components/ImportProvider.tsx), so a
// running import keeps its progress when the user opens another page.
// In its own .ts file because a .tsx file should only export components (React Fast Refresh).

/** What the pages can read about the import, and how to start one. */
export interface ImportState {
  /** Ask user-service for an import, then wait for the new data. */
  start: () => void
  /** The request is on its way, or the import is running in the background. */
  busy: boolean
  /** The request is on its way. */
  starting: boolean
  /** True when the import was started automatically, not by the user. */
  automatic: boolean
  /** True when the request found an import that was already running (429 from user-service). */
  joinedRunningImport: boolean
  /** The request failed: a message for the user. Always null for an automatic import. */
  error: string | null
  /** How the last import ended: null while it runs, or before the first one. An automatic
   *  import that timed out also gives null: it stays silent. */
  outcome: 'finished' | 'timed-out' | null
}

/** null = no ImportProvider above: see useImportState. */
export const ImportContext = createContext<ImportState | null>(null)

/** The import state from the nearest ImportProvider. */
export function useImportState(): ImportState {
  const state = useContext(ImportContext)
  if (state === null) {
    // A programming error, not a user error: App renders ImportProvider around every page that
    // shows stats.
    throw new Error('useImportState must be used inside an ImportProvider')
  }
  return state
}
