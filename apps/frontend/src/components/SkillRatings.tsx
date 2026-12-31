import type { SkillRatings as SkillRatingsData } from '../api/stats'
import { formatRating, formatSkillScore } from '../maps'

// "How you play": Leetify's skill ratings, each shown on Leetify's own scale (see maps.ts).

/** 0–100 scores, drawn with a bar. */
const SCORES = [
  { key: 'aim', label: 'Aim' },
  { key: 'positioning', label: 'Positioning' },
  { key: 'utility', label: 'Utility' },
] as const

/** Raw ratings (e.g. 0.14), shown as signed numbers (+14.00). */
const RATINGS = [
  { key: 'opening', label: 'Opening duels' },
  { key: 'clutch', label: 'Clutching' },
  { key: 'ctLeetify', label: 'CT side' },
  { key: 'tLeetify', label: 'T side' },
] as const

/** True when Leetify sent at least one skill rating. */
function hasSkillRatings(ratings: SkillRatingsData): boolean {
  return [...SCORES, ...RATINGS].some(({ key }) => ratings[key] !== null)
}

/** Aim, positioning and utility with a bar, then four signed ratings. Hidden if all are missing. */
export function SkillRatings({ ratings }: { ratings: SkillRatingsData }) {
  if (!hasSkillRatings(ratings)) {
    return null
  }

  return (
    <section className="min-w-0 flex-[999_1_460px]">
      <h2 className="mt-11 mb-3.5 text-2xl font-bold tracking-tight">How you play</h2>
      <dl className="panel px-7 py-6.5 tabular-nums">
        <div className="grid gap-5">
          {SCORES.map(({ key, label }) => {
            const value = ratings[key]
            return (
              <div key={key}>
                <div className="flex items-baseline justify-between">
                  <dt className="text-text/80">{label}</dt>
                  <dd className="text-xl font-extrabold">{formatSkillScore(value)}</dd>
                </div>
                {/* Decoration: the number says it all. Clamped, so a value outside 0–100 can't overflow. */}
                <div aria-hidden="true" className="well mt-2 h-2">
                  <div
                    className="h-2 rounded bg-muted"
                    style={{ width: `${value === null ? 0 : Math.min(100, Math.max(0, value))}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
        <div className="mt-6.5 grid grid-cols-[repeat(auto-fit,minmax(118px,1fr))] gap-x-6 gap-y-5 border-t border-raised-border pt-6">
          {RATINGS.map(({ key, label }) => (
            <div key={key}>
              <dt className="text-muted">{label}</dt>
              <dd className="mt-0.5 text-[26px] font-extrabold tracking-tight">{formatRating(ratings[key])}</dd>
            </div>
          ))}
        </div>
      </dl>
    </section>
  )
}
