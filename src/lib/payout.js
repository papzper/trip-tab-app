import { paidOf } from './payments'

const tidy = (s) => (s || '').trim().replace(/\s+/g, ' ')

// Where the money for everything this member fronted has to go, grouped by how it was
// paid. Card names are free text, so spelling that differs only in case or spacing is
// one card.
//   total    what was charged to the card / paid in cash
//   own      the payer's own part of it
//   received what friends have already paid back; pending what they still owe
// total = own + received + pending, always. For cards also:
//   paid     already settled with the card company; left = total - paid
//   toCard   friends' money in hand that still has to go to the card; the rest of
//            what they paid back (back) refunds the payer, who settled it already
//   lastPaid { at, ids, cents } of the latest "paid this card", for undoing it
// kind: 'card' (name is '' when none was typed) | 'cash' | 'none' (method never set)
export function payoutGroups(expenses, memberId) {
  const groups = new Map()
  expenses.forEach((e) => {
    if (!memberId || e.paid_by_member_id !== memberId) return
    const kind = e.pay_method === 'card' || e.pay_method === 'cash' ? e.pay_method : 'none'
    const name = kind === 'card' ? tidy(e.card_name) : ''
    const key = kind + ':' + name.toLowerCase()
    if (!groups.has(key)) groups.set(key, { key, kind, name, total: 0, own: 0, received: 0, pending: 0, paid: 0, left: 0, toCard: 0, back: 0, lastPaid: null, items: [] })
    const g = groups.get(key)
    let friends = 0
    let received = 0
    ;(e.shares || []).forEach((s) => {
      if (s.member_id === memberId) return
      friends += s.amount_cents
      received += Math.min(paidOf(s), s.amount_cents)
    })
    const paid = kind === 'card' ? Math.min(e.card_paid_cents || 0, e.amount_cents) : 0
    const left = kind === 'card' ? e.amount_cents - paid : 0
    const toCard = Math.min(received, left)
    const item = {
      expense: e,
      total: e.amount_cents,
      own: e.amount_cents - friends,
      received,
      pending: friends - received,
      paid,
      left,
      toCard,
      back: kind === 'card' ? received - toCard : 0
    }
    if (paid > 0 && e.card_paid_at) {
      if (!g.lastPaid || e.card_paid_at > g.lastPaid.at) g.lastPaid = { at: e.card_paid_at, ids: [], cents: 0 }
      if (e.card_paid_at === g.lastPaid.at) {
        g.lastPaid.ids.push(e.id)
        g.lastPaid.cents += paid
      }
    }
    g.items.push(item)
    ;['total', 'own', 'received', 'pending', 'paid', 'left', 'toCard', 'back'].forEach((k) => (g[k] += item[k]))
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
