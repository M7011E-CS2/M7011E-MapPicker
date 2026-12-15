import { useState } from 'react'

interface AvatarProps {
  /** Temporary signed link from the user-service; null if the user has no picture. */
  url: string | null
  /** Used for the alt text and the fallback letter. */
  name: string
  className?: string
}

/**
 * A round profile picture. The URL is a short-lived signed link straight to the storage
 * bucket (the bucket itself is private), so it changes on every GET /me and stops working
 * after a few minutes. An image that has already loaded stays on screen.
 *
 * If the link fails anyway (expired, storage down), show the initial instead of a broken
 * image. We remember WHICH url failed, so a fresh link from the next GET /me is tried again.
 */
export function Avatar({ url, name, className = 'size-10' }: AvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  if (url === null || url === failedUrl) {
    return (
      <span
        aria-hidden="true"
        className={`grid shrink-0 place-items-center rounded-full bg-elevated font-bold text-muted uppercase ${className}`}
      >
        {name.charAt(0) || '?'}
      </span>
    )
  }
  return (
    <img
      src={url}
      alt={`Profile picture of ${name}`}
      onError={() => setFailedUrl(url)}
      className={`shrink-0 rounded-full bg-elevated object-cover ${className}`}
    />
  )
}
