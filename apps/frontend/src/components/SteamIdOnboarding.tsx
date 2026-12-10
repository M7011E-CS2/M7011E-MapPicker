import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { setSteam64Id, STEAM64_ID_PATTERN, userKeys } from '../api/users'

/**
 * Shown instead of the app until the logged-in user has submitted a Steam64 ID.
 * On success the `me` query is updated, and App renders the dashboard.
 */
export function SteamIdOnboarding() {
  const queryClient = useQueryClient()
  const [input, setInput] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: setSteam64Id,
    onSuccess: (me) => queryClient.setQueryData(userKeys.me(), me),
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = input.trim()
    // Quick feedback in the browser; the user-service validates again (never trust the client).
    if (!STEAM64_ID_PATTERN.test(value)) {
      setInputError('A Steam64 ID is 17 digits and starts with 7656119, e.g. 76561198034202275.')
      return
    }
    setInputError(null)
    mutation.mutate(value)
  }

  const serverError =
    mutation.error instanceof ApiError && mutation.error.status === 400
      ? 'The server did not accept that Steam64 ID.'
      : mutation.error
        ? 'Could not save your Steam64 ID. Try again in a moment.'
        : null
  const error = inputError ?? serverError

  return (
    <main className="grid min-h-svh place-items-center px-4">
      <section className="w-full max-w-md rounded-xl border border-border bg-card px-6 py-6 shadow-lg shadow-black/35">
        <h1 className="mb-2 text-2xl font-extrabold tracking-tight">Link your Steam account</h1>
        <p className="mb-5 text-muted">
          MapPick needs your Steam64 ID to import your CS2 stats. You can find it on{' '}
          <a
            href="https://steamid.io"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-accent underline"
          >
            steamid.io
          </a>{' '}
          by pasting your Steam profile link.
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
          <label htmlFor="onboarding-steam64-id" className="text-sm font-semibold">
            Steam64 ID
          </label>
          <input
            id="onboarding-steam64-id"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            inputMode="numeric"
            autoComplete="off"
            placeholder="76561198034202275"
            maxLength={17}
            required
            aria-invalid={error !== null}
            aria-describedby={error ? 'onboarding-steam64-id-error' : undefined}
            className="rounded-lg border border-border bg-elevated px-3 py-2 font-mono text-sm placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent"
          />
          {error && (
            <p id="onboarding-steam64-id-error" className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={mutation.isPending}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mutation.isPending ? 'Saving…' : 'Continue'}
          </button>
        </form>
      </section>
    </main>
  )
}
