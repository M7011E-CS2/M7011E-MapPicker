import { useMutation, useQuery, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import {
  friendErrorMessage,
  friendKeys,
  hideSuggestion,
  requestResultMessage,
  requestSuggestion,
  suggestionsQuery,
  type Member,
  type Suggestion,
} from '../api/friends'
import { useImportState } from '../importState'
import { ActionButton, FriendAvatar, LoadError } from './FriendRow'

interface SuggestionRowProps {
  suggestion: Suggestion
  /** The row is about to disappear. `message` is what to tell the user, if anything. */
  onDone: (message: string) => void
}

function SuggestionRow({ suggestion, onDone }: SuggestionRowProps) {
  const queryClient = useQueryClient()
  const { userId, displayName, matches } = suggestion
  // Also after an error: the list was out of date, for example because they sent a request first.
  const onSettled = () => queryClient.invalidateQueries({ queryKey: friendKeys.lists() })
  const add = useMutation({
    mutationFn: () => requestSuggestion(userId),
    onSuccess: result => onDone(requestResultMessage(result)),
    onSettled,
  })
  const hide = useMutation({ mutationFn: () => hideSuggestion(userId), onSuccess: () => onDone(''), onSettled })
  const busy = add.isPending || hide.isPending
  const error = add.error ?? hide.error

  return (
    <li className="flex min-h-18 flex-wrap items-center gap-x-3.5 border-t border-raised-border py-3 first:border-t-0">
      <FriendAvatar userId={userId} name={displayName} />
      <div className="min-w-0 flex-1 leading-normal">
        <p className="font-semibold break-words">{displayName}</p>
        <p className="text-muted">{matches} matches</p>
      </div>
      <div className="flex gap-2.5">
        <ActionButton variant="quiet" busy={busy} aria-label={`Hide ${displayName}`} onClick={() => hide.mutate()}>
          Hide
        </ActionButton>
        <ActionButton busy={busy} aria-label={`Add ${displayName}`} onClick={() => add.mutate()}>
          Add
        </ActionButton>
      </div>
      {error && (
        <p role="alert" className="mt-2 basis-full text-sm text-danger">
          {friendErrorMessage(error)}
        </p>
      )}
    </li>
  )
}

function SuggestionList({ onDone }: Pick<SuggestionRowProps, 'onDone'>) {
  const suggestions = useQuery(suggestionsQuery())
  if (suggestions.data) {
    if (suggestions.data.length === 0) {
      return <p className="mt-3 text-muted">No teammates to add right now. New ones show up after you have played.</p>
    }
    return (
      <ul className="mt-1">
        {suggestions.data.map(suggestion => (
          <SuggestionRow key={suggestion.userId} suggestion={suggestion} onDone={onDone} />
        ))}
      </ul>
    )
  }
  if (suggestions.isError) {
    return <LoadError text="Could not load your teammates." onRetry={() => suggestions.refetch()} />
  }
  return (
    <p role="status" className="mt-3 text-muted">
      Loading your teammates…
    </p>
  )
}

interface TeammateSuggestionsProps {
  member: Member
  /** From FriendsPage, which also uses it for the checkbox on the first visit. */
  changeDiscoverable: UseMutationResult<Member, Error, boolean>
}

/** People the user has played with who also use MapPick. Both must have turned this on. */
export function TeammateSuggestions({ member, changeDiscoverable }: TeammateSuggestionsProps) {
  const queryClient = useQueryClient()
  const heading = useRef<HTMLHeadingElement>(null)
  const [message, setMessage] = useState('')
  // While saving, show what the user chose. If it fails, the switch goes back.
  const on = changeDiscoverable.isPending ? changeDiscoverable.variables : member.discoverable

  // A finished import can bring new teammates, and new numbers of matches together.
  const { outcome } = useImportState()
  useEffect(() => {
    if (outcome === 'finished') {
      queryClient.invalidateQueries({ queryKey: friendKeys.lists() })
    }
  }, [outcome, queryClient])

  return (
    <section className="panel px-4 py-5 sm:p-6">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-bold tracking-tight outline-none">
        Teammates on MapPick
      </h2>
      <div className="mt-2 flex items-center justify-between gap-4">
        <span id="discoverable-label" className="text-muted">
          Let people I have played with find me
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="discoverable-label"
          aria-disabled={changeDiscoverable.isPending}
          onClick={() => {
            if (!changeDiscoverable.isPending) changeDiscoverable.mutate(!on)
          }}
          className="group grid min-h-10 flex-none cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className="flex h-7 w-12 items-center rounded-full bg-[#4a5266] p-0.75 transition-colors group-aria-checked:bg-accent">
            <span className="size-5.5 rounded-full bg-white transition-transform group-aria-checked:translate-x-5 motion-reduce:transition-none" />
          </span>
        </button>
      </div>
      {changeDiscoverable.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {friendErrorMessage(changeDiscoverable.error)}
        </p>
      )}
      {member.discoverable ? (
        <SuggestionList
          onDone={text => {
            setMessage(text)
            heading.current?.focus({ preventScroll: true }) // the row, with the focus in it, disappears
          }}
        />
      ) : (
        <p className="mt-3 text-muted">
          Turn this on to see teammates who use MapPick. It works both ways.
        </p>
      )}
      <p role="status" className={message ? 'mt-2 text-success' : ''}>
        {message}
      </p>
    </section>
  )
}
