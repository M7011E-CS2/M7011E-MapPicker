import type { MapStats } from '../api/stats'
import { mapLabel } from '../maps'

// "Performance" here means average damage per round (ADR), which stats-service computes from
// raw counts. We don't combine numbers into a score of our own and never average Leetify ratings.

interface PerformanceSectionProps {
  /** Ranked maps, best win rate first (from rankMaps). */
  ranked: MapStats[]
}

/** A ranked map that has damage data. */
interface ChartMap {
  mapName: string
  label: string
  winrate: number
  adr: number
  matches: number
}

const ADR_TEXT_COLOUR = '#8fc0ff'
const ADR_DOT_COLOUR = '#6aa9f7'

// Chart geometry, in viewBox units (the SVG scales to its box).
const WIDTH = 800
const HEIGHT = 410
const PLOT = { left: 60, right: 790, top: 10, bottom: 350 }
/** The dot of the map with the most matches. Dot AREA grows with matches, so radius ~ sqrt. */
const MAX_RADIUS = 27
const MIN_RADIUS = 6
/** Rough size of the map labels (font-size 19) and corner captions (16), to avoid overlaps. */
const LABEL_CHAR_WIDTH = 11
const LABEL_HEIGHT = 22
const CAPTION_CHAR_WIDTH = 8.5
const CAPTION_HEIGHT = 20
/** Space between a dot and its label. */
const LABEL_GAP = 6

/** An axis-aligned rectangle in viewBox units. */
interface Box {
  x: number
  y: number
  width: number
  height: number
}

interface Dot {
  cx: number
  cy: number
  r: number
}

/** Where to draw one label: SVG text position and anchor, plus the box it covers. */
interface LabelPlacement {
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
  box: Box
  /** A thin line from the dot to the label, when the label had to move away from its dot. */
  leader: { x1: number; y1: number; x2: number; y2: number } | null
}

function boxesOverlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** True if the circle touches the box: the box's closest point to the centre is within r. */
function dotTouchesBox(dot: Dot, box: Box): boolean {
  const closestX = Math.min(Math.max(dot.cx, box.x), box.x + box.width)
  const closestY = Math.min(Math.max(dot.cy, box.y), box.y + box.height)
  return (dot.cx - closestX) ** 2 + (dot.cy - closestY) ** 2 < dot.r ** 2
}

function insidePlot(box: Box): boolean {
  return box.x >= PLOT.left && box.x + box.width <= PLOT.right && box.y >= PLOT.top && box.y + box.height <= PLOT.bottom
}

/** How far a label may be pushed out from its dot when the spots next to it are taken. */
const LABEL_PUSH_STEPS = [0, 22, 44, 66]

/**
 * The places a label can go: right of the dot, left, above, below, first right next to the dot,
 * then further away (`push` more units out).
 */
function candidatePlacements(dot: Dot, width: number, push: number): LabelPlacement[] {
  const { cx, cy, r } = dot
  const gap = r + LABEL_GAP + push
  const half = LABEL_HEIGHT / 2
  const withLeader = push > 0
  // Text y is the baseline, about 7 units below the middle of the text.
  return [
    {
      x: cx + gap, y: cy + 7, anchor: 'start',
      box: { x: cx + gap, y: cy - half, width, height: LABEL_HEIGHT },
      leader: withLeader ? { x1: cx + r, y1: cy, x2: cx + gap - 3, y2: cy } : null,
    },
    {
      x: cx - gap, y: cy + 7, anchor: 'end',
      box: { x: cx - gap - width, y: cy - half, width, height: LABEL_HEIGHT },
      leader: withLeader ? { x1: cx - r, y1: cy, x2: cx - gap + 3, y2: cy } : null,
    },
    {
      x: cx, y: cy - gap - 5, anchor: 'middle',
      box: { x: cx - width / 2, y: cy - gap - LABEL_HEIGHT, width, height: LABEL_HEIGHT },
      leader: withLeader ? { x1: cx, y1: cy - r, x2: cx, y2: cy - gap } : null,
    },
    {
      x: cx, y: cy + gap + 16, anchor: 'middle',
      box: { x: cx - width / 2, y: cy + gap, width, height: LABEL_HEIGHT },
      leader: withLeader ? { x1: cx, y1: cy + r, x2: cx, y2: cy + gap } : null,
    },
  ]
}

/**
 * Places the labels one by one (best map first). Each takes the first candidate that stays inside
 * the plot and covers no other dot, no label placed before it and no corner caption. Spots next
 * to the dot are tried before spots further away. If nothing fits, it goes right of the dot
 * anyway: a rare overlap is better than a missing name.
 */
function placeLabels(dots: Dot[], labels: string[], obstacles: Box[]): LabelPlacement[] {
  const taken: Box[] = [...obstacles]
  return dots.map((dot, index) => {
    const width = labels[index].length * LABEL_CHAR_WIDTH
    const candidates = LABEL_PUSH_STEPS.flatMap(push => candidatePlacements(dot, width, push))
    const otherDots = dots.filter((_, other) => other !== index)
    const free = candidates.find(
      candidate =>
        insidePlot(candidate.box) &&
        !taken.some(box => boxesOverlap(box, candidate.box)) &&
        !otherDots.some(other => dotTouchesBox(other, candidate.box)),
    )
    const placement = free ?? candidates[0]
    taken.push(placement.box)
    return placement
  })
}

