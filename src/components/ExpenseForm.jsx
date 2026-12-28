import { useMemo, useState } from 'react'
import { T } from '../i18n'
import { money, todayISO, toCents } from '../lib/format'
import { equalSplit } from '../lib/split'
import { ITEM_ICONS, DEFAULT_ICON } from '../lib/palette'
import { CARD_NAME_MAX, cardKey, hasCard, tidyCard } from '../lib/cards'

const NEW_CARD = '__new__'

function detectEqual(amountCents, shares) {
  if (!shares || !shares.length) return true
  const base = Math.floor(amountCents / shares.length)
  return shares.every((s) => s.amount_cents === base || s.amount_cents === base + 1)
}

// prefill: values handed over by the bill-scan journey (a new expense only);
// cardsOf(memberId): the cards to choose from for whoever paid;
// onEditScan: go back to that journey to change who had what.
export default function ExpenseForm({ members, userId, currency, colorOf, payerName, canPickPayer, initial, prefill, onEditScan, cardsOf, onSubmit, onCancel }) {
  const editing = !!initial
  const initialShares = initial?.shares || []
  const pre = !editing ? prefill : null
  const preIds = pre ? Object.keys(pre.shares).filter((id) => pre.shares[id] > 0) : []

  const [icon, setIcon] = useState(initial?.icon || pre?.icon || DEFAULT_ICON)
  const [description, setDescription] = useState(initial?.description || pre?.description || '')
  const [amount, setAmount] = useState(initial ? String(initial.amount_cents / 100) : pre ? (pre.amountCents / 100).toFixed(2) : '')
  const [date, setDate] = useState(initial?.spent_on || pre?.date || todayISO())
  const [parts, setParts] = useState(() => {
    if (editing) return new Set(initialShares.map((s) => s.member_id))
    if (pre) return new Set(preIds)
    return new Set(members.map((m) => m.id))
  })
  // Per-person amounts. Anyone the user hasn't typed into ("untouched")
  // follows the equal split of the total automatically; a typed value sticks.
  const [custom, setCustom] = useState(() => {
    const c = {}
    initialShares.forEach((s) => {
      c[s.member_id] = String(s.amount_cents / 100)
    })
    preIds.forEach((id) => (c[id] = (pre.shares[id] / 100).toFixed(2)))
    return c
  })
  const [touched, setTouched] = useState(() =>
    pre
      ? new Set(preIds)
      : editing && !detectEqual(initial.amount_cents, initialShares)
      ? new Set(initialShares.map((s) => s.member_id))
      : new Set()
  )
  // the trip owner may record an expense on behalf of whoever actually paid
  const viewerMemberId = members.find((m) => m.user_id === userId)?.id || ''
  // an open bill being closed keeps whoever paid it
  const [payerId, setPayerId] = useState(pre?.paidBy || viewerMemberId)
  const [iconOpen, setIconOpen] = useState(false)
  const [payMethod, setPayMethod] = useState(initial?.pay_method || 'cash')
  const [cardName, setCardName] = useState(tidyCard(initial?.card_name))
  const [newCard, setNewCard] = useState(null) // text of a card being added here, or null
  const [note, setNote] = useState(initial?.note || pre?.note || '')
  const [error, setError] = useState('')
  const cards = cardsOf(editing ? initial.paid_by_member_id : payerId)
  const cardOptions = cardName && !hasCard(cards, cardName) ? [...cards, cardName] : cards
  const cardValue = cardOptions.find((c) => cardKey(c) === cardKey(cardName)) || ''
  const typingCard = newCard !== null || cardOptions.length === 0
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
      cardName: typingCard ? tidyCard(newCard) : cardValue,
      cardIsNew: typingCard,
      note: note.trim(),
      shares: ids.map((id) => ({ member_id: id, amount_cents: map[id] }))
    })
  }

  return (
    <div className="add-card">
      <h3>{editing ? T.editItemTitle : T.addItemTitle}</h3>
      {pre && (
        <div className="scan-handoff">
          <span>{T.scanHandoff}</span>
          {onEditScan && (
            <button type="button" className="btn sm" onClick={onEditScan}>
              {T.scanEditAgain}
            </button>
          )}
        </div>
      )}
      <form onSubmit={submit}>
          {canPickPayer && !editing ? (
            <div className="who payer-pick">
              <label className="who-label" htmlFor="exp-payer">
                {T.lblPaidBy}
              </label>
              <select id="exp-payer" className="in" value={payerId} onChange={(e) => {
                setPayerId(e.target.value)
                setCardName('') // cards belong to the person who paid
                setNewCard(null)
              }}>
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
              {typingCard ? (
                <>
                  <input
                    id="card-name"
                    autoComplete="off"
                    className="in"
                    value={newCard || ''}
                    maxLength={CARD_NAME_MAX}
                    onChange={(e) => setNewCard(e.target.value)}
                    placeholder={T.phCardName}
                    autoFocus={cardOptions.length > 0}
                  />
                  <div className="card-under">
                    <span className="po-hint">{T.cardNewHint}</span>
                    {cardOptions.length > 0 && (
                      <button type="button" className="btn sm ghost" onClick={() => setNewCard(null)}>
                        {T.cardBackToList}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <select
                    id="card-name"
                    className="in"
                    value={cardValue}
                    onChange={(e) => {
                      if (e.target.value === NEW_CARD) setNewCard('')
                      else setCardName(e.target.value)
                    }}
                  >
                    <option value="">{T.cardPick}</option>
                    {cardOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    <option value={NEW_CARD}>{T.cardNew}</option>
                  </select>
                  <p className="po-hint">{T.cardManageHint}</p>
                </>
              )}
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
