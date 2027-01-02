import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import {
  friendErrorMessage,
  friendKeys,
  parseFriendCode,
  renewFriendCode,
  requestResultMessage,
  sendFriendRequest,
} from '../api/friends'
import { pageHref } from '../usePage'
import { ActionButton } from './FriendRow'

/** The code in a friend link (`/?page=friends&friend=…`), or '' if there is none or it is not a code. */
function codeFromUrl(): string {
  return parseFriendCode(new URLSearchParams(window.location.search).get('friend') ?? '') ?? ''
}

/** Sends a request with someone else's code. */
function SendWithCode() {
  const queryClient = useQueryClient()
  // A friend link only fills in the field. It never sends by itself: otherwise, anyone could make you
  // send a request by getting you to click a link.
  const [input, setInput] = useState(codeFromUrl)
  const [formatError, setFormatError] = useState(false)

  const send = useMutation({
    mutationFn: sendFriendRequest,
    onSuccess: () => {
      setInput('')
      // Take the code out of the address, so a refresh doesn't fill it in again.
      window.history.replaceState(null, '', pageHref('friends'))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: friendKeys.lists() }),
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (send.isPending) return
    send.reset()
    const code = parseFriendCode(input)
    setFormatError(code === null)
    if (code !== null) send.mutate(code)
  }

  let message = ''
  if (formatError) message = 'A friend code has 8 letters and digits, like 7K4Q-92XD.'
  else if (send.data) message = requestResultMessage(send.data)
  else if (send.error instanceof ApiError && send.error.status === 404) message = 'No one has that code. Check it and try again.'
  else if (send.isError) message = friendErrorMessage(send.error)
  const failed = formatError || send.isError

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h2 className="text-lg font-bold tracking-tight">
        <label htmlFor="friend-code">Add with a friend code</label>
      </h2>
      <div className="mt-3 flex gap-2.5">
        <input
          id="friend-code"
          value={input}
          onChange={event => setInput(event.target.value)}
          placeholder="XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={failed}
          aria-describedby="friend-code-status"
          className="well min-h-11.5 w-full min-w-0 border border-muted/60 px-3.5 text-base tracking-wide uppercase placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent"
        />
        <ActionButton type="submit" variant="primary" busy={send.isPending}>
          {send.isPending ? 'Sending…' : 'Send'}
        </ActionButton>
      </div>
      {/* Always there, so screen readers announce the text when it changes. */}
      <p id="friend-code-status" role="status" className={`mt-2 min-h-5.5 ${failed ? 'text-danger' : 'text-success'}`}>
        {message}
      </p>
    </form>
  )
}

/** The user's own code: copy a link with it, or get a new one. */
function OwnCode({ friendCode }: { friendCode: string }) {
  const queryClient = useQueryClient()
  const [copy, setCopy] = useState<'copied' | 'blocked' | null>(null)
  // 'kept' looks like 'idle', but puts the keyboard focus back on "Get a new code".
  const [step, setStep] = useState<'idle' | 'asking' | 'kept'>('idle')
  const link = `${window.location.origin}/?${new URLSearchParams({ page: 'friends', friend: friendCode })}`

  const renew = useMutation({
    mutationFn: renewFriendCode,
    onSuccess: member => {
      queryClient.setQueryData(friendKeys.me(), member)
      setCopy(null) // the link that was copied has the old code
      setStep('kept')
    },
  })

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopy('copied')
    } catch {
      setCopy('blocked') // not allowed, or the page is not on https
    }
  }

  return (
    <div className="mt-3 border-t border-raised-border pt-4">
      <h3 className="font-semibold">Your code</h3>
      <div className="well mt-2.5 flex flex-wrap items-center justify-between gap-2 py-2 pr-2 pl-4">
        <span className="text-xl font-semibold tracking-wider">{friendCode}</span>
        <ActionButton onClick={copyLink}>Copy link</ActionButton>
      </div>
      <p role="status" className={copy ? 'mt-2 text-sm text-muted' : ''}>
        {copy === 'copied' && 'Link copied. Send it to a friend.'}
        {copy === 'blocked' && 'Could not copy. Copy the link yourself:'}
      </p>
      {copy === 'blocked' && (
        <input
          readOnly
          value={link}
          aria-label="Your friend link"
          onFocus={event => event.target.select()}
          className="well mt-2 min-h-10 w-full border border-muted/60 px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent"
        />
      )}
      {step === 'asking' ? (
        <div role="group" aria-label="Get a new code?" className="mt-3">
          <p>Get a new code? The old one stops working.</p>
          <div className="mt-2.5 flex flex-wrap gap-2.5">
            <ActionButton autoFocus busy={renew.isPending} onClick={() => setStep('kept')}>
              Keep
            </ActionButton>
            <ActionButton variant="primary" busy={renew.isPending} onClick={() => renew.mutate()}>
              Get a new code
            </ActionButton>
          </div>
          {renew.isError && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {friendErrorMessage(renew.error)}
            </p>
          )}
        </div>
      ) : (
        <ActionButton
          variant="quiet"
          autoFocus={step === 'kept'}
          className="mt-1 -ml-2"
          onClick={() => {
            renew.reset()
            setStep('asking')
          }}
        >
          Get a new code
        </ActionButton>
      )}
    </div>
  )
}

export function AddFriend({ friendCode }: { friendCode: string }) {
  return (
    <section className="panel px-4 py-5 sm:p-6">
      <SendWithCode />
      <OwnCode friendCode={friendCode} />
    </section>
  )
}
