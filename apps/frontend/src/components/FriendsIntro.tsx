import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { friendKeys } from '../api/friends'
import { DisplayNameForm } from './DisplayNameForm'

interface FriendsIntroProps {
  /** Keycloak username, only used as a suggestion. */
  username: string
  /** The name is saved. `discoverable` is what the user chose in the checkbox. */
  onSaved: (discoverable: boolean) => void
}

/** The first visit: choose a display name, and whether teammates may find you. */
export function FriendsIntro({ username, onSaved }: FriendsIntroProps) {
  const queryClient = useQueryClient()
  // Not ticked from the start: being found by others must be the user's own choice (GDPR).
  const [discoverable, setDiscoverable] = useState(false)

  return (
    <section className="panel mt-8 max-w-130 px-5 py-7 sm:px-7.5">
      <h2 className="text-2xl font-bold tracking-tight">See how your friends play</h2>
      <p className="mt-2 mb-6 text-text/85">Add friends to see their FACEIT level and best map.</p>
      <DisplayNameForm
        // Some usernames are email addresses. Never suggest showing one to others.
        suggestion={username.includes('@') ? '' : username}
        submitLabel="Save and continue"
        onSaved={() => {
          // Left over if the user had a name before and withdrew consent.
          queryClient.removeQueries({ queryKey: friendKeys.all })
          onSaved(discoverable)
        }}
      >
        <label className="mt-5 flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={discoverable}
            onChange={event => setDiscoverable(event.target.checked)}
            className="mt-0.5 size-5 flex-none accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <span>
            <span className="block font-semibold">Let people I have played with find me</span>
            <span className="block text-muted">They will see that you use MapPick. You can change this later.</span>
          </span>
        </label>
      </DisplayNameForm>
    </section>
  )
}
