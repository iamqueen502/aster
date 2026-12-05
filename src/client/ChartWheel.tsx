import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { BodyKey, Chart, Placement } from '../shared/types'
import { glyphText, HOUSES, ORDINALS, PLANET_BY_KEY, SIGN_BY_INDEX, SIGNS } from '../shared/content'

export type Selection =
  | { kind: 'planet'; key: BodyKey }
  | { kind: 'sign'; index: number }
  | { kind: 'house'; index: number }

const CX = 320
const R_OUT = 302
const R_SIGN = 258
const R_HOUSE = 224
const R_PLANET = 196
const R_ASPECT = 116
/** Room for a glyph in each planet disc, and the ring spacing when they crowd. */
const PLANET_RADIUS = 13
const RING_GAP = 30
const CLUSTER_GAP = 10

const point = (radius: number, degrees: number) =>
  [CX + radius * Math.cos((degrees * Math.PI) / 180), CX - radius * Math.sin((degrees * Math.PI) / 180)] as const

const at = (radius: number, degrees: number) => {
  const [x, y] = point(radius, degrees)
  return { x, y }
}

/** The x1/y1/x2/y2 of a radial line between two radii. */
const spoke = (from: number, to: number, degrees: number) => {
  const start = at(from, degrees)
  const end = at(to, degrees)
  return { x1: start.x, y1: start.y, x2: end.x, y2: end.y }
}

function sector(rOut: number, rIn: number, from: number, to: number) {
  const [x1, y1] = point(rOut, from)
  const [x2, y2] = point(rOut, to)
  const [x3, y3] = point(rIn, to)
  const [x4, y4] = point(rIn, from)
  const large = to - from > 180 ? 1 : 0
  return `M ${x1} ${y1} A ${rOut} ${rOut} 0 ${large} 0 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 ${large} 1 ${x4} ${y4} Z`
}

const keyOf = (selection: Selection) =>
  selection.kind === 'planet'
    ? `planet:${selection.key}`
    : `${selection.kind}:${selection.index}`

const isSame = (a: Selection | null, b: Selection) => a !== null && keyOf(a) === keyOf(b)

/** What a screen reader hears when the selection changes, in the sector's own words. */
function announceSelection(chart: Chart, selection: Selection | null) {
  if (!selection) return ''
  if (selection.kind === 'sign') return `Selected: ${SIGN_BY_INDEX(selection.index).name} sign.`
  if (selection.kind === 'house')
    return `Selected: ${ORDINALS[selection.index - 1]} house, ${HOUSES[selection.index - 1]!.name}.`
  const body = chart.bodies.find((entry) => entry.key === selection.key)
  if (!body) return ''
  const house = body.house ? `, ${ORDINALS[body.house - 1]} house` : ''
  return `Selected: ${PLANET_BY_KEY[body.key].name} in ${SIGN_BY_INDEX(body.sign).name}${house}${body.retrograde ? ', retrograde' : ''}.`
}

