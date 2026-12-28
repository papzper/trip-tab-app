import { remainingOf } from './payments'

// Trip-wide settling with as few transfers as possible.
//
// Every open share is a debt: the share's member owes the expense's payer what is
// still unpaid. Those debts form a graph between members. Two things shrink it:
//   1. offsets: debts that go round in a circle (A owes B, B owes A, or A->B->C->A)
//      cancel out with no money moving at all;
//   2. transfers: what is left flows one way, so each debtor pays a creditor directly,
//      even one they never shared an expense with (A owes B, B owes C -> A pays C).
// Each step comes with the exact shares it settles (allocations), so recording it
// marks the right items paid for everyone and nobody's overall position changes
// except the sender's and the receiver's, by the amount sent.

// edge key debtor|creditor -> { from, to, cap, items: [{ id, left }] } (oldest first)
export function debtGraph(expenses) {
  const edges = new Map()
  const sorted = [...expenses].sort(
    (a, b) =>
      (a.spent_on || '').localeCompare(b.spent_on || '') ||
      (a.created_at || '').localeCompare(b.created_at || '')
  )
  for (const e of sorted) {
    const to = e.paid_by_member_id
    if (!to) continue
    for (const s of e.shares || []) {
      const from = s.member_id
      if (from === to) continue
      const left = remainingOf(s)
      if (left <= 0) continue
      const k = from + '|' + to
      let edge = edges.get(k)
      if (!edge) edges.set(k, (edge = { from, to, cap: 0, items: [] }))
      edge.cap += left
      edge.items.push({ id: s.id, left })
    }
  }
  return edges
}

function cloneGraph(edges) {
  const out = new Map()
  for (const [k, e] of edges) out.set(k, { ...e, items: e.items.map((i) => ({ ...i })) })
  return out
}

// take `amount` off an edge, oldest shares first, into allocations
function drain(edge, amount, into) {
  let left = amount
  for (const it of edge.items) {
    if (left <= 0) break
    if (it.left <= 0) continue
    const take = Math.min(it.left, left)
    it.left -= take
    left -= take
    into[it.id] = (into[it.id] || 0) + take
  }
  edge.cap -= amount - left
}

const toList = (map) =>
  Object.entries(map)
    .filter(([, v]) => v > 0)
    .map(([share_id, amount_cents]) => ({ share_id, amount_cents }))

function outEdges(edges) {
  const out = new Map()
  for (const e of edges.values()) {
    if (e.cap <= 0) continue
    if (!out.has(e.from)) out.set(e.from, [])
    out.get(e.from).push(e)
  }
  return out
}

// one circle of debts, as a list of edges, or null
function findCycle(edges) {
  const out = outEdges(edges)
  const state = new Map() // 1 = on the current path, 2 = done
  const stack = []
  function dfs(u) {
    state.set(u, 1)
    for (const e of out.get(u) || []) {
      stack.push(e)
      const st = state.get(e.to)
      if (st === 1) {
        const start = stack.findIndex((x) => x.from === e.to)
        return stack.slice(start)
      }
      if (!st) {
        const found = dfs(e.to)
        if (found) return found
      }
      stack.pop()
    }
    state.set(u, 2)
    return null
  }
  for (const u of out.keys()) {
    if (state.get(u)) continue
    const found = dfs(u)
    if (found) return found
  }
  return null
}

// cancels every circle in place; returns the allocations that settle them
function cancelCycles(edges) {
  const alloc = {}
  let total = 0
  for (let guard = 0; guard < 10000; guard++) {
    const cycle = findCycle(edges)
    if (!cycle) break
    const m = Math.min(...cycle.map((e) => e.cap))
    cycle.forEach((e) => drain(e, m, alloc))
    total += m
  }
  return { allocations: toList(alloc), total }
}

function nets(edges) {
  const n = new Map()
  for (const e of edges.values()) {
    if (e.cap <= 0) continue
    n.set(e.from, (n.get(e.from) || 0) + e.cap) // owes
    n.set(e.to, (n.get(e.to) || 0) - e.cap) // is owed
  }
  return n
}

