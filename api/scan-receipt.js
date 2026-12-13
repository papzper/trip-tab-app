// POST /api/scan-receipt
// Reads a photo of a bill with Claude and returns the shop, the line items and the
// total, plus an exchange rate from the bill's currency to the trip's currency.
//
// Needs, in the Vercel project's environment variables:
//   ANTHROPIC_API_KEY             the Claude API key (server only, never VITE_-prefixed)
//   VITE_SUPABASE_URL             already set for the app
//   VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) already set for the app
// Only signed-in members of the trip can call it: the request carries the user's
// Supabase access token and the trip id, and before anything is sent to Claude the
// database function claim_receipt_scan() checks membership and the daily cap
// (see supabase/schema.sql).

import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'

const MODEL = 'claude-opus-5-5'
const MEDIA = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const MAX_B64 = 4_000_000 // ~3 MB of image; the page sends a downscaled JPEG well under this
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_receipt', 'store_name', 'store_name_th', 'date', 'currency', 'category', 'items', 'total', 'remark'],
  properties: {
    is_receipt: { type: 'boolean', description: 'false when the photo is not a bill or receipt, or cannot be read' },
    store_name: { type: 'string', description: 'shop or restaurant name exactly as printed' },
    store_name_th: {
      type: 'string',
      description: 'the same name written so a Thai reader can say it: Thai transliteration or translation; keep Latin brand names as they are'
    },
    date: { type: 'string', description: 'purchase date as YYYY-MM-DD, or an empty string if none is printed' },
    currency: { type: 'string', description: 'ISO 4217 code of the amounts on the bill, e.g. JPY' },
    category: {
      type: 'string',
      enum: ['food', 'cafe', 'drink', 'grocery', 'shopping', 'transport', 'stay', 'ticket', 'pharmacy', 'other']
    },
    items: {
      type: 'array',
      description: 'every purchased line in printed order; discounts as their own line with a negative amount',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'name_th', 'quantity', 'amount'],
        properties: {
          name: { type: 'string', description: 'item name as printed' },
          name_th: { type: 'string', description: 'short Thai translation of what the item is' },
          quantity: {
            type: 'number',
            description: 'how many pieces this line covers (x3, 3個, 3点, 3コ, 単128×3); 1 when none is printed or the line is sold by weight'
          },
          amount: { type: 'number', description: 'line total in the bill currency, major units (yen have no decimals)' }
        }
      }
    },
    total: {
      type: 'number',
      description: 'the amount actually paid, including tax and service charge, in the bill currency'
    },
    remark: {
      type: 'string',
      description: 'one short Thai sentence about anything uncertain (blurred lines, tax shown separately); empty if none'
    }
  }
}

const PROMPT = `อ่านบิลหรือใบเสร็จในรูปนี้ แล้วกรอกข้อมูลตาม schema

- items: ทุกบรรทัดสินค้าหรืออาหารที่ซื้อ ตามลำดับในบิล ใช้ยอดรวมของบรรทัดนั้น (ราคาคูณจำนวนแล้ว)
- quantity: จำนวนชิ้นของบรรทัดนั้น บิลญี่ปุ่นมักพิมพ์จำนวนไว้บรรทัดถัดจากชื่อ เช่น 2コX単128 หรือ 3点 ให้นับเป็นของรายการเดียวกัน ไม่ต้องแยกเป็นหลายบรรทัด
- อย่าใส่บรรทัดยอดรวม ยอดรวมย่อย ภาษี ค่าบริการ เงินทอน หรือเงินที่จ่ายเป็นรายการ
- ส่วนลดใส่เป็นบรรทัดแยกที่มียอดติดลบ (เช่น 割引, 値引, クーポン)
- total คือยอดที่ต้องจ่ายจริง รวมภาษีและค่าบริการแล้ว (บิลญี่ปุ่น: 合計 หรือ お支払い ไม่ใช่ お預り หรือ お釣り)
- ถ้ามีภาษีแยกบวกเพิ่ม (外税) ให้ total รวมภาษีนั้นด้วย ไม่ต้องกระจายลงรายการ
- ถ้าอ่านตัวเลขบรรทัดไหนไม่ชัด ให้ใส่ค่าที่น่าจะเป็นที่สุด แล้วบอกใน remark
- ถ้ารูปไม่ใช่บิล ให้ is_receipt เป็น false และใส่ items เป็นรายการว่าง`

