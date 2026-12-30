import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import {
  AVATAR_MAX_BYTES,
  AVATAR_TYPES,
  deleteAccount,
  deleteAccountErrorMessage,
  importErrorMessage,
  removeAvatar,
  requestImport,
  setSteam64Id,
  STEAM64_ID_PATTERN,
  steamIdErrorMessage,
  uploadAvatar,
  userKeys,
  withdrawConsent,
  type Me,
} from '../api/users'
import keycloak from '../keycloak'
import { Avatar } from './Avatar'

const buttonPrimary =
  'rounded-lg bg-accent px-4 py-2 font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50'
const buttonSecondary =
  'rounded-lg border border-border px-4 py-2 font-semibold transition-colors hover:bg-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50'
const buttonDanger =
  'rounded-lg border border-danger px-4 py-2 font-semibold text-danger transition-colors hover:bg-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:cursor-not-allowed disabled:opacity-50'

/** Turns an upload error from the user-service into a sentence for the user. */
function avatarErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 413) return 'That picture is too large (max 5 MB).'
    if (error.status === 415) return 'Use a JPEG, PNG or WebP picture.'
    if (error.status === 400) return 'That picture could not be read.'
    if (error.status === 409) return 'Accept data processing before uploading a picture.'
  }
  return 'Could not update your picture. Try again in a moment.'
}

interface ProfileCardProps {
  me: Me
  /** Keycloak username: shown only, never sent to or stored by the user-service. */
  username: string
  roles: string[]
  /** Turns the app's `me` query off (true) while the account is being deleted. */
  onDeletingAccount: (deleting: boolean) => void
}

/** The logged-in user's profile: picture (upload / remove), Steam64 ID (change) and privacy. */
export function ProfileCard({ me, username, roles, onDeletingAccount }: ProfileCardProps) {
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [editingSteamId, setEditingSteamId] = useState(false)
  const [steamIdInput, setSteamIdInput] = useState(me.steam64Id ?? '')
  const [steamIdError, setSteamIdError] = useState<string | null>(null)

  // Every successful change returns the updated user (or invalidates it), so the
  // header avatar and this card update together from the shared `me` query.
  const upload = useMutation({
    mutationFn: uploadAvatar,
    onSuccess: (updated) => queryClient.setQueryData(userKeys.me(), updated),
  })
  const remove = useMutation({
    mutationFn: removeAvatar,
    // DELETE returns no body (204), so refetch the profile: avatarUrl is now null.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userKeys.me() }),
  })
  const saveSteamId = useMutation({
    mutationFn: setSteam64Id,
    onSuccess: (updated) => {
      queryClient.setQueryData(userKeys.me(), updated)
      setEditingSteamId(false)
    },
  })

  function handleFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // so choosing the same file again still triggers a change
    if (!file) return

    // Quick feedback only; the service checks the real bytes again (never trust the client).
    if (!AVATAR_TYPES.includes(file.type)) {
      setFileError('Use a JPEG, PNG or WebP picture.')
      return
    }
    if (file.size > AVATAR_MAX_BYTES) {
      setFileError('That picture is too large (max 5 MB).')
      return
    }
    setFileError(null)
    upload.mutate(file)
  }

  function handleSteamIdSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = steamIdInput.trim()
    if (!STEAM64_ID_PATTERN.test(value)) {
      setSteamIdError('A Steam64 ID is 17 digits and starts with 7656119.')
      return
    }
    setSteamIdError(null)
    saveSteamId.mutate(value)
  }

  const pictureBusy = upload.isPending || remove.isPending
  const pictureError =
    fileError ??
    (upload.error ? avatarErrorMessage(upload.error) : null) ??
    (remove.error ? 'Could not remove your picture. Try again in a moment.' : null)
  const steamError =
    steamIdError ?? (saveSteamId.error ? steamIdErrorMessage(saveSteamId.error) : null)

  return (
    <section className="rounded-xl border border-border bg-card px-6 py-5 shadow-lg shadow-black/35">
      <h2 className="mb-4 text-xs font-semibold tracking-widest text-muted uppercase">Your profile</h2>

      <div className="mb-5 flex items-center gap-4">
        <Avatar url={me.avatarUrl} name={username} className="size-20 text-2xl" />
        <div className="min-w-0">
          {/* Rendered as text, never as HTML (XSS). */}
          <p className="truncate text-xl font-bold">{username}</p>
          <p className="text-sm text-muted">
            Member since {new Date(me.createdAt).toLocaleDateString()}
          </p>
          {roles.length > 0 && <p className="text-sm text-muted">Roles: {roles.join(', ')}</p>}
          <p className="text-sm text-muted">
            Data processing consent: {me.consentGiven ? 'given' : 'not given'}
          </p>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        <input
          ref={fileInput}
          type="file"
          accept={AVATAR_TYPES.join(',')}
          onChange={handleFileChosen}
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={pictureBusy}
          className={buttonPrimary}
        >
          {upload.isPending ? 'Uploading…' : 'Upload picture'}
        </button>
        <button
          type="button"
          onClick={() => remove.mutate()}
          disabled={pictureBusy || me.avatarUrl === null}
          className={buttonSecondary}
        >
          {remove.isPending ? 'Removing…' : 'Remove picture'}
        </button>
        {me.avatarUrl !== null && (
          // The full 512x512 picture in a new tab. The link is a temporary signed URL,
          // so it stops working after ~15 minutes (reloading the page gives a fresh one).
          // noreferrer: the storage server does not learn which page the user came from.
          <a href={me.avatarUrl} target="_blank" rel="noreferrer" className={buttonSecondary}>
            View picture
          </a>
        )}
      </div>
      {pictureError && (
        <p className="-mt-3 mb-5 text-sm text-danger" role="alert">
          {pictureError}
        </p>
      )}

      <div className="border-t border-border pt-4">
        <p className="mb-1 text-sm font-semibold">Steam64 ID</p>
        {editingSteamId ? (
          <form onSubmit={handleSteamIdSubmit} className="flex flex-col gap-2" noValidate>
            <label htmlFor="profile-steam64-id" className="sr-only">
              Steam64 ID
            </label>
            <input
              id="profile-steam64-id"
              value={steamIdInput}
              onChange={(event) => setSteamIdInput(event.target.value)}
              inputMode="numeric"
              autoComplete="off"
              maxLength={17}
              aria-invalid={steamError !== null}
              aria-describedby={steamError ? 'profile-steam64-id-error' : undefined}
              className="rounded-lg border border-border bg-elevated px-3 py-2 font-mono text-sm focus-visible:outline-2 focus-visible:outline-accent"
            />
            {steamError && (
              <p id="profile-steam64-id-error" className="text-sm text-danger" role="alert">
                {steamError}
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" disabled={saveSteamId.isPending} className={buttonPrimary}>
                {saveSteamId.isPending ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingSteamId(false)
                  setSteamIdInput(me.steam64Id ?? '')
                  setSteamIdError(null)
                  saveSteamId.reset()
                }}
                className={buttonSecondary}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-sm">{me.steam64Id}</span>
            <button
              type="button"
              onClick={() => setEditingSteamId(true)}
              className="text-sm font-semibold text-accent underline"
            >
              Change
            </button>
          </div>
        )}
      </div>

      <PrivacySection onDeletingAccount={onDeletingAccount} />
    </section>
  )
}

