import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { friendKeys, friendMemberQuery, setDiscoverable } from '../api/friends'
import type { Me } from '../api/users'
import { useImportState } from '../importState'
import { AddFriend } from './AddFriend'
import { DisplayNameForm } from './DisplayNameForm'
import { ActionButton } from './FriendRow'
import { FriendRequests } from './FriendRequests'
import { FriendsIntro } from './FriendsIntro'
import { FriendsList } from './FriendsList'
import { MapScene } from './MapScene'
import { TeammateSuggestions } from './TeammateSuggestions'

/** The name reaches friend-service through an event: ask this often, for at most this long. */
const MEMBER_POLL_MS = 1_000
const MEMBER_POLL_DURATION_MS = 20_000

/** Leetify's developer guidelines require this wherever their data is shown. */
function LeetifyAttribution() {
  return (
    <p className="mt-6 text-sm text-muted">
      <a
        href="https://leetify.com/"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-10 items-center rounded-sm hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Data Provided by Leetify
      </a>
    </p>
  )
}

/** The user has a name, but friend-service doesn't know it yet: ask again until it does. */
function WaitingForMember() {
  const [tooLong, setTooLong] = useState(false)
  // The same query as in FriendsPage, which shows the page when the answer is not null any more.
  useQuery({ ...friendMemberQuery(), refetchInterval: tooLong ? false : MEMBER_POLL_MS })

  useEffect(() => {
    if (tooLong) return
    const timer = window.setTimeout(() => setTooLong(true), MEMBER_POLL_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [tooLong])

  return (
    <div className="mt-6 flex flex-col items-start gap-4">
      <p role="status" className="text-muted">
        {tooLong ? 'This is taking longer than usual.' : 'Getting your page ready…'}
      </p>
      {tooLong && (
        <ActionButton variant="primary" onClick={() => setTooLong(false)}>
          Try again
        </ActionButton>
      )}
    </div>
  )
}

/** "Friends see you as Rasmus" and "Change", which opens the form in the same place. */
function DisplayName({ name }: { name: string }) {
  // 'closed again' looks like 'closed', but puts the keyboard focus back on "Change".
  const [form, setForm] = useState<'closed' | 'open' | 'closed again'>('closed')
  if (form === 'open') {
    return (
      <div className="panel mt-4 max-w-130 px-4 py-5 sm:p-6">
        <DisplayNameForm
          suggestion={name}
          submitLabel="Save"
          onSaved={() => setForm('closed again')}
          onCancel={() => setForm('closed again')}
        />
      </div>
    )
  }
  return (
    <p className="mt-2 flex flex-wrap items-center text-muted">
      <span>
        Friends see you as <strong className="font-semibold break-words text-text">{name}</strong>
      </span>
      <ActionButton
        variant="quiet"
        className="text-[15px]"
        aria-label="Change display name"
        autoFocus={form === 'closed again'}
        onClick={() => setForm('open')}
      >
        Change
      </ActionButton>
    </p>
  )
}

/** Friends, requests, friend codes and suggestions. First, the user chooses a display name. */
export function FriendsPage({ me, username }: { me: Me; username: string }) {
  const queryClient = useQueryClient()
  const { start: startImport } = useImportState()
  const heading = useRef<HTMLHeadingElement>(null)
  const member = useQuery({ ...friendMemberQuery(), enabled: me.displayName !== null })

  const changeDiscoverable = useMutation({
    mutationFn: setDiscoverable,
    onSuccess: updated => {
      queryClient.setQueryData(friendKeys.me(), updated)
      return queryClient.invalidateQueries({ queryKey: friendKeys.suggestions() })
    },
  })

  // Set when the user has just saved their first name: what they chose in the checkbox.
  const [firstVisit, setFirstVisit] = useState<{ discoverable: boolean } | null>(null)
  const firstVisitDone = useRef(false)
  const isMember = me.displayName !== null && member.data != null
  const { mutate: saveDiscoverable } = changeDiscoverable

  // The rest of the first visit has to wait until friend-service knows the user. Nothing here stops
  // the page if it fails: the switch is on the page, and suggestions also come with later imports.
  useEffect(() => {
    if (!isMember || firstVisit === null || firstVisitDone.current) return
    firstVisitDone.current = true // once, also when the effect runs again
    if (firstVisit.discoverable) saveDiscoverable(true)
    startImport() // brings the teammates
    // The header asked for requests before the user was a member, and got an error.
    queryClient.invalidateQueries({ queryKey: friendKeys.lists() })
  }, [isMember, firstVisit, saveDiscoverable, startImport, queryClient])

  function content() {
    if (me.displayName === null) {
      return (
        <FriendsIntro
          username={username}
          onSaved={discoverable => {
            firstVisitDone.current = false
            setFirstVisit({ discoverable })
          }}
        />
      )
    }
    if (member.data) {
      return (
        <>
          <DisplayName name={me.displayName} />
          <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_352px]">
            <div className="grid grid-cols-1 gap-6">
              <FriendRequests onLastHandled={() => heading.current?.focus({ preventScroll: true })} />
              <FriendsList />
            </div>
            <div className="grid grid-cols-1 gap-6">
              <AddFriend friendCode={member.data.friendCode} />
              <TeammateSuggestions member={member.data} changeDiscoverable={changeDiscoverable} />
            </div>
          </div>
          <LeetifyAttribution />
        </>
      )
    }
    // null = not a member yet. Right after saving, say so at once, before the first answer.
    if (member.data === null || (firstVisit !== null && !member.isError)) {
      return <WaitingForMember />
    }
    if (member.isError) {
      return (
        <div role="alert" className="mt-6 flex flex-col items-start gap-4">
          <p className="text-muted">Could not load your friends. Try again in a moment.</p>
          <ActionButton variant="primary" onClick={() => member.refetch()}>
            Try again
          </ActionButton>
        </div>
      )
    }
    return (
      <p role="status" className="mt-6 text-muted">
        Loading your friends…
      </p>
    )
  }

  return (
    <>
      <MapScene mapName={null} short />
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-[44px] leading-[1.05] font-extrabold tracking-tighter outline-none"
      >
        Friends
      </h1>
      {content()}
    </>
  )
}
