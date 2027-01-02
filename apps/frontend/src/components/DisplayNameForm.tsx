import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { displayNameErrorMessage, isDisplayNameLength, setDisplayName, userKeys } from '../api/users'
import { ActionButton } from './FriendRow'

interface DisplayNameFormProps {
  /** Filled in until the user types. Nothing is saved before they press the button. */
  suggestion: string
  submitLabel: string
  /** Runs when the name is saved, just before the page shows it. */
  onSaved: () => void
  /** Shows a Cancel button. Left out on the first visit: there is nothing to go back to. */
  onCancel?: () => void
  /** Shown between the field and the button. */
  children?: ReactNode
}

/** The display name field: used on the first visit and under "Change". */
export function DisplayNameForm({ suggestion, submitLabel, onSaved, onCancel, children }: DisplayNameFormProps) {
  const queryClient = useQueryClient()
  const id = useId()
  // null = not typed yet: then the suggestion is shown, also when it arrives after the first render.
  const [input, setInput] = useState<string | null>(null)
  const [lengthError, setLengthError] = useState(false)
  const name = input ?? suggestion

  const save = useMutation({
    mutationFn: setDisplayName,
    onSuccess: me => {
      onSaved()
      // The answer is the whole profile, so the new name shows at once.
      queryClient.setQueryData(userKeys.me(), me)
    },
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (save.isPending) return
    save.reset()
    const valid = isDisplayNameLength(name)
    setLengthError(!valid)
    if (valid) save.mutate(name)
  }

  const error = lengthError
    ? 'Your name must be 2 to 24 characters.'
    : save.isError
      ? displayNameErrorMessage(save.error)
      : null

  return (
    <form onSubmit={handleSubmit} noValidate>
      <label htmlFor={id} className="mb-2 block font-semibold">
        What should your friends see?
      </label>
      <input
        id={id}
        value={name}
        onChange={event => setInput(event.target.value)}
        autoComplete="off"
        autoFocus={onCancel !== undefined} // opened with "Change": the user asked for this field
        aria-invalid={error !== null}
        aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
        className="well min-h-11.5 w-full border border-muted/60 px-3.5 text-base focus-visible:outline-2 focus-visible:outline-accent"
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <p id={`${id}-hint`} className="mt-2 text-sm text-muted">
        Your display name, 2 to 24 characters. You can change it later.
      </p>
      {children}
      <div className="mt-6 flex flex-wrap gap-2.5">
        <ActionButton type="submit" variant="primary" size="large" busy={save.isPending}>
          {save.isPending ? 'Saving…' : submitLabel}
        </ActionButton>
        {onCancel && (
          <ActionButton size="large" onClick={onCancel}>
            Cancel
          </ActionButton>
        )}
      </div>
    </form>
  )
}