/** Import again, withdraw consent, delete the account. The last two ask for confirmation first. */
function PrivacySection({ onDeletingAccount }: Pick<ProfileCardProps, 'onDeletingAccount'>) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState<'withdraw' | 'delete' | null>(null)
  const [deleteInput, setDeleteInput] = useState('')

  const startImport = useMutation({ mutationFn: requestImport })
  const withdraw = useMutation({
    mutationFn: withdrawConsent,
    // The next step is now 'consent', so App shows the consent screen.
    onSuccess: (updated) => queryClient.setQueryData(userKeys.me(), updated),
  })
  const removeAccount = useMutation({
    mutationFn: async () => {
      // GET /users/me creates the user again, so none may run after the DELETE: turn the query off
      // and cancel a request that is already on its way.
      onDeletingAccount(true)
      await queryClient.cancelQueries({ queryKey: userKeys.me() })
      await deleteAccount()
    },
    // MapPick's data is gone. Keycloak's own page now asks the user to delete the login. If they
    // cancel there, they come back with a new, empty profile.
    onSuccess: () => void keycloak.login({ action: 'delete_account' }),
    onError: () => onDeletingAccount(false), // the account still exists
  })

  const busy = withdraw.isPending || removeAccount.isPending || removeAccount.isSuccess

  function closeConfirmation() {
    setConfirming(null)
    setDeleteInput('')
    withdraw.reset()
    removeAccount.reset()
  }

  function handleDeleteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (deleteInput === 'DELETE') {
      removeAccount.mutate()
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-4">
      <p className="mb-2 text-sm font-semibold">Privacy</p>

      {confirming === null && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => startImport.mutate()}
            disabled={startImport.isPending}
            className={buttonSecondary}
          >
            {startImport.isPending ? 'Starting…' : 'Import from Leetify'}
          </button>
          <button type="button" onClick={() => setConfirming('withdraw')} className={buttonSecondary}>
            Withdraw consent
          </button>
          <button type="button" onClick={() => setConfirming('delete')} className={buttonDanger}>
            Delete account
          </button>
        </div>
      )}
      {confirming === null && startImport.isSuccess && (
        <p className="mt-2 text-sm text-muted" role="status">
          Import started
        </p>
      )}
      {confirming === null && startImport.error && (
        <p className="mt-2 text-sm text-danger" role="alert">
          {importErrorMessage(startImport.error)}
        </p>
      )}

      {confirming === 'withdraw' && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted">
            Your Steam ID, profile picture and all stats are deleted. You can give consent again later.
          </p>
          {withdraw.isError && (
            <p className="text-sm text-danger" role="alert">
              Could not withdraw your consent. Try again in a moment.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => withdraw.mutate()} disabled={busy} className={buttonDanger}>
              {withdraw.isPending ? 'Withdrawing…' : 'Withdraw consent'}
            </button>
            <button type="button" onClick={closeConfirmation} disabled={busy} className={buttonSecondary}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {confirming === 'delete' && (
        <form onSubmit={handleDeleteSubmit} className="flex flex-col gap-2" noValidate>
          <p className="text-sm text-muted">
            All your MapPick data is deleted. This cannot be undone. After that, the login page asks you
            to confirm that your login is deleted too.
          </p>
          <label htmlFor="delete-account-confirm" className="text-sm font-semibold">
            Type DELETE to confirm
          </label>
          <input
            id="delete-account-confirm"
            value={deleteInput}
            onChange={(event) => setDeleteInput(event.target.value)}
            autoComplete="off"
            disabled={busy}
            aria-describedby={removeAccount.error ? 'delete-account-error' : undefined}
            className="rounded-lg border border-border bg-elevated px-3 py-2 font-mono text-sm focus-visible:outline-2 focus-visible:outline-accent"
          />
          {removeAccount.error && (
            <p id="delete-account-error" className="text-sm text-danger" role="alert">
              {deleteAccountErrorMessage(removeAccount.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || deleteInput !== 'DELETE'} className={buttonDanger}>
              {busy ? 'Deleting…' : 'Delete account'}
            </button>
            <button type="button" onClick={closeConfirmation} disabled={busy} className={buttonSecondary}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