/** The four corner captions, which the map labels must not cover. */
const CORNER_CAPTIONS: { text: string; x: number; y: number; anchor: 'start' | 'end' }[] = [
  { text: 'You win and play well', x: PLOT.right - 14, y: PLOT.top + 25, anchor: 'end' },
  { text: 'You play well but lose', x: PLOT.left + 14, y: PLOT.top + 25, anchor: 'start' },
  { text: 'You win on quieter games', x: PLOT.right - 14, y: PLOT.bottom - 13, anchor: 'end' },
  { text: 'You lose and struggle', x: PLOT.left + 14, y: PLOT.bottom - 13, anchor: 'start' },
]

function captionBox(caption: (typeof CORNER_CAPTIONS)[number]): Box {
  const width = caption.text.length * CAPTION_CHAR_WIDTH
  return {
    x: caption.anchor === 'end' ? caption.x - width : caption.x,
    y: caption.y - CAPTION_HEIGHT + 5,
    width,
    height: CAPTION_HEIGHT,
  }
}

/** Win rate axis: always includes 50%, padded by 5 points, rounded out to whole 10%s. */
function winrateRange(maps: ChartMap[]): { min: number; max: number } {
  const rates = maps.map(map => map.winrate)
  const min = Math.floor((Math.min(...rates, 0.5) - 0.05) * 10) / 10
  const max = Math.ceil((Math.max(...rates, 0.5) + 0.05) * 10) / 10
  return { min: Math.max(0, min), max: Math.min(1, max) }
}

/** ADR axis: padded by 3, rounded out to the tick step. */
function adrRange(maps: ChartMap[]): { min: number; max: number; step: number } {
  const adrs = maps.map(map => map.adr)
  const low = Math.min(...adrs) - 3
  const high = Math.max(...adrs) + 3
  const step = high - low > 40 ? 10 : 5
  return { min: Math.floor(low / step) * step, max: Math.ceil(high / step) * step, step }
}

/** Numbers from `min` to `max` (inclusive) in steps of `step`, without floating-point drift. */
function ticks(min: number, max: number, step: number): number[] {
  const result: number[] = []
  const count = Math.round((max - min) / step)
  for (let i = 0; i <= count; i++) {
    result.push(Math.round((min + i * step) * 1000) / 1000)
  }
  return result
}

