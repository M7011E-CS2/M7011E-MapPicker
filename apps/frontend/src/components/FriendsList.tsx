import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { friendErrorMessage, friendKeys, friendsQuery, removeFriend, type Friend } from '../api/friends'
import { ActionButton, FriendRow, LoadError } from './FriendRow'

/** One friend with "Remove", which asks first, in the same row. */
function RemovableFriend({ friend, onRemoved }: { friend: Friend; onRemoved: () => void }) {
  const queryClient = useQueryClient()
  // 'kept' looks like 'idle', but puts the keyboard focus back on "Remove".
  const [step, setStep] = useState<'idle' | 'asking' | 'kept'>('idle')
  const remove = useMutation({
    mutationFn: () => removeFriend(friend.userId),
    onSuccess: onRemoved,
    // Also after an error: the other person may have removed the friendship first.
    onSettled: () => queryClient.invalidateQueries({ queryKey: friendKeys.lists() }),
  })

  return (
    <FriendRow friend={friend} showStats={step !== 'asking'}>
      {step === 'asking' ? (
        <div role="group" aria-label={`Remove ${friend.displayName}?`} className="ml-auto flex flex-wrap items-center justify-end gap-2.5">
          <span className="min-w-0 wrap-anywhere">{remove.isError ? friendErrorMessage(remove.error) : `Remove ${friend.displayName}?`}</span>
          <ActionButton autoFocus busy={remove.isPending} onClick={() => setStep('kept')}>
            Keep
          </ActionButton>
          <ActionButton variant="primary" busy={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Removing…' : 'Remove'}
          </ActionButton>
        </div>
      ) : (
        <ActionButton
          variant="quiet"
          autoFocus={step === 'kept'}
          aria-label={`Remove ${friend.displayName}`}
          onClick={() => {
            remove.reset()
            setStep('asking')
          }}
        >
          Remove
        </ActionButton>
      )}
    </FriendRow>
  )
}

export function FriendsList() {
  const friends = useQuery(friendsQuery())
  const heading = useRef<HTMLHeadingElement>(null)

  return (
    <section className="panel px-4 py-5 sm:p-6">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-bold tracking-tight outline-none">
        Your friends{' '}
        {friends.data && friends.data.length > 0 && (
          <span className="font-normal text-muted">{friends.data.length}</span>
        )}
      </h2>
      {friends.data ? (
        friends.data.length > 0 ? (
          <ul>
            {friends.data.map(friend => (
              <RemovableFriend
                key={friend.userId}
                friend={friend}
                // The row disappears, and the focus with it: move it to the heading.
                onRemoved={() => heading.current?.focus({ preventScroll: true })}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-muted">No friends yet. Add a teammate, or send someone your code.</p>
        )
      ) : friends.isError ? (
        <LoadError text="Could not load your friends." onRetry={() => friends.refetch()} />
      ) : (
        <p role="status" className="mt-3 text-muted">
          Loading your friends…
        </p>
      )}
    </section>
  )
}
