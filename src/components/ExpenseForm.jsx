import { useMemo, useRef, useState } from 'react'
import { T } from '../i18n'
import { money, todayISO, toCents } from '../lib/format'
import { equalSplit } from '../lib/split'
import { ITEM_ICONS, DEFAULT_ICON } from '../lib/palette'
import { scanReceipt } from '../lib/receipt'
import ReceiptReview from './ReceiptReview.jsx'

function detectEqual(amountCents, shares) {
  if (!shares || !shares.length) return true
  const base = Math.floor(amountCents / shares.length)
  return shares.every((s) => s.amount_cents === base || s.amount_cents === base + 1)
}

export default function ExpenseForm({ members, userId, currency, colorOf, payerName, canPickPayer, initial, onSubmit, onCancel }) {
  const editing = !!initial
  const initialShares = initial?.shares || []

  const [icon, setIcon] = useState(initial?.icon || DEFAULT_ICON)
  const [description, setDescription] = useState(initial?.description || '')
  const [amount, setAmount] = useState(initial ? String(initial.amount_cents / 100) : '')
  const [date, setDate] = useState(initial?.spent_on || todayISO())
  const [parts, setParts] = useState(() => {
    if (editing) return new Set(initialShares.map((s) => s.member_id))
    return new Set(members.map((m) => m.id))
  })
  // Per-person amounts. Anyone the user hasn't typed into ("untouched")
  // follows the equal split of the total automatically; a typed value sticks.
  const [custom, setCustom] = useState(() => {
    const c = {}
    initialShares.forEach((s) => {
      c[s.member_id] = String(s.amount_cents / 100)
    })
    return c
  })
  const [touched, setTouched] = useState(() =>
    editing && !detectEqual(initial.amount_cents, initialShares)
      ? new Set(initialShares.map((s) => s.member_id))
      : new Set()
  )
  // the trip owner may record an expense on behalf of whoever actually paid
  const viewerMemberId = members.find((m) => m.user_id === userId)?.id || ''
  const [payerId, setPayerId] = useState(viewerMemberId)
  const [iconOpen, setIconOpen] = useState(false)
  const [payMethod, setPayMethod] = useState(initial?.pay_method || 'cash')
  const [cardName, setCardName] = useState(initial?.card_name || '')
  const [note, setNote] = useState(initial?.note || '')
  const [error, setError] = useState('')
  // bill scanning: null, 'reading', or { bill, fx } while the person checks it
  const [scan, setScan] = useState(null)
  const [scanError, setScanError] = useState('')
  const scanRef = useRef(null)

  async function onScanPicked(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setScanError('')
    setScan('reading')
    try {
      const res = await scanReceipt(file, currency || 'THB')
      setScan(res)
    } catch (err) {
      setScan(null)
      setScanError(T.scanErr[err.code] || T.scanErr.server)
    }
  }

  function applyScan(r) {
    setDescription(r.description)
    setAmount((r.amountCents / 100).toFixed(2))
    if (r.date) setDate(r.date)
    setIcon(r.icon)
    setNote(r.note)
    const ids = Object.keys(r.shares).filter((id) => r.shares[id] > 0)
    setParts(new Set(ids))
    const c = {}
    ids.forEach((id) => (c[id] = (r.shares[id] / 100).toFixed(2)))
    setCustom(c)
    setTouched(new Set(ids))
    setScan(null)
    setScanError('')
  }

  const amountCents = toCents(amount)
  const chosen = members.filter((m) => parts.has(m.id))

  const equalMap = useMemo(
    () => equalSplit(amountCents, chosen.map((m) => m.id)),
    [amountCents, chosen]
  )
  const valueOf = (id) =>
    touched.has(id) ? custom[id] ?? '' : amountCents > 0 ? (equalMap[id] / 100).toFixed(2) : ''
  const enteredSum = chosen.reduce((sum, m) => sum + toCents(valueOf(m.id)), 0)
  const diff = amountCents - enteredSum

  function setPersonAmount(id, value) {
    setCustom((c) => ({ ...c, [id]: value }))
    setTouched((cur) => new Set(cur).add(id))
  }
  function resplit() {
    setTouched(new Set())
  }

  function nameOf(m) {
    return m.user_id === userId ? T.you : m.display_name
  }

  function togglePart(id) {
    setParts((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function submit(e) {
    e.preventDefault()
    setError('')
    const desc = description.trim()
    if (!desc || amountCents <= 0) {
      setError(T.errNeedFields)
      return
    }
    const ids = members.filter((m) => parts.has(m.id)).map((m) => m.id)
    if (!ids.length) {
      setError(T.errNeedPerson)
      return
    }
    const map = {}
    let sum = 0
    ids.forEach((id) => {
      const c = toCents(valueOf(id))
      map[id] = c
      sum += c
    })
    if (sum !== amountCents) {
      setError(T.errDiff)
      return
    }
    onSubmit({
      description: desc,
      amountCents,
      date: date || todayISO(),
      icon,
      paidBy: canPickPayer && !editing ? payerId : null,
      payMethod,
      cardName: cardName.trim(),
      note: note.trim(),
      shares: ids.map((id) => ({ member_id: id, amount_cents: map[id] }))
    })
  }

  if (scan && scan !== 'reading') {
    return (
      <ReceiptReview
        bill={scan.bill}
        fx={scan.fx}
        members={members}
        startWith={members.filter((m) => parts.has(m.id)).map((m) => m.id)}
        nameOf={nameOf}
        colorOf={colorOf}
        currency={currency}
        onApply={applyScan}
        onBack={() => setScan(null)}
      />
    )
  }

  return (
    <div className="add-card">
      <h3>{editing ? T.editItemTitle : T.addItemTitle}</h3>
      {!editing && (
        <div className="scan-entry">
          <input ref={scanRef} type="file" accept="image/*" hidden onChange={onScanPicked} />
          <button type="button" className="scan-btn" disabled={scan === 'reading'} onClick={() => scanRef.current?.click()}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8a2 2 0 0 1 2-2h1.5l1.4-2h6.2l1.4 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
              <circle cx="12" cy="12.5" r="3.5" />
            </svg>
            <span className="scan-btn-text">
              <strong>{scan === 'reading' ? T.scanReading : T.scanBtn}</strong>
              <span>{scan === 'reading' ? T.scanReadingHint : T.scanBtnHint}</span>
            </span>
          </button>
          {scanError && <div className="remainder off">{scanError}</div>}
        </div>
      )}
      <form onSubmit={submit}>
          {canPickPayer && !editing ? (
            <div className="who payer-pick">
              <label className="who-label" htmlFor="exp-payer">
                {T.lblPaidBy}
              </label>
              <select id="exp-payer" className="in" value={payerId} onChange={(e) => setPayerId(e.target.value)}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {nameOf(m)}
                  </option>
                ))}
              </select>
              {payerId !== viewerMemberId && <div className="pp-hint">{T.payerOnBehalf}</div>}
            </div>
          ) : (
            payerName && (
              <div className="paid-by">
                {T.lblPaidBy}: <strong>{payerName}</strong>
              </div>
            )
          )}
          <div className="add-grid">
            <div>
              <label>{T.lblWhat}</label>
              <input
                className="in"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={T.phWhat}
                required
              />
            </div>
            <div>
              <label>{T.lblAmount}</label>
              <input
                className="in num"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </div>
            <div>
              <label>{T.lblDate}</label>
              <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          <div className="add-grid2">
            <div className="cell-icon">
              <div className="who-label">{T.lblIcon}</div>
              <button
                type="button"
                className="icon-trigger"
                aria-expanded={iconOpen}
                onClick={() => setIconOpen((o) => !o)}
              >
                <span className="icon-cur">{icon}</span>
                <span>{T.changeIcon}</span>
                <span className="caret">{iconOpen ? '▴' : '▾'}</span>
              </button>
            </div>
            <div className="cell-pay">
              <div className="who-label">{T.lblPayMethod}</div>
              <div className="seg" role="radiogroup" aria-label={T.lblPayMethod}>
                {[
                  ['cash', T.payCash],
                  ['card', T.payCard]
                ].map(([v, label]) => (
                  <button
                    type="button"
                    key={v}
                    role="radio"
                    aria-checked={payMethod === v}
                    onClick={() => setPayMethod(v)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {iconOpen && (
              <div className="icon-grid icon-pop">
                {ITEM_ICONS.map((emo) => (
                  <button
                    type="button"
                    key={emo}
                    aria-pressed={icon === emo}
                    onClick={() => {
                      setIcon(emo)
                      setIconOpen(false)
                    }}
                  >
                    {emo}
                  </button>
                ))}
              </div>
            )}
          </div>

          {payMethod === 'card' && (
            <div className="who">
              <label className="who-label" htmlFor="card-name">{T.lblCardName}</label>
              <input
                id="card-name"
                className="in"
                value={cardName}
                maxLength={60}
                onChange={(e) => setCardName(e.target.value)}
                placeholder={T.phCardName}
              />
            </div>
          )}

          <div className="who">
            <label className="who-label" htmlFor="exp-note">{T.lblNote}</label>
            <textarea
              id="exp-note"
              className="in note-in"
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={T.phNote}
            />
          </div>

          <div className="who">
            <div className="who-label">{T.whoShares}</div>
            <div className="who-chips">
              {members.map((m) => (
                <label
                  key={m.id}
                  className={colorOf ? 'who-friend' : undefined}
                  style={colorOf ? { '--c': colorOf(m) } : undefined}
                >
                  <input type="checkbox" checked={parts.has(m.id)} onChange={() => togglePart(m.id)} />
                  {colorOf && <span className="dot-sm" style={{ background: colorOf(m) }} />}
                  {nameOf(m)}
                </label>
              ))}
            </div>
          </div>

          {chosen.length > 0 && (
            <div className="who">
              <div className="who-label-row">
                <span className="who-label">{T.lblPerPerson}</span>
                <button type="button" className="btn sm ghost" onClick={resplit}>
                  {T.resplit}
                </button>
              </div>
              <div className="pp-hint">{T.perPersonHint}</div>
              <div className="custom-splits">
                {chosen.map((m) => (
                  <div className="cs" key={m.id}>
                    <span>{nameOf(m)}</span>
                    <input
                      className="in cs-in num"
                      type="number"
                      step="0.01"
                      min="0"
                      inputMode="decimal"
                      value={valueOf(m.id)}
                      onChange={(e) => setPersonAmount(m.id, e.target.value)}
                      aria-label={nameOf(m)}
                    />
                  </div>
                ))}
              </div>
              <div
                className={'remainder ' + (amountCents > 0 && diff === 0 ? 'ok' : amountCents > 0 ? 'off' : 'idle')}
                role="status"
                aria-live="polite"
              >
                {amountCents <= 0
                  ? T.diffEnterTotal
                  : diff === 0
                    ? T.diffOk
                    : diff > 0
                      ? T.diffShort(money(enteredSum, currency), money(amountCents, currency), money(diff, currency))
                      : T.diffOver(money(enteredSum, currency), money(amountCents, currency), money(-diff, currency))}
              </div>
            </div>
          )}

          {error && <div className="remainder off">{error}</div>}

          <div className="add-actions">
            <button className="btn primary" type="submit">
              {editing ? T.saveChanges : T.addItemBtn}
            </button>
            <button className="btn" type="button" onClick={onCancel}>
              {T.cancel}
            </button>
          </div>
      </form>
    </div>
  )
}
