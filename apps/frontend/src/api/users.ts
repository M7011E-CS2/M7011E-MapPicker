import { queryOptions } from '@tanstack/react-query'
import { apiFetch } from './client'

// All user-service calls. Paths are relative to /api (the user-service lives at /api/users).

/** Shape returned by the user-service (mirrors its User entity). */
export interface User {
  id: string
  username: string
}

/** The logged-in user, from GET /api/users/me. */
export interface Me {
  id: string
  steam64Id: string | null
  /** Short-lived signed link to the profile picture (use it directly in <img src>), or null. */
  avatarUrl: string | null
  /** True until a Steam64 ID has been submitted: the app shows onboarding instead. */
  needsSteam64Id: boolean
  createdAt: string
}

/** Same rule as the user-service DTO: 17 digits, starting with 7656119. */
export const STEAM64_ID_PATTERN = /^7656119\d{10}$/

// Query keys are defined once so components and cache invalidation always match.
export const userKeys = {
  all: ['users'] as const,
  list: () => [...userKeys.all, 'list'] as const,
  me: () => [...userKeys.all, 'me'] as const,
}

export function listUsers(signal?: AbortSignal): Promise<User[]> {
  return apiFetch<User[]>('/users', { signal })
}

/** Also creates the user in user-service on their first login. */
export function getMe(signal?: AbortSignal): Promise<Me> {
  return apiFetch<Me>('/users/me', { signal })
}

export function setSteam64Id(steam64Id: string): Promise<Me> {
  return apiFetch<Me>('/users/me/steam64-id', {
    method: 'PUT',
    body: JSON.stringify({ steam64Id }),
  })
}

/** Same limits as the user-service (avatar.storage.ts), for quick feedback before uploading. */
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024

/** Uploads a new profile picture. The service re-encodes it and returns the updated user. */
export function uploadAvatar(file: File): Promise<Me> {
  const body = new FormData()
  body.append('avatar', file)
  return apiFetch<Me>('/users/me/avatar', { method: 'PUT', body })
}

/** Removes the profile picture (the service gives you a cat instead on the next request). */
export function removeAvatar(): Promise<void> {
  return apiFetch<void>('/users/me/avatar', { method: 'DELETE' })
}

// queryOptions bundles key + fetcher so they can't drift apart, and gives full type inference.
// TanStack passes `signal`, so the request is cancelled if the component unmounts.
export const listUsersQuery = () =>
  queryOptions({
    queryKey: userKeys.list(),
    queryFn: ({ signal }) => listUsers(signal),
  })

export const meQuery = () =>
  queryOptions({
    queryKey: userKeys.me(),
    queryFn: ({ signal }) => getMe(signal),
  })