/** Where you win and where you deal the most damage, as text and a scatter chart. */
export function PerformanceSection({ ranked }: PerformanceSectionProps) {
  const maps: ChartMap[] = ranked
    .filter(map => map.averageDamagePerRound !== null)
    .map(map => ({
      mapName: map.mapName,
      label: mapLabel(map.mapName),
      winrate: map.winrate,
      adr: map.averageDamagePerRound as number, // not null: filtered above
      matches: map.matches,
    }))

  // One map (or none) makes no comparison.
  if (maps.length < 2) {
    return null
  }

  // Same map as the banner: the first ranked map. Highest ADR: among maps with damage data.
  const bestWin = ranked[0]
  const bestAdr = maps.reduce((best, map) => (map.adr > best.adr ? map : best))
  const sameMap = bestWin.mapName === bestAdr.mapName
  const bestWinLabel = mapLabel(bestWin.mapName)
  const bestWinPercent = Math.round(bestWin.winrate * 100)
  const bestAdrWinPercent = Math.round(bestAdr.winrate * 100)

  // The player's average ADR: each map's ADR weighted by how many matches it has.
  const totalMatches = maps.reduce((sum, map) => sum + map.matches, 0)
  const averageAdr = maps.reduce((sum, map) => sum + map.adr * map.matches, 0) / totalMatches
  const mostMatches = Math.max(...maps.map(map => map.matches))

  const x = winrateRange(maps)
  const y = adrRange(maps)
  const toX = (winrate: number) =>
    PLOT.left + ((winrate - x.min) / (x.max - x.min)) * (PLOT.right - PLOT.left)
  const toY = (adr: number) => PLOT.bottom - ((adr - y.min) / (y.max - y.min)) * (PLOT.bottom - PLOT.top)
  const radius = (matches: number) => Math.max(MIN_RADIUS, MAX_RADIUS * Math.sqrt(matches / mostMatches))

  const dotColour = (map: ChartMap) => {
    if (map.mapName === bestWin.mapName) return 'var(--color-accent)'
    if (map.mapName === bestAdr.mapName) return ADR_DOT_COLOUR
    return 'var(--color-muted)'
  }

  const chartLabel = sameMap
    ? `Chart of maps by win rate and damage per round. ${bestWinLabel} has both the highest win rate and the highest damage.`
    : `Chart of maps by win rate and damage per round. ${bestWinLabel} has the highest win rate, ${bestAdr.label} the highest damage.`

  const xTicks = ticks(x.min, x.max, 0.1)
  // Skip ADR ticks right at the plot edges, where they would touch the corner labels.
  const yTicks = ticks(y.min, y.max, y.step).filter(value => value > y.min && value < y.max)
  const midX = toX(0.5)
  const dots: Dot[] = maps.map(map => ({ cx: toX(map.winrate), cy: toY(map.adr), r: radius(map.matches) }))
  const labels = placeLabels(
    dots,
    maps.map(map => map.label),
    CORNER_CAPTIONS.map(captionBox),
  )
  const averageY = toY(averageAdr)

  return (
    <section>
      <h2 className="mb-3.5 text-2xl font-bold tracking-tight">Where you win and where you play best</h2>
      <div className="flex flex-wrap gap-x-10 gap-y-7 rounded-xl bg-elevated px-7 pt-7 pb-6">
        <div className="flex flex-[1_1_250px] flex-col gap-6">
          {sameMap ? (
            <div>
              <p className="text-muted">Highest win rate and best performance</p>
              <p className="text-3xl leading-tight font-extrabold tracking-tight text-accent">{bestWinLabel}</p>
              <p className="mt-1 text-text/80">
                You win {bestWinPercent}% of your matches here and deal the most damage, {bestAdr.adr.toFixed(1)}{' '}
                per round.
              </p>
            </div>
          ) : (
            <>
              <div>
                <p className="text-muted">Highest win rate</p>
                <p className="text-3xl leading-tight font-extrabold tracking-tight text-accent">{bestWinLabel}</p>
                <p className="mt-1 text-text/80">You win {bestWinPercent}% of your matches.</p>
              </div>
              <div>
                <p className="text-muted">Best performance</p>
                <p
                  className="text-3xl leading-tight font-extrabold tracking-tight"
                  style={{ color: ADR_TEXT_COLOUR }}
                >
                  {bestAdr.label}
                </p>
                <p className="mt-1 text-text/80">
                  You deal {bestAdr.adr.toFixed(1)} damage per round, but only win {bestAdrWinPercent}% of your matches.
                </p>
              </div>
            </>
          )}
        </div>

        <figure className="m-0 min-w-0 flex-[999_1_480px]">
          {/* At least 560 px wide so labels stay readable; scrolls sideways in its own box on a phone. */}
          <div
            role="region"
            aria-label="Chart, scrolls sideways"
            tabIndex={0}
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-accent"
          >
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              role="img"
              aria-label={chartLabel}
              className="block h-auto w-full min-w-140 font-sans"
            >
              <rect
                x={PLOT.left}
                y={PLOT.top}
                width={PLOT.right - PLOT.left}
                height={PLOT.bottom - PLOT.top}
                fill="var(--color-card)"
              />
              {/* 50% win rate and the player's average ADR split the plot into four parts. */}
              <path
                d={`M${midX} ${PLOT.top}V${PLOT.bottom}M${PLOT.left} ${averageY}H${PLOT.right}`}
                stroke="#565e72"
                strokeWidth="1.5"
                fill="none"
              />

              <g fontSize="16" fill="var(--color-muted)">
                {CORNER_CAPTIONS.map(caption => (
                  <text key={caption.text} x={caption.x} y={caption.y} textAnchor={caption.anchor}>
                    {caption.text}
                  </text>
                ))}

                {xTicks.map((value, index) => {
                  const anchor = index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle'
                  return (
                    <text key={value} x={toX(value)} y={PLOT.bottom + 24} textAnchor={anchor}>
                      {Math.round(value * 100)}%
                    </text>
                  )
                })}
                <text x={(PLOT.left + PLOT.right) / 2} y={HEIGHT - 8} textAnchor="middle">Win rate</text>

                {yTicks.map(value => (
                  <text key={value} x={PLOT.left - 10} y={toY(value) + 5} textAnchor="end">
                    {value}
                  </text>
                ))}
                <text
                  x="15"
                  y={(PLOT.top + PLOT.bottom) / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 15 ${(PLOT.top + PLOT.bottom) / 2})`}
                >
                  Damage per round
                </text>
              </g>

              {/* All dots first, then all labels, so no dot is drawn over a label. */}
              {/* The outline in the plot colour keeps overlapping dots apart. */}
              {maps.map((map, index) => (
                <circle
                  key={map.mapName}
                  {...dots[index]}
                  fill={dotColour(map)}
                  stroke="var(--color-card)"
                  strokeWidth="2"
                />
              ))}
              {labels.map(
                (label, index) =>
                  label.leader && (
                    <line key={maps[index].mapName} {...label.leader} stroke="var(--color-muted)" strokeWidth="1.5" />
                  ),
              )}
              {maps.map((map, index) => {
                const label = labels[index]
                return (
                    <text
                      key={map.mapName}
                      x={label.x}
                      y={label.y}
                      textAnchor={label.anchor}
                      fontSize="19"
                      fontWeight="700"
                      fill="var(--color-text)"
                    >
                      {map.label}
                    </text>
                )
              })}
            </svg>
          </div>
          <figcaption className="mt-1 pl-[7%] text-sm text-muted">
            A bigger dot means more matches. The horizontal line is your average.
          </figcaption>
        </figure>
      </div>
    </section>
  )
}
