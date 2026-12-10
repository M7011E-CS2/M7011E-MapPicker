interface AvatarProps {
  /** From the user-service; null if the user has no picture (and the cat site was down). */
  url: string | null
  /** Used for the alt text and the fallback letter. */
  name: string
  className?: string
}

/**
 * A round profile picture. The URL only changes when the picture does, so the
 * browser keeps it in its cache (the service sends Cache-Control: immutable).
 */
export function Avatar({ url, name, className = 'size-10' }: AvatarProps) {
  if (url === null) {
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
      className={`shrink-0 rounded-full bg-elevated object-cover ${className}`}
    />
  )
}
