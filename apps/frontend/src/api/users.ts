import { queryOptions } from '@tanstack/react-query'
import { ApiError, apiFetch } from './client'

// All user-service calls. Paths are relative to /api (the user-service lives at /api/users).

/** Response of the user-service's public GET /health. */
export interface Health {
  status: string
  database: 'up' | 'down'
}

/**
 * What the user must do next before they can use the app (mirrors the user-service's
 * ProfileResponse): first consent, then link a Steam account, then 'done'.
 */
export type OnboardingStep = 'consent' | 'steam64_id' | 'done'

/** The logged-in user, from GET /api/users/me (and returned by every PUT /me/...). */
export interface Me {
  id: string
  steam64Id: string | null
  /** Short-lived signed link to the profile picture (use it directly in <img src>), or null. */
  avatarUrl: string | null
  consentGiven: boolean
  createdAt: string
  /** The app shows the onboarding screen for this step until it is 'done'. */
  onboardingStep: OnboardingStep
}

/** Same rule as the user-service DTO: 17 digits, starting with 7656119. */
export const STEAM64_ID_PATTERN = /^7656119\d{10}$/

/** Turns an error from PUT /users/me/steam64-id into a sentence for the user. */
export function steamIdErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'The server did not accept that Steam64 ID.'
    if (error.status === 409) return 'That Steam64 ID is already linked to another account.'
  }
  return 'Could not save your Steam64 ID. Try again in a moment.'
}

// Query keys are defined once so components and cache invalidation always match.
export const userKeys = {
  all: ['users'] as const,
  health: () => [...userKeys.all, 'health'] as const,
  me: () => [...userKeys.all, 'me'] as const,
}

/** Reaches the user-service through the ingress (or the Vite proxy in dev). */
export function getHealth(signal?: AbortSignal): Promise<Health> {
  return apiFetch<Health>('/users/health', { signal })
}

/** Also creates the user in user-service on their first login. */
export function getMe(signal?: AbortSignal): Promise<Me> {
  return apiFetch<Me>('/users/me', { signal })
}

export function setConsent(consentGiven: boolean): Promise<Me> {
  return apiFetch<Me>('/users/me/consent', {
    method: 'PUT',
    body: JSON.stringify({ consentGiven }),
  })
}

export function setSteam64Id(steam64Id: string): Promise<Me> {
  return apiFetch<Me>('/users/me/steam64-id', {
    method: 'PUT',
    body: JSON.stringify({ steam64Id }),
  })
}

/** Same limits as the user-service (users/avatar-image.ts), for quick feedback before uploading. */
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024

/**
 * Uploads a new profile picture. The service re-encodes it (512x512 WebP, no metadata),
 * deletes the old one and returns the updated user with a fresh temporary avatarUrl.
 */
export function uploadAvatar(file: File): Promise<Me> {
  const body = new FormData()
  body.append('avatar', file)
  return apiFetch<Me>('/users/me/avatar', { method: 'PUT', body })
}

/** Removes the profile picture; avatarUrl is null afterwards (Avatar then shows the initial). */
export function removeAvatar(): Promise<void> {
  return apiFetch<void>('/users/me/avatar', { method: 'DELETE' })
}

// queryOptions bundles key + fetcher so they can't drift apart, and gives full type inference.
// TanStack passes `signal`, so the request is cancelled if the component unmounts.
export const healthQuery = () =>
  queryOptions({
    queryKey: userKeys.health(),
    queryFn: ({ signal }) => getHealth(signal),
    enabled: false, // only when the button is clicked
    retry: false, // a health check should report the first failure, not hide it
    staleTime: 0,
  })

export const meQuery = () =>
  queryOptions({
    queryKey: userKeys.me(),
    queryFn: ({ signal }) => getMe(signal),
  })
