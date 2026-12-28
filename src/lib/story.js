// The trip told the way people think about it, not the way it's booked:
//  - what each person owed / was owed at the start, pair by pair
//  - the real money that changed hands (a netted transfer is one transfer,
//    a circle that cancelled is no money at all)
// so "Gale pays you 2,998.62" reads as "owes you 3,958.62 − 480 − 480".

// Group payment rows the way they were recorded.
// -> [{ key, kind: 'transfer' | 'offset' | 'mixed', from, to, amount, when, by,
//       slip, note, settle, rows: [{ e, s, p, from, to }] }] oldest first
export function paymentEvents(expenses) {
  const groups = new Map()
  for (const e of expenses) {
    for (const s of e.shares || []) {
      for (const p of s.payments || []) {
        const from = s.member_id
        const to = e.paid_by_member_id
        // a settlement is one group; anything else was recorded per pair in one go
        const key = p.settle_group || [p.paid_on, p.created_by, p.slip_path || '', from, to].join('|')
        const g = groups.get(key) || { key, settle: !!p.settle_group, when: p.paid_on, by: p.created_by, slip: p.slip_path, note: p.note, rows: [] }
        g.rows.push({ e, s, p, from, to })
        if (!g.slip && p.slip_path) g.slip = p.slip_path
        groups.set(key, g)
      }
    }
  }
  const list = [...groups.values()].map((g) => {
    const out = {}
    g.rows.forEach((r) => {
      out[r.from] = (out[r.from] || 0) + r.p.amount_cents
      out[r.to] = (out[r.to] || 0) - r.p.amount_cents
    })
    const senders = Object.keys(out).filter((id) => out[id] > 0)
    const receivers = Object.keys(out).filter((id) => out[id] < 0)
    const total = g.rows.reduce((t, r) => t + r.p.amount_cents, 0)
    if (!senders.length) return { ...g, kind: 'offset', amount: total }
    if (senders.length === 1 && receivers.length === 1) return { ...g, kind: 'transfer', from: senders[0], to: receivers[0], amount: out[senders[0]] }
    return { ...g, kind: 'mixed', out }
  })
  list.sort((a, b) => (a.when || '').localeCompare(b.when || ''))
  return list
}

// Real money a person sent and received. A 'mixed' group (several senders,
// recorded before settlements existed) counts each person's own net.
export function cashOf(events, id) {
  const sent = []
  const got = []
  for (const ev of events) {
    if (ev.kind === 'transfer') {
      if (ev.from === id) sent.push({ other: ev.to, amount: ev.amount, ev })
      if (ev.to === id) got.push({ other: ev.from, amount: ev.amount, ev })
    } else if (ev.kind === 'mixed' && ev.out[id]) {
      if (ev.out[id] > 0) sent.push({ other: null, amount: ev.out[id], ev })
      else got.push({ other: null, amount: -ev.out[id], ev })
    }
  }
  return { sent, got, sentTotal: sent.reduce((t, x) => t + x.amount, 0), gotTotal: got.reduce((t, x) => t + x.amount, 0) }
}

// Where a person stood at the start, pair by pair, before anything was paid.
// -> { owe: [{ other, amount }], owed: [{ other, amount }], net }  net > 0: has to pay
export function startOf(expenses, id) {
  const owe = {}
  const owed = {}
  for (const e of expenses) {
    const payer = e.paid_by_member_id
    for (const s of e.shares || []) {
      if (s.member_id === payer || s.amount_cents <= 0) continue
      if (s.member_id === id) owe[payer] = (owe[payer] || 0) + s.amount_cents
      else if (payer === id) owed[s.member_id] = (owed[s.member_id] || 0) + s.amount_cents
    }
  }
  const list = (m) =>
    Object.entries(m)
      .map(([other, amount]) => ({ other, amount }))
      .sort((a, b) => b.amount - a.amount)
  const oweList = list(owe)
  const owedList = list(owed)
  const net = oweList.reduce((t, x) => t + x.amount, 0) - owedList.reduce((t, x) => t + x.amount, 0)
  return { owe: oweList, owed: owedList, net }
}

// Everything about one person: the start, the money that moved, what's left.
// left > 0: still has to pay; left < 0: still to receive.
export function storyOf(expenses, events, id) {
  const start = startOf(expenses, id)
  const cash = cashOf(events, id)
  return { start, cash, left: start.net - cash.sentTotal + cash.gotTotal }
}

