import { paidOf } from './payments'

const tidy = (s) => (s || '').trim().replace(/\s+/g, ' ')

// Where the money for everything this member fronted has to go, grouped by how it was
// paid. Card names are free text, so spelling that differs only in case or spacing is
// one card.
//   total    what was charged to the card / paid in cash
//   own      the payer's own part of it
//   received what friends have already paid back; pending what they still owe
// total = own + received + pending, always.
// kind: 'card' (name is '' when none was typed) | 'cash' | 'none' (method never set)
export function payoutGroups(expenses, memberId) {
  const groups = new Map()
  expenses.forEach((e) => {
    if (!memberId || e.paid_by_member_id !== memberId) return
    const kind = e.pay_method === 'card' || e.pay_method === 'cash' ? e.pay_method : 'none'
    const name = kind === 'card' ? tidy(e.card_name) : ''
    const key = kind + ':' + name.toLowerCase()
    if (!groups.has(key)) groups.set(key, { key, kind, name, total: 0, own: 0, received: 0, pending: 0, items: [] })
    const g = groups.get(key)
    let friends = 0
    let received = 0
    ;(e.shares || []).forEach((s) => {
      if (s.member_id === memberId) return
      friends += s.amount_cents
      received += Math.min(paidOf(s), s.amount_cents)
    })
    const item = { expense: e, total: e.amount_cents, own: e.amount_cents - friends, received, pending: friends - received }
    g.items.push(item)
    ;['total', 'own', 'received', 'pending'].forEach((k) => (g[k] += item[k]))
  })
  const rank = (g) => (g.kind === 'card' ? (g.name ? 0 : 1) : g.kind === 'cash' ? 2 : 3)
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || b.total - a.total)
}

// card names this member has used, for the form to suggest
export function cardNames(expenses, memberId) {
  return payoutGroups(expenses, memberId)
    .filter((g) => g.kind === 'card' && g.name)
    .map((g) => g.name)
}
