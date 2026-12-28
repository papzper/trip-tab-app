import { useMemo, useState } from 'react'
import { T } from '../i18n'
import { money } from '../lib/format'
import { debtGraph } from '../lib/settle'

// Who owes whom, as a picture. Two views of the same debts:
//  - "before": what each pair owes each other once the two directions cancel,
//    people round a circle
//  - "after":  the fewest transfers from settlePlan, payers in a column on the
//    left and receivers on the right, so it stays readable for a big trip
// Each person's net (receive / pay) is the same in both, which is the point:
// netting only cuts how many transfers it takes.
const W = 320
const R = 20 // node radius
const LABEL = 36 // room for name + net under (or over) a dot
const TAG_H = 22

function pairNets(expenses) {
  const sum = new Map()
  for (const e of debtGraph(expenses).values()) {
    const [a, b] = e.from < e.to ? [e.from, e.to] : [e.to, e.from]
    const k = a + '|' + b
    sum.set(k, (sum.get(k) || 0) + (e.from === a ? e.cap : -e.cap))
  }
  const out = []
  for (const [k, v] of sum) {
    const [a, b] = k.split('|')
    if (v > 0) out.push({ from: a, to: b, amount: v })
    else if (v < 0) out.push({ from: b, to: a, amount: -v })
  }
  return out
}

// first letter for the dot, skipping Thai vowels written before the consonant
function initialOf(name) {
  const t = (name || '?').trim().replace(/^[เแโใไ]/, '')
  return t.charAt(0).toUpperCase() || '?'
}

// ---- layouts: -> { pos: {id: {x, y, above}}, edge(t) -> {d, mid} } ----

// round an ellipse from the top; the viewer comes first, so sits on top.
// Names go on the outside: above the dot for the top half.
function circleLayout(ids) {
  const n = ids.length
  const pos = {}
  if (n === 2) {
    pos[ids[0]] = { x: 64, y: 0, above: false }
    pos[ids[1]] = { x: W - 64, y: 0, above: false }
  } else {
    const rx = n <= 4 ? 112 : 118
    const ry = n === 3 ? 70 : n === 4 ? 100 : 66 + n * 12
    ids.forEach((id, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
      const y = ry * Math.sin(a)
      pos[id] = { x: W / 2 + rx * Math.cos(a), y, above: y < -1 }
    })
  }
  const edge = (t) => {
    const p1 = pos[t.from]
    const p2 = pos[t.to]
    const dx = p2.x - p1.x
    const dy = p2.y - p1.y
    const len = Math.hypot(dx, dy) || 1
    // bend a little to the right of the direction of travel
    const bend = len * 0.14
    const c = { x: (p1.x + p2.x) / 2 - (dy / len) * bend, y: (p1.y + p2.y) / 2 + (dx / len) * bend }
    const trim = (from, to, by) => {
      const vx = to.x - from.x
      const vy = to.y - from.y
      const l = Math.hypot(vx, vy) || 1
      return { x: from.x + (vx / l) * by, y: from.y + (vy / l) * by }
    }
    const s = trim(p1, c, R + 3)
    const e = trim(p2, c, R + 7)
    return {
      d: `M${s.x.toFixed(1)},${s.y.toFixed(1)} Q${c.x.toFixed(1)},${c.y.toFixed(1)} ${e.x.toFixed(1)},${e.y.toFixed(1)}`,
      mid: { x: 0.25 * s.x + 0.5 * c.x + 0.25 * e.x, y: 0.25 * s.y + 0.5 * c.y + 0.25 * e.y }
    }
  }
  return { pos, edge }
}

// payers left, receivers right, biggest first
function columnLayout(transfers, net, viewerId) {
  const left = [...new Set(transfers.map((t) => t.from))]
  const right = [...new Set(transfers.map((t) => t.to))]
  const order = (a, b) => (a === viewerId ? -1 : b === viewerId ? 1 : Math.abs(net[b] || 0) - Math.abs(net[a] || 0))
  left.sort(order)
  right.sort(order)
  const step = 2 * R + LABEL + 12
  const rows = Math.max(left.length, right.length)
  const pos = {}
  const place = (list, x) => {
    const pad = ((rows - list.length) * step) / 2
    list.forEach((id, i) => (pos[id] = { x, y: pad + i * step, above: false }))
  }
  place(left, 62)
  place(right, W - 62)
  const edge = (t) => {
    const a = pos[t.from]
    const b = pos[t.to]
    const x1 = a.x + R + 3
    const x2 = b.x - R - 7
    const mx = (x1 + x2) / 2
    // the amount sits near the sender (30% along), so it's clear whose it is
    const k = 0.3
    const u = 1 - k
    const x = u ** 3 * x1 + 3 * u * u * k * mx + 3 * u * k * k * mx + k ** 3 * x2
    const y = a.y + (b.y - a.y) * (3 * u * k * k + k ** 3)
    return { d: `M${x1},${a.y} C${mx},${a.y} ${mx},${b.y} ${x2},${b.y}`, mid: { x, y } }
  }
  return { pos, edge }
}