// Between two people (a = the viewer, b = someone else): what they owed each
// other at the start, then every recorded payment that changed it, told as
// what it was: money b and a sent each other, a share of someone's netted
// transfer, or a circle that cancelled.
// -> { theyOwe, youOwe, start, steps: [{ kind: 'cash' | 'via' | 'offset', ev, effect }], now }
//    start / now / effect are signed from b's side: > 0 means b owes a.
export function pairOf(expenses, events, a, b) {
  let theyOwe = 0
  let youOwe = 0
  for (const e of expenses) {
    for (const s of e.shares || []) {
      if (s.member_id === e.paid_by_member_id) continue
      if (s.member_id === b && e.paid_by_member_id === a) theyOwe += s.amount_cents
      if (s.member_id === a && e.paid_by_member_id === b) youOwe += s.amount_cents
    }
  }
  const start = theyOwe - youOwe
  const steps = []
  for (const ev of events) {
    let effect = 0
    for (const r of ev.rows) {
      if (r.from === b && r.to === a) effect += r.p.amount_cents
      if (r.from === a && r.to === b) effect -= r.p.amount_cents
    }
    if (!effect) continue
    const between = ev.kind === 'transfer' && ((ev.from === a && ev.to === b) || (ev.from === b && ev.to === a))
    steps.push({ kind: between ? 'cash' : ev.kind === 'offset' ? 'offset' : 'via', ev, effect })
  }
  const now = start - steps.reduce((t, x) => t + x.effect, 0)
  return { theyOwe, youOwe, start, steps, now }
}

// The real money between each two people, every payment added up; money both
// ways between the same two shows as one arrow. For the report's diagram.
export function realFlows(events) {
  const m = new Map()
  const add = (from, to, amt) => {
    if (amt > 0) m.set(from + '|' + to, (m.get(from + '|' + to) || 0) + amt)
  }
  for (const ev of events) {
    if (ev.kind === 'transfer') add(ev.from, ev.to, ev.amount)
    else if (ev.kind === 'mixed') {
      const senders = Object.keys(ev.out).filter((id) => ev.out[id] > 0)
      const receivers = Object.keys(ev.out).filter((id) => ev.out[id] < 0)
      if (receivers.length === 1) senders.forEach((f) => add(f, receivers[0], ev.out[f]))
      else if (senders.length === 1) receivers.forEach((t) => add(senders[0], t, -ev.out[t]))
      else ev.rows.forEach((r) => add(r.from, r.to, r.p.amount_cents))
    }
  }
  const out = []
  const seen = new Set()
  for (const [k, v] of m) {
    const [a, b] = k.split('|')
    const pair = a < b ? a + '|' + b : b + '|' + a
    if (seen.has(pair)) continue
    seen.add(pair)
    const n = v - (m.get(b + '|' + a) || 0)
    if (n > 0) out.push({ from: a, to: b, amount: n })
    else if (n < 0) out.push({ from: b, to: a, amount: -n })
  }
  return out.sort((x, y) => y.amount - x.amount)
}

// Debts that were cleared without being paid to that person directly, so the
// real transfers don't match who owed whom. Each note, in the order it happened:
//  via:   payer owed `owed`, sent it on to `to` instead, and `to` took it off what `owed` owed them
//  back:  `a` owed `b`, taken off what `b` sent `a`
//  cycle: debts going round (or two people owing each other) cancelled, no money
//  more:  anything else a transfer cleared besides its own pair
// legs carry the items they came from: { from, to, amount, items: [description] }
export function routeNotes(events) {
  const notes = []
  for (const ev of events) {
    const legs = legsOfRows(ev.rows)
    if (ev.kind === 'offset') {
      if (legs.length) notes.push({ kind: 'cycle', legs, when: ev.when })
      continue
    }
    if (ev.kind !== 'transfer') continue
    const X = ev.from
    const Y = ev.to
    const left = legs.filter((l) => !(l.from === X && l.to === Y)).map((l) => ({ ...l }))
    for (const o of left) {
      if (o.from !== X || o.to === Y || !o.amount) continue
      const i = left.find((l) => l.from === o.to && l.to === Y && l.amount > 0)
      if (!i) continue
      const amount = Math.min(o.amount, i.amount)
      notes.push({ kind: 'via', payer: X, owed: o.to, to: Y, amount, items: o.items, when: ev.when })
      o.amount -= amount
      i.amount -= amount
    }
    for (const b of left) {
      if (b.from === Y && b.to === X && b.amount) {
        notes.push({ kind: 'back', a: Y, b: X, amount: b.amount, items: b.items, when: ev.when })
        b.amount = 0
      }
    }
    const rest = left.filter((l) => l.amount > 0)
    if (rest.length) notes.push({ kind: 'more', from: X, to: Y, legs: rest, when: ev.when })
  }
  return notes
}

function legsOfRows(rows) {
  const legs = new Map()
  for (const r of rows) {
    const k = r.from + '|' + r.to
    const l = legs.get(k) || { from: r.from, to: r.to, amount: 0, items: [] }
    l.amount += r.p.amount_cents
    if (r.e.description && !l.items.includes(r.e.description)) l.items.push(r.e.description)
    legs.set(k, l)
  }
  return [...legs.values()]
}