// Push up to `limit` from `src` to `dst` along the debts (max-flow, shortest paths first).
// Returns { amount, alloc } and takes it off the graph.
function flow(edges, src, dst, limit) {
  const F = new Map() // "u|v" -> flow, skew-symmetric
  const f = (u, v) => F.get(u + '|' + v) || 0
  const cap = (u, v) => edges.get(u + '|' + v)?.cap || 0
  const nodes = new Set()
  for (const e of edges.values()) {
    if (e.cap > 0) nodes.add(e.from).add(e.to)
  }
  const adj = new Map()
  for (const u of nodes) adj.set(u, new Set())
  for (const e of edges.values()) {
    if (e.cap <= 0) continue
    adj.get(e.from).add(e.to)
    adj.get(e.to).add(e.from) // the reverse, to undo flow
  }
  let sent = 0
  while (sent < limit && nodes.has(src) && nodes.has(dst)) {
    const prev = new Map([[src, null]])
    const queue = [src]
    while (queue.length && !prev.has(dst)) {
      const u = queue.shift()
      for (const v of adj.get(u)) {
        if (prev.has(v) || cap(u, v) - f(u, v) <= 0) continue
        prev.set(v, u)
        queue.push(v)
      }
    }
    if (!prev.has(dst)) break
    let push = limit - sent
    for (let v = dst; v !== src; v = prev.get(v)) push = Math.min(push, cap(prev.get(v), v) - f(prev.get(v), v))
    for (let v = dst; v !== src; v = prev.get(v)) {
      const u = prev.get(v)
      F.set(u + '|' + v, f(u, v) + push)
      F.set(v + '|' + u, f(v, u) - push)
    }
    sent += push
  }
  const alloc = {}
  for (const e of edges.values()) {
    const x = f(e.from, e.to)
    if (x > 0) drain(e, x, alloc)
  }
  return { amount: sent, alloc }
}

// -> { offset: { total, allocations }, transfers: [{ from, to, amount, allocations }], pairs }
// pairs: how many transfers settling person by person would take, for comparison
export function settlePlan(expenses) {
  const edges = cloneGraph(debtGraph(expenses))
  const pairNet = new Map()
  for (const e of edges.values()) {
    const [a, b] = e.from < e.to ? [e.from, e.to] : [e.to, e.from]
    const k = a + '|' + b
    pairNet.set(k, (pairNet.get(k) || 0) + (e.from === a ? e.cap : -e.cap))
  }
  const pairs = [...pairNet.values()].filter((v) => v !== 0).length

  const offset = cancelCycles(edges)
  const byPair = new Map()
  for (let guard = 0; guard < 1000; guard++) {
    const n = nets(edges)
    const debtors = [...n].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
    const creditors = [...n].filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1])
    if (!debtors.length) break
    // Pick the pair to settle next: one that clears someone completely beats a partial
    // one (fewer transfers overall), then the bigger amount. Trial runs on a copy.
    let best = null
    for (const [d, owe] of debtors) {
      for (const [c, due] of creditors) {
        const want = Math.min(owe, -due)
        const can = flow(cloneGraph(edges), d, c, want).amount
        if (can <= 0) continue
        const score = (can === want ? 1e12 : 0) + can
        if (!best || score > best.score) best = { d, c, can, score }
      }
    }
    if (!best) break // cannot happen once the circles are gone; a guard only
    const { amount, alloc } = flow(edges, best.d, best.c, best.can)
    const k = best.d + '|' + best.c
    const t = byPair.get(k) || { from: best.d, to: best.c, amount: 0, alloc: {} }
    t.amount += amount
    for (const [id, v] of Object.entries(alloc)) t.alloc[id] = (t.alloc[id] || 0) + v
    byPair.set(k, t)
  }
  const transfers = [...byPair.values()]
    .map((t) => ({ from: t.from, to: t.to, amount: t.amount, allocations: toList(t.alloc) }))
    .sort((a, b) => b.amount - a.amount)
  return { offset, transfers, pairs }
}

// The shares to mark paid when `from` sends `amount` (at most what the plan says) to `to`,
// worked out from the current state. Circles are set aside first, so the allocations
// never depend on an offset having been recorded.
export function transferAllocations(expenses, from, to, amount) {
  const edges = cloneGraph(debtGraph(expenses))
  cancelCycles(edges)
  const { amount: sent, alloc } = flow(edges, from, to, amount)
  return { amount: sent, allocations: toList(alloc) }
}

// how an allocation list moves money between people: [{ from, to, amount, count }]
export function legsOf(expenses, allocations) {
  const shareOf = new Map()
  for (const e of expenses) for (const s of e.shares || []) shareOf.set(s.id, { from: s.member_id, to: e.paid_by_member_id })
  const legs = new Map()
  for (const a of allocations) {
    const s = shareOf.get(a.share_id)
    if (!s) continue
    const k = s.from + '|' + s.to
    const leg = legs.get(k) || { from: s.from, to: s.to, amount: 0, count: 0 }
    leg.amount += a.amount_cents
    leg.count += 1
    legs.set(k, leg)
  }
  return [...legs.values()]
}
