import { queryOptions } from '@tanstack/react-query'
import { ApiError, apiFetch } from './client'

// All friend-service calls (/api/friends). The shapes are described in docs/api/friend-service.md.

/** The logged-in user in friend-service. Exists once a display name is chosen and has arrived there. */
export interface Member {
  displayName: string
  /** With the dash, e.g. "7K4Q-92XD". */
  friendCode: string
  /** Whether people the user has played with can get them as a suggestion. */
  discoverable: boolean
}

export interface Friend {
  userId: string
  displayName: string
  steam64Id: string
  since: string
}

export interface ReceivedRequest {
  userId: string
  displayName: string
  steam64Id: string
  /** null = unknown, not zero. */
  matchesTogether: number | null
  createdAt: string
}

/** No Steam64 ID: the other person has not accepted yet. */
export interface SentRequest {
  userId: string
  displayName: string
  createdAt: string
}

export interface FriendRequests {
  received: ReceivedRequest[]
  sent: SentRequest[]
}

export interface RequestResult {
  userId: string
  displayName: string
  /** ACCEPTED: the other person had already sent a request, so they are friends at once. */
  status: 'PENDING' | 'ACCEPTED'
}

export interface Suggestion {
  userId: string
  displayName: string
  matches: number
}

/** Friends, requests and suggestions are all under `lists`, because one action often changes several. */
export const friendKeys = {
  all: ['friends'] as const,
  me: () => [...friendKeys.all, 'me'] as const,
  lists: () => [...friendKeys.all, 'lists'] as const,
  friends: () => [...friendKeys.lists(), 'friends'] as const,
  requests: () => [...friendKeys.lists(), 'requests'] as const,
  suggestions: () => [...friendKeys.lists(), 'suggestions'] as const,
}

/** Turns an error from friend-service into a sentence for the user. */
export function friendErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'NOT_A_MEMBER':
        return 'Your display name has not arrived yet. Try again in a few seconds.'
      case 'OWN_CODE':
        return 'That is your own code.'
      case 'ALREADY_FRIENDS':
        return 'You are already friends.'
      case 'ALREADY_SENT':
        return 'You have already sent this person a request.'
      case 'TOO_MANY_REQUESTS_SENT':
        return 'You have too many unanswered requests. Take one back first.'
    }
  }
  return 'Something went wrong. Try again in a moment.'
}

/** "Request sent to Ida." or "You and Ida are now friends." */
export function requestResultMessage(result: RequestResult): string {
  return result.status === 'ACCEPTED'
    ? `You and ${result.displayName} are now friends.`
    : `Request sent to ${result.displayName}.`
}

/** The characters friend-service uses: no 0, O, 1, I or L. */
const FRIEND_CODE = /^[A-HJKMNP-Z2-9]{8}$/

/** What the user typed → "7K4Q-92XD", or null if it can't be a friend code. The dash and the case don't matter. */
export function parseFriendCode(input: string): string | null {
  const code = input.trim().toUpperCase().replaceAll('-', '')
  return FRIEND_CODE.test(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : null
}

/** null = not a member (yet). friend-service answers 404 then, which is a normal state here. */
async function getMember(signal?: AbortSignal): Promise<Member | null> {
  try {
    return await apiFetch<Member>('/friends/me', { signal })
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null
    }
    throw error
  }
}

export function setDiscoverable(discoverable: boolean): Promise<Member> {
  return apiFetch<Member>('/friends/me', { method: 'PATCH', body: JSON.stringify({ discoverable }) })
}

/** The old code stops working. */
export function renewFriendCode(): Promise<Member> {
  return apiFetch<Member>('/friends/me/code', { method: 'POST' })
}

export function removeFriend(userId: string): Promise<void> {
  return apiFetch<void>(`/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

export function sendFriendRequest(friendCode: string): Promise<RequestResult> {
  return apiFetch<RequestResult>('/friends/requests', { method: 'POST', body: JSON.stringify({ friendCode }) })
}

export function acceptRequest(userId: string): Promise<void> {
  return apiFetch<void>(`/friends/requests/${encodeURIComponent(userId)}/accept`, { method: 'POST' })
}

/** Declines a request the user got, or takes back one they sent. */
export function deleteRequest(userId: string): Promise<void> {
  return apiFetch<void>(`/friends/requests/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

export function requestSuggestion(userId: string): Promise<RequestResult> {
  return apiFetch<RequestResult>(`/friends/suggestions/${encodeURIComponent(userId)}/request`, { method: 'POST' })
}

export function hideSuggestion(userId: string): Promise<void> {
  return apiFetch<void>(`/friends/suggestions/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

export const friendMemberQuery = () =>
  queryOptions({
    queryKey: friendKeys.me(),
    queryFn: ({ signal }) => getMember(signal),
  })

export const friendsQuery = () =>
  queryOptions({
    queryKey: friendKeys.friends(),
    queryFn: ({ signal }) => apiFetch<Friend[]>('/friends', { signal }),
  })

export const friendRequestsQuery = () =>
  queryOptions({
    queryKey: friendKeys.requests(),
    queryFn: ({ signal }) => apiFetch<FriendRequests>('/friends/requests', { signal }),
  })

export const suggestionsQuery = () =>
  queryOptions({
    queryKey: friendKeys.suggestions(),
    queryFn: ({ signal }) => apiFetch<Suggestion[]>('/friends/suggestions', { signal }),
  })
