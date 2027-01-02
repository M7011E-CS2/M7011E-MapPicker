import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, type ReactNode } from 'react'
import {
  acceptRequest,
  deleteRequest,
  friendErrorMessage,
  friendKeys,
  friendRequestsQuery,
  type ReceivedRequest,
  type SentRequest,
} from '../api/friends'
import { ActionButton, FaceitLevel, FriendAvatar, LoadError } from './FriendRow'

/** Answers a request. Afterwards every list is fetched again: accepting changes requests and friends. */
function useRequestAction(action: (userId: string) => Promise<void>, onDone: () => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: action,
    onSuccess: onDone,
    // Also after an error: the other person may have taken the request back.
    onSettled: () => queryClient.invalidateQueries({ queryKey: friendKeys.lists() }),
  })
}

interface RequestRowProps {
  request: ReceivedRequest | SentRequest
  text: string | null
  level?: ReactNode
  error: unknown
  children: ReactNode
}

/** Below 640 px the buttons are on their own line, to the right. */
function RequestRow({ request, text, level, error, children }: RequestRowProps) {
  return (
    <li className="flex min-h-18 flex-wrap items-center gap-x-3.5 gap-y-2.5 border-t border-raised-border py-3 first:border-t-0">
      <FriendAvatar userId={request.userId} name={request.displayName} />
      <div className="min-w-0 flex-1 leading-normal">
        <p className="font-semibold break-words">{request.displayName}</p>
        {text && <p className="text-muted">{text}</p>}
      </div>
      {level}
      <div className="flex basis-full justify-end gap-2.5 sm:basis-auto">{children}</div>
      {error !== null && (
        <p role="alert" className="basis-full text-sm text-danger">
          {friendErrorMessage(error)}
        </p>
      )}
    </li>
  )
}

function ReceivedRow({ request, onDone }: { request: ReceivedRequest; onDone: () => void }) {
  const accept = useRequestAction(acceptRequest, onDone)
  const decline = useRequestAction(deleteRequest, onDone)
  const busy = accept.isPending || decline.isPending
  const { matchesTogether, displayName, userId } = request

  return (
    <RequestRow
      request={request}
      // Anyone can pick any name: this and the FACEIT level help to see who it really is.
      text={
        matchesTogether === null
          ? null // unknown, which is not the same as zero
          : `You have played ${matchesTogether} ${matchesTogether === 1 ? 'match' : 'matches'} together`
      }
      level={<FaceitLevel steam64Id={request.steam64Id} />}
      error={accept.error ?? decline.error}
    >
      <ActionButton busy={busy} aria-label={`Decline ${displayName}`} onClick={() => decline.mutate(userId)}>
        Decline
      </ActionButton>
      <ActionButton
        variant="primary"
        busy={busy}
        aria-label={`Accept ${displayName}`}
        onClick={() => accept.mutate(userId)}
      >
        Accept
      </ActionButton>
    </RequestRow>
  )
}

function SentRow({ request, onDone }: { request: SentRequest; onDone: () => void }) {
  const takeBack = useRequestAction(deleteRequest, onDone)
  return (
    <RequestRow request={request} text="Waiting for an answer" error={takeBack.error}>
      <ActionButton
        busy={takeBack.isPending}
        aria-label={`Take back the request to ${request.displayName}`}
        onClick={() => takeBack.mutate(request.userId)}
      >
        Take back
      </ActionButton>
    </RequestRow>
  )
}

/**
 * Requests the user got, then the ones they sent. Hidden when there are none.
 * `onLastHandled`: the last request was answered, so this panel, with the focus in it, disappears.
 */
export function FriendRequests({ onLastHandled }: { onLastHandled: () => void }) {
  const requests = useQuery(friendRequestsQuery())
  const heading = useRef<HTMLHeadingElement>(null)

  if (!requests.data && !requests.isError) return null // loading: most of the time there are none
  const received = requests.data?.received ?? []
  const sent = requests.data?.sent ?? []
  const total = received.length + sent.length
  if (requests.data && total === 0) return null

  const onDone = () => {
    if (total === 1) onLastHandled()
    else heading.current?.focus({ preventScroll: true })
  }

  return (
    <section className="panel px-4 py-5 sm:p-6">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-bold tracking-tight outline-none">
        Friend requests
      </h2>
      {requests.data ? (
        <ul>
          {received.map(request => (
            <ReceivedRow key={request.userId} request={request} onDone={onDone} />
          ))}
          {sent.map(request => (
            <SentRow key={request.userId} request={request} onDone={onDone} />
          ))}
        </ul>
      ) : (
        <LoadError text="Could not load your requests." onRetry={() => requests.refetch()} />
      )}
    </section>
  )
}
