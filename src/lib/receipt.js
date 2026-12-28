import { supabase } from '../supabaseClient'

// Bill category (from the reader) -> the expense icon the form uses
export const CATEGORY_ICON = {
  food: '🍽️',
  cafe: '☕',
  drink: '🍺',
  grocery: '🛒',
  shopping: '🛍️',
  transport: '🚆',
  stay: '🏨',
  ticket: '🎟️',
  pharmacy: '💊',
  other: '🧾'
}

// Always a JPEG (phones may hand over HEIC or huge PNGs), long side capped so the
// text stays readable and the upload stays well under the function's body limit.
// The same JPEG is kept as the bill photo saved with the expense.
export async function toJpeg(file, maxSide = 2000, quality = 0.85) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error('image')
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = reject
    r.readAsDataURL(blob)
  })
  return { blob, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) }
}

// -> { bill, fx, jpeg } or throws Error with .code (see api/scan-receipt.js)
// jpeg: the JPEG that was read, to keep with the expense
export async function scanReceipt(file, targetCurrency, tripId) {
  let image, jpeg
  try {
    const out = await toJpeg(file)
    image = out.base64
    jpeg = out.blob
  } catch {
    const e = new Error('image')
    e.code = 'image'
    throw e
  }
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  let r
  try {
    r = await fetch('/api/scan-receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
      body: JSON.stringify({ image, mediaType: 'image/jpeg', targetCurrency, tripId })
    })
  } catch {
    const e = new Error('network')
    e.code = 'network'
    throw e
  }
  let body = null
  try {
    body = await r.json()
  } catch {
    // a non-JSON reply (e.g. the function is missing on this deployment)
  }
  if (!r.ok || !body?.bill) {
    const e = new Error(body?.message || 'scan failed')
    e.code = body?.error || (r.status === 404 ? 'missing' : 'server')
    throw e
  }
  return { ...body, jpeg }
}

// Split integer `total` across keys in proportion to weights; the leftover units go
// to the largest remainders, so the parts always add up to `total` exactly.
export function allocate(total, weights) {
  const keys = Object.keys(weights)
  const sum = keys.reduce((s, k) => s + weights[k], 0)
  const out = {}
  if (!keys.length || sum <= 0) return out
  let used = 0
  const rems = keys.map((k) => {
    const exact = (total * weights[k]) / sum
    out[k] = Math.floor(exact)
    used += out[k]
    return [k, exact - out[k]]
  })
  rems.sort((a, b) => b[1] - a[1])
  for (let i = 0; i < total - used; i++) out[rems[i % rems.length][0]] += 1
  return out
}

// goods: [{ amount, pieces: [Set(memberId), ...] }] in the bill currency. A line is cut
// into equal pieces (one when it isn't split) and each piece is shared by its people.
// discounts: amounts taken off the bill; total: what was really paid.
// Discounts, tax, service charge and rounding are all spread in proportion to the price
// of the goods each person had, so everyone's part is simply goods share x total paid.
// Returns { goods, discount, gap, goodsBy, billShare, cents, totalCents, error }
export function splitBill(goods, discounts, total, rate) {
  const goodsBy = {}
  let sum = 0
  let unassigned = false
  for (const it of goods) {
    sum += it.amount
    const each = it.amount / it.pieces.length
    for (const who of it.pieces) {
      if (!who.size) unassigned = true
      who.forEach((id) => (goodsBy[id] = (goodsBy[id] || 0) + each / who.size))
    }
  }
  const discount = discounts.reduce((s, d) => s + d, 0)
  const gap = Math.round((total - sum + discount) * 100) / 100
  const out = { goods: sum, discount, gap, goodsBy, billShare: {}, cents: {}, totalCents: 0, error: null }
  if (unassigned) return { ...out, error: 'unassigned' }
  const totalCents = Math.round(total * rate * 100)
  const weights = Object.fromEntries(Object.entries(goodsBy).filter(([, v]) => v > 0))
  if (!(totalCents > 0) || !Object.keys(weights).length) return { ...out, error: 'total' }
  const billShare = {}
  Object.entries(weights).forEach(([id, v]) => (billShare[id] = (v / sum) * total))
  return { ...out, billShare, cents: allocate(totalCents, weights), totalCents }
}

// ---- the scan journey's editable state -------------------------------------
// draft = { store, rate, total,
//   items: [{ key, discount, name, name_th, quantity, amount, pieces: [Set, ...] }] }
// A discount line has no people: it is spread over everyone (see splitBill).
export const MAX_PIECES = 30

export function draftFromScan(bill, fx, startWith) {
  const same = fx.from === fx.to
  return {
    store: bill.store_name_th || bill.store_name || '',
    rate: fx.rate ? String(Number(fx.rate.toPrecision(6))) : same ? '1' : '',
    total: String(bill.total ?? ''),
    items: (bill.items || []).map((it, i) => ({
      key: i,
      discount: it.amount < 0,
      name: it.name,
      name_th: it.name_th,
      quantity: it.quantity,
      amount: String(Math.abs(it.amount)),
      pieces: [new Set(startWith)]
    }))
  }
}

