import { useMemo, useState } from 'react'
import { T } from '../i18n'
import { money } from '../lib/format'
import { debtGraph } from '../lib/settle'
import { useSlide } from '../lib/useSlide'

// Who owes whom, as a flow (Sankey) picture: people who owe or send on the
// left, people owed or receiving on the right, a band between them as thick
// as the amount. Two views of the same debts:
//  - "before": what each pair owes each other once the two directions cancel
//  - "after":  the fewest transfers from settlePlan (or, in the report, the
//    money that actually moved)
// A bar's size is the sum of its bands, so the numbers by each name always
// add up to what the picture shows.
const W = 360
const LW = 96 // room for the names on each side
const BW = 10 // bar width
const SPAN = 220 // height the biggest column's money is drawn over
const SLOT = 36 // the least room a person needs (name + amount)
const GAP = 10
const TAG_H = 20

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

// push amount tags apart so none sit on top of each other
function spreadTags(tags) {
  const list = [...tags].sort((a, b) => a.y - b.y)
  for (let pass = 0; pass < 8; pass++) {
    let moved = false
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        const gap = b.y - a.y
        if (gap < TAG_H + 2) {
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

const short = (name) => (name && name.length > 12 ? name.slice(0, 11) + '…' : name || '?')

// left and right columns, each person's bar, and each flow's band
function sankey(flows, viewerId) {
  const outOf = {}
  const inTo = {}
  flows.forEach((f) => {
    outOf[f.from] = (outOf[f.from] || 0) + f.amount
    inTo[f.to] = (inTo[f.to] || 0) + f.amount
  })
  const order = (sum) => (a, b) => (a === viewerId ? -1 : b === viewerId ? 1 : sum[b] - sum[a])
  const left = Object.keys(outOf).sort(order(outOf))
  const right = Object.keys(inTo).sort(order(inTo))
  const total = flows.reduce((t, f) => t + f.amount, 0) || 1
  const k = SPAN / total
  const place = (ids, sum) => {
    const nodes = {}
    let y = 0
    ids.forEach((id) => {
      const h = Math.max(sum[id] * k, 4)
      const slot = Math.max(h, SLOT)
      nodes[id] = { y: y + (slot - h) / 2, h, cy: y + slot / 2, value: sum[id] }
      y += slot + GAP
    })
    return { nodes, height: y - GAP }
  }
  const L = place(left, outOf)
  const R = place(right, inTo)
  // the shorter column sits in the middle of the taller one
  const height = Math.max(L.height, R.height)
  const shift = (col) => {
    const d = (height - col.height) / 2
    Object.values(col.nodes).forEach((n) => ((n.y += d), (n.cy += d)))
  }
  shift(L)
  shift(R)
  // bands leave each bar in the order of the right column, and arrive in the order of the left
  const x1 = LW + BW
  const x2 = W - LW - BW
  const mx = (x1 + x2) / 2
  const usedL = {}
  const usedR = {}
  const bands = {}
  const byRight = [...flows].sort((a, b) => right.indexOf(a.to) - right.indexOf(b.to))
  byRight.forEach((f) => {
    const n = L.nodes[f.from]
    const t = (n.h * f.amount) / n.value
    const a0 = n.y + (usedL[f.from] || 0)
    usedL[f.from] = (usedL[f.from] || 0) + t
    bands[f.from + '|' + f.to] = { a0, a1: a0 + t }
  })
  const byLeft = [...flows].sort((a, b) => left.indexOf(a.from) - left.indexOf(b.from))
  byLeft.forEach((f) => {
    const n = R.nodes[f.to]
    const t = (n.h * f.amount) / n.value
    const b0 = n.y + (usedR[f.to] || 0)
    usedR[f.to] = (usedR[f.to] || 0) + t
    Object.assign(bands[f.from + '|' + f.to], { b0, b1: b0 + t })
  })
  const paths = flows.map((f) => {
    const { a0, a1, b0, b1 } = bands[f.from + '|' + f.to]
    const n = (v) => v.toFixed(1)
    // the amount sits on the band 30% along, near the sender, so it's clear whose it is
    const k = 0.3
    const u = 1 - k
    const ya = (a0 + a1) / 2
    const yb = (b0 + b1) / 2
    return {
      f,
      thick: Math.min(a1 - a0, b1 - b0),
      d: `M${x1},${n(a0)} C${mx},${n(a0)} ${mx},${n(b0)} ${x2},${n(b0)} L${x2},${n(b1)} C${mx},${n(b1)} ${mx},${n(a1)} ${x1},${n(a1)} Z`,
      mid: { x: u ** 3 * x1 + 3 * u * u * k * mx + 3 * u * k * k * mx + k ** 3 * x2, y: ya + (yb - ya) * (3 * u * k * k + k ** 3) }
    }
  })
  return { left: L.nodes, right: R.nodes, height, paths }
}

// real: the report's version. "transfers" are then the money that actually moved,
// the tabs read "ตอนเริ่ม / โอนจริง", it opens on the start, and the second view
// says what each person sent or got.
export default function SettleDiagram({ expenses, transfers, members, viewerId, nameOf, colorOf, currency, real = false }) {
  const before = useMemo(() => pairNets(expenses), [expenses])
  const [view, setView] = useState(real ? 'before' : 'after')
  const [focus, setFocus] = useState(null)
  const tabsRef = useSlide('[aria-selected="true"]', [view])
  const byId = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m])), [members])

  const people = new Set()
  before.forEach((t) => (people.add(t.from), people.add(t.to)))
  if (people.size < 2 || !before.length) return null
  const same = before.length === transfers.length && before.every((b) => transfers.some((t) => t.from === b.from && t.to === b.to && t.amount === b.amount))
  const showBefore = view === 'before' || same || !transfers.length
  const shown = showBefore ? before : transfers
  const { left, right, height, paths } = sankey(shown, viewerId)

  // too many bands to read at once: one person's stand out, starting with the viewer
  const busy = shown.length > 8
  const known = (id) => id && (left[id] || right[id])
  const active = known(focus) ? focus : busy ? (known(viewerId) ? viewerId : shown[0].from) : null
  const touches = (f) => !active || f.from === active || f.to === active
  const m = (c) => money(c, currency)

  const leftText = (v) => (showBefore ? T.sankeyOwes(m(v)) : real ? T.diagramSent(m(v)) : T.sankeyPays(m(v)))
  const rightText = (v) => (showBefore ? T.sankeyOwed(m(v)) : real ? T.diagramGot(m(v)) : T.sankeyGets(m(v)))
  const colL = showBefore ? T.sankeyColOwe : real ? T.diagramColSent : T.diagramColPay
  const colR = showBefore ? T.sankeyColOwed : real ? T.diagramColGot : T.diagramColGet

  const tags = spreadTags(
    // a thin band can't hold its amount; it shows when that person is tapped
    // on a busy trip the names carry the amounts instead (see node), so no tags at all
    paths.filter((p) => !busy && (active ? touches(p.f) : p.thick >= 14 || shown.length <= 3)).map((p) => {
      const label = m(p.f.amount)
      return { p, label, x: p.mid.x, y: p.mid.y, w: label.length * 6.6 + 12 }
    })
  )
  let top = -24 // the column headings
  let bottom = height
  tags.forEach((g) => {
    top = Math.min(top, g.y - TAG_H / 2 - 2)
    bottom = Math.max(bottom, g.y + TAG_H / 2 + 2)
  })
  const H = bottom - top + 4

  const describe = shown
    .filter(touches)
    .map((t) => `${nameOf(byId[t.from])} ${T.settleArrow} ${nameOf(byId[t.to])} ${m(t.amount)}`)
    .join(', ')
  const toggleFocus = (id) => setFocus(active === id && !busy ? null : id)

  // with one person picked on a busy trip, everyone else shows just what's between them
  const withActive = (id, side) => {
    if (!busy || !active || id === active) return null
    const f = shown.find((t) => (side === 'L' ? t.from === id && t.to === active : t.from === active && t.to === id))
    return f ? f.amount : 0
  }

  const node = (id, n, side) => {
    const p = byId[id]
    const pair = withActive(id, side)
    const value = pair == null ? n.value : pair
    const x = side === 'L' ? LW : W - LW - BW
    const tx = side === 'L' ? LW - 6 : W - LW + 6
    const anchor = side === 'L' ? 'end' : 'start'
    return (
      <g
        key={side + id}
        className={'sdg-node' + (id === viewerId ? ' is-me' : '') + (active === id ? ' is-on' : '') + (active && active !== id && (!busy || pair === 0) ? ' is-dim' : '')}
        role="button"
        tabIndex={0}
        aria-pressed={active === id}
        aria-label={nameOf(p)}
        onClick={() => toggleFocus(id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            toggleFocus(id)
          }
        }}
      >
        <rect x={side === 'L' ? 0 : W - LW} y={n.cy - SLOT / 2} width={LW + BW} height={SLOT} className="sdg-hit" />
        <rect x={x} y={n.y} width={BW} height={n.h} rx={2} style={{ '--c': colorOf(p) }} className="sdg-bar" />
        <text x={tx} y={n.cy - 3} className="sdg-name" textAnchor={anchor}>
          {short(nameOf(p))}
        </text>
        <text x={tx} y={n.cy + 12} className={'sdg-net ' + (side === 'L' ? 'is-out' : 'is-in')} textAnchor={anchor}>
          {pair === 0 ? '' : side === 'L' ? leftText(value) : rightText(value)}
        </text>
      </g>
    )
  }

  return (
    <div className="sdg">
      {!same && transfers.length > 0 && (
        <div className="sdg-tabs slide" ref={tabsRef} role="tablist" aria-label={T.diagramTitle}>
          <button type="button" role="tab" aria-selected={view === 'before'} className={view === 'before' ? 'on' : ''} onClick={() => setView('before')}>
            {real ? T.diagramStart : T.diagramBefore(before.length)}
          </button>
          <button type="button" role="tab" aria-selected={view === 'after'} className={view === 'after' ? 'on' : ''} onClick={() => setView('after')}>
            {real ? T.diagramReal : T.diagramAfter(transfers.length)}
          </button>
        </div>
      )}

      <svg className="sdg-svg" viewBox={`0 ${top.toFixed(1)} ${W} ${H.toFixed(1)}`} role="img" aria-label={describe}>
        <text x={LW + BW} y={-12} className="sdg-col" textAnchor="end">
          {colL}
        </text>
        <text x={W - LW - BW} y={-12} className="sdg-col" textAnchor="start">
          {colR}
        </text>

        {paths.map(({ f, d }) => (
          <path
            key={'b' + f.from + f.to}
            d={d}
            style={{ '--c': colorOf(byId[f.from]) }}
            className={'sdg-band' + (f.from === viewerId || f.to === viewerId ? ' is-me' : '') + (touches(f) ? '' : ' is-dim')}
          />
        ))}

        {Object.entries(left).map(([id, n]) => node(id, n, 'L'))}
        {Object.entries(right).map(([id, n]) => node(id, n, 'R'))}

        {/* amounts last, so they sit on top of every band */}
        {tags.map(({ p, label, x, y, w }) => (
          <g key={'l' + p.f.from + p.f.to} className="sdg-tag">
            <rect x={x - w / 2} y={y - TAG_H / 2} width={w} height={TAG_H} rx={TAG_H / 2} />
            <text x={x} y={y + 4} textAnchor="middle">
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
