import { queryOptions } from '@tanstack/react-query'
import { apiFetch } from './client'

// Demo uploads (demo-service, /api/demos) and the stats that come out of them (stats-service).

export type DemoStatus = 'PENDING' | 'QUEUED' | 'PROCESSING' | 'PARSED' | 'FAILED'
export type DemoFailReason = 'INVALID_FILE' | 'INCOMPLETE' | 'PLAYER_NOT_IN_DEMO' | 'PARSER_ERROR'

/** One upload, from demo-service (mirrors its DemoResponse). */
export interface Demo {
  id: string
  status: DemoStatus
  failReason: DemoFailReason | null
  sizeBytes: number
  playedAt: string | null
  createdAt: string
  queuedAt: string | null
  parseStartedAt: string | null
  finishedAt: string | null
  /** Only from getDemo, while QUEUED or PROCESSING. */
  queuePosition?: number
  estimatedSecondsLeft?: number
}

/** Where to upload the file (mirrors demo-service's UploadUrlResponse). */
export interface UploadUrl {
  demoId: string
  uploadUrl: string
  expiresAt: string
}

/** One match from a demo, from stats-service (mirrors its DemoMatchResponse). */
export interface DemoMatch {
  demoId: string
  uploadedByPlayer: boolean
  playedAt: string
  mapName: string
  dataSource: 'matchmaking' | 'faceit' | 'other'
  outcome: 'win' | 'loss' | 'tie'
  roundsWon: number
  roundsLost: number
  kills: number
  deaths: number
  assists: number
  headshotKills: number
  totalDamage: number
  damagePerRound: number
  roundsSurvived: number
  mvps: number
  multi3k: number
  multi4k: number
  multi5k: number
  ctRoundsWon: number
  ctRoundsLost: number
  tRoundsWon: number
  tRoundsLost: number
  ctKills: number
  tKills: number
  openingKills: number
  openingDeaths: number
  tradeKills: number
  kastRounds: number
  utilityDamage: number
  flashAssists: number
  enemiesFlashed: number
  clutchesWon: number
}

/** Same limits as demo-service, for quick feedback before uploading. */
export const DEMO_MAX_BYTES = 500 * 1024 * 1024
export const DEMO_MIN_BYTES = 1024
/** The most demo matches stats-service returns at once. */
export const DEMO_MATCHES_LIMIT = 100

export const demoKeys = {
  all: ['demos'] as const,
  list: () => [...demoKeys.all, 'list'] as const,
  detail: (id: string) => [...demoKeys.all, 'detail', id] as const,
  matches: (steam64Id: string) => [...demoKeys.all, 'matches', steam64Id] as const,
}

/** Step 1: tell demo-service what is coming. playedAt: ISO 8601. */
export function createDemo(size: number, playedAt: string): Promise<UploadUrl> {
  return apiFetch<UploadUrl>('/demos', { method: 'POST', body: JSON.stringify({ size, playedAt }) })
}

/** The file didn't reach storage (connection lost, link expired). */
export class UploadError extends Error {}

/**
 * Step 2: send the file straight to object storage with the signed link.
 * XMLHttpRequest because fetch can't report upload progress. Not apiFetch, and no Authorization
 * header: the link itself is the permission, and the login token must never go to the storage server.
 */
export function uploadToStorage(url: string, file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', url)
    // Part of the signature: storage refuses to overwrite an existing file.
    request.setRequestHeader('If-None-Match', '*')
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve()
      else reject(new UploadError(`Storage answered ${request.status}`))
    }
    request.onerror = () => reject(new UploadError('Connection lost'))
    request.onabort = () => reject(new UploadError('Upload stopped'))
    request.send(file)
  })
}

/** Step 3: the file is there; demo-service checks it and queues it. */
export function completeDemo(id: string): Promise<Demo> {
  return apiFetch<Demo>(`/demos/${encodeURIComponent(id)}/complete`, { method: 'POST' })
}

export function listDemos(signal?: AbortSignal): Promise<Demo[]> {
  return apiFetch<Demo[]>('/demos', { signal })
}

/** Like an entry of listDemos, plus queue position and estimate. */
export function getDemo(id: string, signal?: AbortSignal): Promise<Demo> {
  return apiFetch<Demo>(`/demos/${encodeURIComponent(id)}`, { signal })
}

export function listDemoMatches(steam64Id: string, signal?: AbortSignal): Promise<DemoMatch[]> {
  return apiFetch<DemoMatch[]>(
    `/stats/players/${encodeURIComponent(steam64Id)}/demos?limit=${DEMO_MATCHES_LIMIT}`,
    { signal },
  )
}

/** Still on its way: its status will change without the user doing anything. */
export function isActive(demo: Demo): boolean {
  return demo.status === 'PENDING' || demo.status === 'QUEUED' || demo.status === 'PROCESSING'
}

const POLL_MS = 3000

export const demosQuery = () =>
  queryOptions({
    queryKey: demoKeys.list(),
    queryFn: ({ signal }) => listDemos(signal),
    // Ask again every 3 s, but only while something can still change.
    refetchInterval: (query) => (query.state.data?.some(isActive) ? POLL_MS : false),
  })

/** Queue position and estimate of a demo that is QUEUED or PROCESSING. */
export const demoQuery = (id: string) =>
  queryOptions({
    queryKey: demoKeys.detail(id),
    queryFn: ({ signal }) => getDemo(id, signal),
    refetchInterval: POLL_MS,
  })

/** `poll`: a demo was just parsed and its stats are about to be stored. */
export const demoMatchesQuery = (steam64Id: string, poll: boolean) =>
  queryOptions({
    queryKey: demoKeys.matches(steam64Id),
    queryFn: ({ signal }) => listDemoMatches(steam64Id, signal),
    refetchInterval: poll ? POLL_MS : false,
  })