// How many pieces to offer when a line is split: the printed count, or 2 to start from
// when the bill shows one (or a weight).
// An open bill from the database (bills + bill_items + bill_claims) as the same
// draft the scan journey edits, so closing it reuses that journey.
// -> { scan: { bill, fx }, draft }
export function draftFromBill(b, tripCurrency) {
  const fx = b.scan?.fx || { from: b.currency, to: tripCurrency, rate: b.rate ? Number(b.rate) : null }
  const bill = b.scan?.bill || { store_name: b.store, date: b.bill_date, items: [] }
  const items = [...(b.items || [])]
    .sort((x, y) => x.position - y.position)
    .map((it) => ({
      key: it.id,
      id: it.id,
      discount: it.discount,
      name: it.name,
      name_th: it.name_th,
      quantity: it.quantity == null ? null : Number(it.quantity),
      amount: String(Number(it.amount)),
      pieces: Array.from({ length: it.discount ? 1 : it.pieces }, (_, i) =>
        new Set((it.claims || []).filter((c) => c.piece === i).map((c) => c.member_id))
      )
    }))
  const same = fx.from === fx.to
  return {
    scan: { bill, fx },
    draft: {
      store: b.store || '',
      rate: b.rate ? String(Number(b.rate)) : same ? '1' : '',
      total: String(Number(b.total)),
      items
    }
  }
}

export function countOf(it) {
  const q = it.quantity
  return Number.isInteger(q) && q > 1 ? Math.min(q, MAX_PIECES) : 2
}

// Cut a line into n pieces. People already picked stay when there is just one of them;
// otherwise the pieces start empty, so each one needs a single tap.
export function setPieces(it, n) {
  const count = Math.max(1, Math.min(n, MAX_PIECES))
  const now = it.pieces
  if (count === 1) {
    const all = new Set()
    now.forEach((who) => who.forEach((id) => all.add(id)))
    return { ...it, pieces: [all] }
  }
  if (now.length === 1) {
    const keep = now[0].size === 1 ? now[0] : []
    return { ...it, pieces: Array.from({ length: count }, () => new Set(keep)) }
  }
  const pieces = now.slice(0, count)
  while (pieces.length < count) pieces.push(new Set())
  return { ...it, pieces }
}

export const num = (v) => parseFloat(String(v ?? '').replace(',', '.')) || 0
const price = (it) => Math.abs(num(it.amount))

export function evaluateDraft(draft, fx) {
  const same = fx.from === fx.to
  const rate = same ? 1 : num(draft.rate)
  const total = num(draft.total)
  const goods = draft.items.filter((it) => !it.discount)
  const result = splitBill(
    goods.map((it) => ({ amount: price(it), pieces: it.pieces })),
    draft.items.filter((it) => it.discount).map(price),
    total,
    rate
  )
  let problem = null
  if (!goods.length) problem = 'noItems'
  else if (!same && !(rate > 0)) problem = 'rate'
  else if (!(total > 0)) problem = 'total'
  else if (result.error) problem = result.error
  const unassigned = goods.reduce((n, it) => n + it.pieces.filter((who) => !who.size).length, 0)
  return { same, rate, total, result, problem, unassigned }
}

// For the confirmation screen: what each person had, at the printed price, then their
// part of the discount and of tax / service / rounding. Amounts are cents in the trip
// currency and add up to exactly what that person pays.
// -> { memberId: { lines: [{ key, label, whole, shared: [[people, pieces]], of, cents }], discount, gap } }
export function breakdown(draft, ev) {
  const { goodsBy, goods, discount, gap, cents, totalCents } = ev.result
  const unit = ev.total > 0 ? totalCents / ev.total : 0
  const out = {}
  Object.keys(cents).forEach((id) => {
    const ratio = goods > 0 ? (goodsBy[id] || 0) / goods : 0
    const lines = []
    draft.items.forEach((it) => {
      if (it.discount) return
      const mine = it.pieces.filter((who) => who.has(id))
      if (!mine.length) return
      const shared = {}
      let whole = 0
      mine.forEach((who) => {
        if (who.size === 1) whole += 1
        else shared[who.size] = (shared[who.size] || 0) + 1
      })
      const part = mine.reduce((s, who) => s + price(it) / it.pieces.length / who.size, 0)
      lines.push({
        key: it.key,
        label: it.name_th || it.name,
        whole,
        shared: Object.entries(shared).map(([people, n]) => [Number(people), n]),
        of: it.pieces.length,
        cents: Math.round(part * unit)
      })
    })
    const row = { lines, discount: -Math.round(discount * ratio * unit), gap: Math.round(gap * ratio * unit) }
    // rounding each row can leave a satang or two over: the dearest line takes it
    const left = cents[id] - row.discount - row.gap - lines.reduce((s, l) => s + l.cents, 0)
    if (left && lines.length) lines.reduce((m, l) => (l.cents > m.cents ? l : m)).cents += left
    out[id] = row
  })
  return out
}
