// Thin, typed wrapper around fetch. Every API call in the app goes through here,
// so base URL, headers, error handling and the Keycloak token live in one place.

import keycloak from '../keycloak'

// Same-origin by default: in production the ingress routes /api/* to the services,
// in dev the Vite proxy does (see vite.config.ts).
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api'

/** Thrown for any non-2xx response, so callers (and TanStack Query) see it as an error. */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  // FormData (file uploads) gets no Content-Type from us: the browser sets
  // `multipart/form-data; boundary=…` itself, and the boundary must match the body.
  if (init.body !== undefined && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  if (keycloak.authenticated) {
    try {
      // Refreshes the token if it expires within 30 s, so we never send a stale one.
      await keycloak.updateToken(30)
    } catch {
      // Refresh token expired too (e.g. laptop asleep overnight): log in again.
      await keycloak.login()
    }
    headers.set('Authorization', `Bearer ${keycloak.token}`)
  }

  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers })

  if (!response.ok) {
    throw new ApiError(response.status, `Request failed: ${response.status} ${response.statusText}`)
  }

  // 204 No Content (e.g. DELETE) has no body.
  if (response.status === 204) {
    return undefined as T
  }

  const contentType = response.headers.get('Content-Type') ?? ''
  if (contentType.includes('application/json')) {
    return (await response.json()) as T
  }
  return (await response.text()) as T
}