export function ChartWheel({
  chart,
  selected,
  onSelect,
}: {
  chart: Chart
  selected: Selection | null
  onSelect: (selection: Selection) => void
}) {
  const reference = chart.ascendant?.lon ?? 0
  const angleOf = (lon: number) => 180 + (lon - reference)

  // Planets that share a longitude step inwards instead of piling up on one ring.
  const laid: { body: Placement; angle: number; radius: number }[] = []
  const ringAngles: number[][] = [[], [], []]
  for (const body of [...chart.bodies].sort((a, b) => a.lon - b.lon)) {
    const angle = angleOf(body.lon)
    const gapTo = (other: number) => Math.abs(((angle - other + 540) % 360) - 180)
    let ring = 0
    while (
      ring < ringAngles.length - 1 &&
      ringAngles[ring]!.some((other) => gapTo(other) < CLUSTER_GAP)
    )
      ring += 1
    ringAngles[ring]!.push(angle)
    laid.push({ body, angle, radius: R_PLANET - ring * RING_GAP })
  }

  const asc = chart.ascendant ? angleOf(chart.ascendant.lon) : null
  const mc = chart.midheaven ? angleOf(chart.midheaven.lon) : null
  const byKey = new Map(chart.bodies.map((body) => [body.key, body]))
  const sectorRefs = useRef<Record<string, SVGGElement | null>>({})
  const [announced, setAnnounced] = useState('')
  const firstSelection = useRef(true)

  // The selection the wheel opens on is already on screen, so only a change
  // is announced.
  useEffect(() => {
    if (firstSelection.current) {
      firstSelection.current = false
      return
    }
    setAnnounced(announceSelection(chart, selected))
  }, [chart, selected])

  // One tab stop for the whole wheel, with the arrow keys moving between its
  // sectors: dozens of stops would turn the wheel into a keyboard maze. The
  // order matches the drawing — signs, then houses, then planets.
  const targets: Selection[] = [
    ...SIGNS.map((sign) => ({ kind: 'sign', index: sign.index }) as Selection),
    ...(chart.houses ?? []).map((house) => ({ kind: 'house', index: house.index }) as Selection),
    ...laid.map(({ body }) => ({ kind: 'planet', key: body.key }) as Selection),
  ]
  const current = targets.findIndex((target) => isSame(selected, target))
  const stopKey = keyOf(targets[current === -1 ? 0 : current] ?? targets[0]!)

  function stepSector(event: KeyboardEvent<SVGGElement>) {
    const at = targets.findIndex((target) => isSame(selected, target))
    let next: number | undefined
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      next = at === -1 ? 0 : (at + 1) % targets.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = at === -1 ? targets.length - 1 : (at + targets.length - 1) % targets.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = targets.length - 1
    if (next === undefined) return
    event.preventDefault()
    onSelect(targets[next]!)
    sectorRefs.current[keyOf(targets[next]!)]?.focus()
  }

  const activate = (selection: Selection, label: string) => ({
    role: 'button' as const,
    'aria-label': label,
    'aria-pressed': isSame(selected, selection),
    tabIndex: keyOf(selection) === stopKey ? 0 : -1,
    ref: (node: SVGGElement | null) => {
      sectorRefs.current[keyOf(selection)] = node
    },
    onClick: () => onSelect(selection),
    onKeyDown: (event: KeyboardEvent<SVGGElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        onSelect(selection)
        return
      }
      stepSector(event)
    },
  })

  return (
    <figure className="wheel-figure">
      <svg
        viewBox="0 0 640 640"
        className="wheel"
        role="group"
        aria-label={`Birth chart wheel. ${chart.bodies
          .map((body) => `${PLANET_BY_KEY[body.key].name} in ${SIGN_BY_INDEX(body.sign).name}`)
          .join(', ')}.`}
      >
        <circle cx={CX} cy={CX} r={R_OUT} className="wheel-ring" />
        <circle cx={CX} cy={CX} r={R_SIGN} className="wheel-ring faint" />
        <circle cx={CX} cy={CX} r={R_HOUSE} className="wheel-ring faint" />
        <circle cx={CX} cy={CX} r={R_ASPECT} className="wheel-ring faint" />

        {chart.aspects.map((aspect, index) => {
          if (aspect.type === 'conjunction') return null
          const a = byKey.get(aspect.a)!
          const b = byKey.get(aspect.b)!
          const [x1, y1] = point(R_ASPECT, angleOf(a.lon))
          const [x2, y2] = point(R_ASPECT, angleOf(b.lon))
          return (
            <line
              key={`${aspect.a}-${aspect.b}-${index}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              className={`wheel-aspect aspect-${aspect.type}`}
              style={{ opacity: Math.max(0.18, 0.85 - aspect.orb / 12) }}
            />
          )
        })}

        {SIGNS.map((sign) => {
          const from = angleOf(sign.index * 30)
          const to = from + 30
          const active = isSame(selected, { kind: 'sign', index: sign.index })
          const [gx, gy] = point(288, from + 15)
          return (
            <g key={sign.name} {...activate({ kind: 'sign', index: sign.index }, `${sign.name} sign`)}>
              <path
                d={sector(R_OUT, R_SIGN, from, to)}
                className={`wheel-sign element-${sign.element}${active ? ' is-selected' : ''}`}
              >
                <title>{sign.name}</title>
              </path>
              <text x={gx} y={gy} className="wheel-glyph" textAnchor="middle" dominantBaseline="central">
                {glyphText(sign.glyph)}
              </text>
            </g>
          )
        })}

        {Array.from({ length: 72 }, (_, tick) => {
          const degrees = tick * 5
          const angle = angleOf(degrees)
          const inner = degrees % 30 === 0 ? R_SIGN : degrees % 10 === 0 ? R_OUT - 10 : R_OUT - 6
          const [x1, y1] = point(R_OUT, angle)
          const [x2, y2] = point(inner, angle)
          return <line key={tick} x1={x1} y1={y1} x2={x2} y2={y2} className="wheel-tick" />
        })}

        {chart.houses?.map((house) => {
          const from = angleOf(house.sign * 30)
          const [hx, hy] = point((R_HOUSE + R_SIGN) / 2, from + 15)
          const active = isSame(selected, { kind: 'house', index: house.index })
          const [cx1, cy1] = point(R_SIGN, from)
          const [cx2, cy2] = point(R_HOUSE, from)
          const name = `${ORDINALS[house.index - 1]} house, ${HOUSES[house.index - 1]!.name}`
          return (
            <g key={house.index} {...activate({ kind: 'house', index: house.index }, name)}>
              <line x1={cx1} y1={cy1} x2={cx2} y2={cy2} className="wheel-cusp" />
              <circle
                cx={hx}
                cy={hy}
                r={15}
                className={`wheel-house${active ? ' is-selected' : ''}`}
              >
                <title>{`${HOUSES[house.index - 1]!.name} — the ${house.index} house`}</title>
              </circle>
              <text x={hx} y={hy} className="wheel-house-number" textAnchor="middle" dominantBaseline="central">
                {house.index}
              </text>
            </g>
          )
        })}

        {laid.map(({ body, angle, radius }) => {
          const [x, y] = point(radius, angle)
          const active = isSame(selected, { kind: 'planet', key: body.key })
          const planet = PLANET_BY_KEY[body.key]
          const label = `${planet.name} in ${SIGN_BY_INDEX(body.sign).name}${body.retrograde ? ', retrograde' : ''}`
          return (
            <g key={body.key} {...activate({ kind: 'planet', key: body.key }, label)}>
              <circle
                cx={x}
                cy={y}
                r={PLANET_RADIUS}
                className={`wheel-planet${active ? ' is-selected' : ''}${body.retrograde ? ' is-retro' : ''}`}
              >
                <title>{`${planet.name} in ${SIGN_BY_INDEX(body.sign).name} at ${body.degree.toFixed(1)}°${body.retrograde ? ', retrograde' : ''}`}</title>
              </circle>
              <text x={x} y={y} className="wheel-planet-glyph" textAnchor="middle" dominantBaseline="central">
                {glyphText(planet.glyph)}
              </text>
            </g>
          )
        })}

        {asc !== null && (
          <g className="wheel-angle">
            <line {...spoke(R_ASPECT + 8, R_OUT, asc)} className="wheel-angle-line" />
            <text
              {...at(R_ASPECT - 6, asc)}
              className="wheel-angle-label"
              textAnchor="middle"
              dominantBaseline="central"
            >
              ASC
            </text>
          </g>
        )}
        {mc !== null && (
          <line {...spoke(R_HOUSE, R_OUT, mc)} className="wheel-angle-line faint" />
        )}
      </svg>
      <div className="wheel-legend" role="group" aria-label="Signs">
        {SIGNS.map((sign) => {
          const active = isSame(selected, { kind: 'sign', index: sign.index })
          return (
            <button
              key={sign.name}
              type="button"
              className={`legend-item element-${sign.element}${active ? ' is-active' : ''}`}
              aria-pressed={active}
              onClick={() => onSelect({ kind: 'sign', index: sign.index })}
            >
              <span aria-hidden="true">{glyphText(sign.glyph)}</span>
              {sign.name}
            </button>
          )
        })}
      </div>
      <p role="status" aria-atomic="true" className="visually-hidden">
        {announced}
      </p>
      <figcaption className="wheel-caption">
        Click a sign, house or planet — the exact degree is in the card. Dashed rings are retrograde.{' '}
        {chart.ascendant ? 'The Ascendant is the line on the left.' : 'No birth time, so no Ascendant or houses.'}
      </figcaption>
    </figure>
  )
}