async function rateFor(from, to, date) {
  if (!from || !to || from === to) return { rate: 1, rateDate: date || null, source: 'same' }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date || '') && date <= new Date().toISOString().slice(0, 10) ? date : 'latest'
  for (const host of ['https://api.frankfurter.dev/v1', 'https://api.frankfurter.app']) {
    try {
      const r = await fetch(`${host}/${day}?base=${from}&symbols=${to}`)
      if (!r.ok) continue
      const j = await r.json()
      const rate = j?.rates?.[to]
      if (typeof rate === 'number' && rate > 0) return { rate, rateDate: j.date || null, source: 'ecb' }
    } catch {
      // try the next host; with none the page asks the person to type a rate
    }
  }
  return { rate: null, rateDate: null, source: 'none' }
}

function bad(res, status, code, message) {
  res.status(status).json({ error: code, message })
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return bad(res, 405, 'method', 'POST only')

  const supaUrl = process.env.VITE_SUPABASE_URL
  const supaKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!process.env.ANTHROPIC_API_KEY) return bad(res, 503, 'no_key', 'ANTHROPIC_API_KEY is not set')
  if (!supaUrl || !supaKey) return bad(res, 503, 'no_supabase', 'Supabase env vars are not set')

  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return bad(res, 401, 'auth', 'sign in first')
  const supa = createClient(supaUrl, supaKey, { auth: { persistSession: false } })
  const { data: who, error: authErr } = await supa.auth.getUser(token)
  if (authErr || !who?.user) return bad(res, 401, 'auth', 'sign in first')

  const { image, mediaType, targetCurrency, tripId } = req.body || {}
  if (typeof image !== 'string' || !image || image.length > MAX_B64) return bad(res, 400, 'image', 'image missing or too large')
  if (!MEDIA.has(mediaType)) return bad(res, 400, 'image', 'unsupported image type')
  if (typeof tripId !== 'string' || !UUID.test(tripId)) return bad(res, 400, 'trip', 'tripId missing')
  const target = /^[A-Z]{3}$/.test(targetCurrency || '') ? targetCurrency : 'THB'

  // Only members of the trip may scan, and each account has a daily cap, so a
  // stranger who signs up can't run up the Claude bill. The check runs in the
  // database as the caller (their own token), so it is the same rule the app uses.
  const asUser = createClient(supaUrl, supaKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  })
  const { error: quotaErr } = await asUser.rpc('claim_receipt_scan', { p_trip: tripId })
  if (quotaErr) {
    const msg = quotaErr.message || ''
    if (msg.includes('scan_limit')) return bad(res, 429, 'limit', 'daily scan limit reached')
    if (msg.includes('not_member')) return bad(res, 403, 'trip', 'not a member of this trip')
    if (quotaErr.code === 'PGRST202' || quotaErr.code === '42883') {
      return bad(res, 503, 'setup', 'run supabase/schema.sql again: claim_receipt_scan is missing')
    }
    return bad(res, 502, 'server', 'could not check the scan quota')
  }

  const client = new Anthropic()
  let response
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: PROMPT }
          ]
        }
      ]
    })
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return bad(res, 429, 'busy', 'rate limited')
    if (err instanceof Anthropic.AuthenticationError) return bad(res, 503, 'no_key', 'the API key was rejected')
    if (err instanceof Anthropic.BadRequestError) return bad(res, 400, 'claude', 'Claude could not read this request')
    if (err instanceof Anthropic.APIError) return bad(res, 502, 'claude', `Claude API error ${err.status}`)
    return bad(res, 502, 'claude', 'could not reach Claude')
  }

  if (response.stop_reason === 'refusal') return bad(res, 422, 'refused', 'the bill could not be read')
  if (response.stop_reason === 'max_tokens') return bad(res, 422, 'too_long', 'the bill is too long to read in one go')
  const text = response.content.find((b) => b.type === 'text')?.text
  let bill
  try {
    bill = JSON.parse(text)
  } catch {
    return bad(res, 502, 'parse', 'unexpected reply')
  }
  if (!bill.is_receipt) return bad(res, 422, 'not_receipt', 'this does not look like a bill')

  const currency = /^[A-Z]{3}$/.test(bill.currency || '') ? bill.currency : target
  const fx = await rateFor(currency, target, bill.date)
  res.status(200).json({ bill: { ...bill, currency }, fx: { from: currency, to: target, ...fx } })
}
