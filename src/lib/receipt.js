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
async function toJpegBase64(file, maxSide = 2000, quality = 0.85) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg', quality)
  return url.slice(url.indexOf(',') + 1)
}

// -> { bill, fx } or throws Error with .code (see api/scan-receipt.js)
export async function scanReceipt(file, targetCurrency) {
  let image
  try {
    image = await toJpegBase64(file)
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
      body: JSON.stringify({ image, mediaType: 'image/jpeg', targetCurrency })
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
  return body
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

// items: [{ amount, who: Set(memberId) }] in the bill currency; total: what was paid.
// Each line is shared equally by its people; the gap between the lines and the total
// (tax, service charge, rounding) is spread in proportion to what each person had.
// Returns { billShare: {id: amount}, cents: {id: cents in the trip currency},
//           totalCents, gap, error }
export function splitBill(items, total, rate) {
  const billShare = {}
  let itemSum = 0
  for (const it of items) {
    const amt = Number(it.amount) || 0
    itemSum += amt
    const ids = [...it.who]
    if (!ids.length) return { error: 'unassigned' }
    ids.forEach((id) => (billShare[id] = (billShare[id] || 0) + amt / ids.length))
  }
  const gap = Math.round((total - itemSum) * 100) / 100
  if (Object.values(billShare).some((v) => v < -1e-9)) return { error: 'negative', gap }
  const totalCents = Math.round(total * rate * 100)
  if (!(totalCents > 0)) return { error: 'total', gap }
  const weights = {}
  Object.entries(billShare).forEach(([id, v]) => {
    if (v > 1e-9) weights[id] = v
  })
  if (!Object.keys(weights).length) return { error: 'total', gap }
  const cents = allocate(totalCents, weights)
  // what each person's part is in the bill currency, after the gap is spread
  const scaled = {}
  const wSum = Object.values(weights).reduce((s, v) => s + v, 0)
  Object.entries(weights).forEach(([id, v]) => (scaled[id] = (v / wSum) * total))
  return { billShare: scaled, cents, totalCents, gap, error: null }
}

// ---- the scan journey's editable state -------------------------------------
// draft = { store, rate, total, items: [{ key, name, name_th, quantity, amount, who: Set }] }
export function draftFromScan(bill, fx, startWith) {
  const same = fx.from === fx.to
  return {
    store: bill.store_name_th || bill.store_name || '',
    rate: fx.rate ? String(Number(fx.rate.toPrecision(6))) : same ? '1' : '',
    total: String(bill.total ?? ''),
    items: (bill.items || []).map((it, i) => ({
      key: i,
      name: it.name,
      name_th: it.name_th,
      quantity: it.quantity,
      amount: String(it.amount),
      who: new Set(startWith)
    }))
  }
}

export const num = (v) => parseFloat(String(v ?? '').replace(',', '.')) || 0

export function evaluateDraft(draft, fx) {
  const same = fx.from === fx.to
  const rate = same ? 1 : num(draft.rate)
  const total = num(draft.total)
  const result = splitBill(
    draft.items.map((it) => ({ amount: num(it.amount), who: it.who })),
    total,
    rate
  )
  let problem = null
  if (!draft.items.length) problem = 'noItems'
  else if (!same && !(rate > 0)) problem = 'rate'
  else if (!(total > 0)) problem = 'total'
  else if (result.error === 'unassigned') problem = 'unassigned'
  else if (result.error === 'negative') problem = 'negative'
  else if (result.error) problem = 'total'
  const unassigned = draft.items.filter((it) => it.who.size === 0).length
  return { same, rate, total, result, problem, unassigned }
}

// What each person had: their part of every line (bill currency, before the gap is
// spread) and the gap share, for the confirmation screen.
export function breakdown(draft, ev) {
  const itemSum = draft.items.reduce((s, it) => s + num(it.amount), 0)
  const scale = itemSum > 0 ? ev.total / itemSum : 1
  const out = {}
  draft.items.forEach((it) => {
    const n = it.who.size
    if (!n) return
    const part = num(it.amount) / n
    it.who.forEach((id) => {
      ;(out[id] = out[id] || []).push({ key: it.key, label: it.name_th || it.name, part, shared: n })
    })
  })
  return { lines: out, scale }
}