// push amount tags apart so none sit on top of each other
function spreadTags(tags) {
  const list = [...tags].sort((a, b) => a.y - b.y)
  for (let pass = 0; pass < 6; pass++) {
    let moved = false
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        const overlapX = Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2
        const gap = b.y - a.y
        if (overlapX && gap < TAG_H + 2) {
          const push = (TAG_H + 2 - gap) / 2
          a.y -= push
          b.y += push
          moved = true
        }
      }
    }
    if (!moved) break
  }
  return tags
}

// real: the report's version. "transfers" are then the money that actually moved,
// the tabs read "ตอนเริ่ม / โอนจริง", it opens on the start, and the names in the
// second view show what each person really sent or got.
export default function SettleDiagram({ expenses, transfers, members, viewerId, nameOf, colorOf, currency, real = false }) {
  const before = useMemo(() => pairNets(expenses), [expenses])
  const [view, setView] = useState(real ? 'before' : 'after')
  const [focus, setFocus] = useState(null)
  const byId = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m])), [members])

  const net = useMemo(() => {
    const n = {}
    before.forEach((t) => {
      n[t.from] = (n[t.from] || 0) - t.amount
      n[t.to] = (n[t.to] || 0) + t.amount
    })
    return n
  }, [before])

  const circleIds = useMemo(() => {
    const seen = new Set()
    before.forEach((t) => (seen.add(t.from), seen.add(t.to)))
    return members
      .filter((m) => seen.has(m.id))
      .map((m) => m.id)
      .sort((a, b) => (a === viewerId ? -1 : b === viewerId ? 1 : 0))
  }, [before, members, viewerId])

  // in the report's second view: what each person really sent (-) or got (+)
  const moved = {}
  if (real) transfers.forEach((t) => {
    moved[t.from] = (moved[t.from] || 0) - t.amount
    moved[t.to] = (moved[t.to] || 0) + t.amount
  })

  if (circleIds.length < 2 || !before.length) return null
  const same = before.length === transfers.length && before.every((b) => transfers.some((t) => t.from === b.from && t.to === b.to && t.amount === b.amount))
  const showBefore = view === 'before' || same || !transfers.length
  const shown = showBefore ? before : transfers
  const nodeNet = real && !showBefore ? moved : net
  const { pos, edge } = showBefore ? circleLayout(circleIds) : columnLayout(transfers, nodeNet, viewerId)
  const ids = Object.keys(pos)
  // with many people round the circle, names only: the nets are in the other view
  const compact = showBefore && ids.length > 4

  // too many arrows to read at once: show one person's at a time, starting with the viewer
  const busy = shown.length > 6
  const active = focus && pos[focus] ? focus : busy ? (pos[viewerId] ? viewerId : ids[0]) : null
  const touches = (t) => !active || t.from === active || t.to === active
  const maxAmt = Math.max(...shown.map((t) => t.amount), 1)
  const edges = shown.map((t) => ({ t, ...edge(t), mine: t.from === viewerId || t.to === viewerId }))
  const tags = spreadTags(
    edges.filter((e) => !busy || touches(e.t)).map((e) => {
      const label = money(e.t.amount, currency)
      return { e, label, x: e.mid.x, y: e.mid.y, w: label.length * 7 + 14 }
    })
  )

  // fit the viewBox to what's drawn
  let top = Infinity
  let bottom = -Infinity
  Object.values(pos).forEach((p) => {
    const lab = compact ? 20 : LABEL
    top = Math.min(top, p.above ? p.y - R - lab : p.y - R)
    bottom = Math.max(bottom, p.above ? p.y + R : p.y + R + lab)
  })
  tags.forEach((g) => {
    top = Math.min(top, g.y - TAG_H / 2)
    bottom = Math.max(bottom, g.y + TAG_H / 2)
  })
  top -= showBefore ? 6 : 26 // room for the column headings
  const H = bottom - top + 6

  const describe = edges.filter((e) => touches(e.t)).map(({ t }) => t).map((t) => `${nameOf(byId[t.from])} ${T.settleArrow} ${nameOf(byId[t.to])} ${money(t.amount, currency)}`).join(', ')
  // tapping the shown person again clears it, unless there are too many arrows for that
  const toggleFocus = (id) => setFocus(active === id && !busy ? null : id)

  return (
    <div className="sdg">
      {!same && transfers.length > 0 && (
        <div className="sdg-tabs" role="tablist" aria-label={T.diagramTitle}>
          <button type="button" role="tab" aria-selected={view === 'before'} className={view === 'before' ? 'on' : ''} onClick={() => setView('before')}>
            {real ? T.diagramStart : T.diagramBefore(before.length)}
          </button>
          <button type="button" role="tab" aria-selected={view === 'after'} className={view === 'after' ? 'on' : ''} onClick={() => setView('after')}>
            {real ? T.diagramReal : T.diagramAfter(transfers.length)}
          </button>
        </div>
      )}

      <svg className="sdg-svg" viewBox={`0 ${top.toFixed(1)} ${W} ${H.toFixed(1)}`} role="img" aria-label={describe}>
        <defs>
          <marker id="sdg-head" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" className="sdg-head" />
          </marker>
          <marker id="sdg-head-me" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" className="sdg-head is-me" />
          </marker>
        </defs>

        {!showBefore && (
          <>
            <text x={62} y={top + 4} className="sdg-col" textAnchor="middle" dominantBaseline="hanging">
              {real ? T.diagramColSent : T.diagramColPay}
            </text>
            <text x={W - 62} y={top + 4} className="sdg-col" textAnchor="middle" dominantBaseline="hanging">
              {real ? T.diagramColGot : T.diagramColGet}
            </text>
          </>
        )}

        {edges.map(({ t, d, mine }) => (
          <path
            key={'e' + t.from + t.to}
            d={d}
            className={'sdg-edge' + (mine ? ' is-me' : '') + (touches(t) ? '' : ' is-dim')}
            strokeWidth={1.5 + 3.5 * (t.amount / maxAmt)}
            markerEnd={`url(#${mine ? 'sdg-head-me' : 'sdg-head'})`}
          />
        ))}

        {ids.map((id) => {
          const p = pos[id]
          const m = byId[id]
          const n = nodeNet[id] || 0
          return (
            <g
              key={id}
              className={'sdg-node' + (id === viewerId ? ' is-me' : '') + (active === id ? ' is-on' : '') + (active && active !== id && !busy ? ' is-dim' : '')}
              role="button"
              tabIndex={0}
              aria-pressed={active === id}
              aria-label={nameOf(m)}
              onClick={() => toggleFocus(id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  toggleFocus(id)
                }
              }}
            >
              <circle cx={p.x} cy={p.y} r={R} style={{ '--c': colorOf(m) }} className="sdg-dot" />
              <text x={p.x} y={p.y + 5} className="sdg-initial" textAnchor="middle">
                {initialOf(m?.display_name)}
              </text>
              <text x={p.x} y={p.above ? p.y - R - (compact ? 7 : 22) : p.y + R + 16} className="sdg-name" textAnchor="middle">
                {nameOf(m)}
              </text>
              {!compact && (
                <text x={p.x} y={p.above ? p.y - R - 7 : p.y + R + 31} className={'sdg-net' + (n > 0 ? ' is-in' : n < 0 ? ' is-out' : '')} textAnchor="middle">
                  {real && !showBefore
                    ? n > 0
                      ? T.diagramGot(money(n, currency))
                      : n < 0
                        ? T.diagramSent(money(-n, currency))
                        : T.diagramEven
                    : n > 0
                      ? T.diagramGets(money(n, currency))
                      : n < 0
                        ? T.diagramPays(money(-n, currency))
                        : T.diagramEven}
                </text>
              )}
            </g>
          )
        })}

        {/* amounts last, so they sit on top of every line */}
        {tags.map(({ e, label, x, y, w }) => (
          <g key={'l' + e.t.from + e.t.to} className={'sdg-tag' + (e.mine ? ' is-me' : '') + (touches(e.t) ? '' : ' is-dim')}>
            <rect x={x - w / 2} y={y - TAG_H / 2} width={w} height={TAG_H} rx={TAG_H / 2} />
            <text x={x} y={y + 4.5} textAnchor="middle">
              {label}
            </text>
          </g>
        ))}
      </svg>

      <p className="sdg-note">
        {busy
          ? T.diagramNoteBusy(nameOf(byId[active]))
          : real
            ? showBefore
              ? T.diagramNoteStart
              : T.diagramNoteReal
            : same
              ? T.diagramNoteSame
              : showBefore
                ? T.diagramNoteBefore
                : T.diagramNoteAfter}
      </p>
    </div>
  )
}
