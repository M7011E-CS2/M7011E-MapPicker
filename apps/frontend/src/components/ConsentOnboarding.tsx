import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { setConsent, userKeys } from '../api/users'

/**
 * First onboarding step: the user must agree to data processing (GDPR) before MapPick
 * stores their Steam64 ID or imports matches. On success the `me` query is updated with
 * the next step, and App shows the Steam64 ID step.
 */
export function ConsentOnboarding() {
  const queryClient = useQueryClient()
  const [accepted, setAccepted] = useState(false)

  const mutation = useMutation({
    mutationFn: () => setConsent(true),
    onSuccess: (me) => queryClient.setQueryData(userKeys.me(), me),
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (accepted) {
      mutation.mutate()
    }
  }

  return (
    <main className="grid min-h-svh place-items-center px-4">
      <section className="panel w-full max-w-md px-6 py-6">
        <p className="mb-1 text-xs font-semibold tracking-widest text-muted uppercase">Step 1 of 2</p>
        <h1 className="mb-2 text-2xl font-extrabold tracking-tight">Your data</h1>
        <p className="mb-3 text-muted">To recommend maps, MapPick stores:</p>
        <ul className="mb-5 list-disc pl-5 text-muted">
          <li>your Steam64 ID,</li>
          <li>your CS2 match history and stats, imported from Leetify,</li>
          <li>your stats from CS2 demos that you or other players in the match upload.</li>
        </ul>
        <p className="mb-5 text-sm text-muted">
          Your email stays with the login provider and is never stored by MapPick. If you choose a
          display name, we store it so friends can see it. You can delete your account and all its
          data at any time.
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
              className="mt-0.5 size-4 accent-accent"
            />
            I agree that MapPick processes this data to give me map recommendations.
          </label>
          {mutation.isError && (
            <p className="text-sm text-danger" role="alert">
              Could not save your choice. Try again in a moment.
            </p>
          )}
          <button
            type="submit"
            disabled={!accepted || mutation.isPending}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mutation.isPending ? 'Saving…' : 'Continue'}
          </button>
        </form>
      </section>
    </main>
  )
}
