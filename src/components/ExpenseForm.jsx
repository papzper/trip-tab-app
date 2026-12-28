import { useEffect, useMemo, useState } from 'react'
import { T } from '../i18n'
import { fmtDate, money, todayISO, toCents } from '../lib/format'
import { equalSplit } from '../lib/split'
import { ITEM_ICONS, DEFAULT_ICON } from '../lib/palette'
import { CARD_NAME_MAX, cardKey, hasCard, tidyCard } from '../lib/cards'
import { guessIcon } from '../lib/guessIcon'

// currencies people usually spend in on a trip; the trip's own comes first
const CURRENCIES = ['THB', 'JPY', 'KRW', 'CNY', 'TWD', 'HKD', 'SGD', 'MYR', 'VND', 'IDR', 'PHP', 'USD', 'EUR', 'GBP', 'AUD', 'CHF']

function fmtIn(value, cur) {
  try {
    return new Intl.NumberFormat('th-TH', { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 2 }).format(value || 0)
  } catch {
    return `${value} ${cur}`
  }
}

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
  // a new expense guesses its icon from the name until someone picks one
  const [iconPicked, setIconPicked] = useState(!!(initial || pre?.icon))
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
  const [payMethod, setPayMethod] = useState(initial?.pay_method || 'cash')
  const [cardName, setCardName] = useState(tidyCard(initial?.card_name))
  const [newCard, setNewCard] = useState(null) // text of a card being added here, or null
  const [note, setNote] = useState(initial?.note || pre?.note || '')
  const [error, setError] = useState('')
  const cards = cardsOf(editing ? initial.paid_by_member_id : payerId)
  const cardOptions = cardName && !hasCard(cards, cardName) ? [...cards, cardName] : cards
  const cardValue = cardOptions.find((c) => cardKey(c) === cardKey(cardName)) || ''
  const typingCard = newCard !== null || cardOptions.length === 0
  // spent in another currency: typed as on the bill, converted at a rate
  const [spentIn, setSpentIn] = useState(currency)
  const [rate, setRate] = useState('')
  const [rateInfo, setRateInfo] = useState(null) // { date } when looked up, { none: true } when it couldn't be
  const foreign = spentIn !== currency
  const rateNum = parseFloat(String(rate).replace(',', '.')) || 0
  const amountCents = foreign ? Math.round(toCents(amount) * rateNum) : toCents(amount)

  // look the rate up (European Central Bank, via Frankfurter) when the currency or day changes;
  // it can always be typed over, e.g. with the card's rate
  useEffect(() => {
    if (!foreign) return
    let gone = false
    setRateInfo(null)
    const day = /^\d{4}-\d{2}-\d{2}$/.test(date) && date < todayISO() ? date : 'latest'
    fetch(`https://api.frankfurter.dev/v1/${day}?base=${spentIn}&symbols=${currency}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (gone) return
        const v = j?.rates?.[currency]
        if (typeof v === 'number' && v > 0) {
          setRate(String(Number(v.toPrecision(6))))
          setRateInfo({ date: j.date })
        } else setRateInfo({ none: true })
      })
      .catch(() => !gone && setRateInfo({ none: true }))
    return () => {
      gone = true
    }
  }, [foreign, spentIn, currency, date])
  const chosen = members.filter((m) => parts.has(m.id))

  const equalMap = useMemo(
    () => equalSplit(amountCents, chosen.map((m) => m.id)),
    [amountCents, chosen]
  )
  const valueOf = (id) =>
    touched.has(id) ? custom[id] ?? '' : amountCents > 0 ? (equalMap[id] / 100).toFixed(2) : ''
  const enteredSum = chosen.reduce((sum, m) => sum + toCents(valueOf(m.id)), 0)
  // even split unless someone's amount was typed (or came from a bill / an uneven expense)
  const [splitMode, setSplitMode] = useState(touched.size ? 'custom' : 'equal')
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
    if (foreign && !(rateNum > 0)) {
      setError(T.formNeedRate)
      return
    }
    const fxNote = foreign ? T.scanNoteRate(fmtIn(parseFloat(amount), spentIn), rate, spentIn, currency) : ''
    onSubmit({
      description: desc,
      amountCents,
      date: date || todayISO(),
      icon,
      paidBy: canPickPayer && !editing ? payerId : null,
      payMethod,
      cardName: typingCard ? tidyCard(newCard) : cardValue,
      cardIsNew: typingCard,
      note: [note.trim(), fxNote].filter(Boolean).join('\n'),
      shares: ids.map((id) => ({ member_id: id, amount_cents: map[id] }))
    })
  }

  const perHead = chosen.length && amountCents > 0 ? equalMap[chosen[0].id] : 0
  const evenText = chosen.length
    ? amountCents > 0
      ? T.formEvenEach(chosen.length, money(perHead, currency))
      : T.formEvenN(chosen.length)
    : T.errNeedPerson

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
        <div className="xf-amount">
          <label htmlFor="exp-amount">{T.lblAmount}</label>
          <div className="xf-amount-row">
            <input
              id="exp-amount"
              className="in num xf-amount-in"
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              autoFocus={!editing && !pre}
              required
            />
            {!editing && !pre ? (
              <select className="in xf-cur" aria-label={T.currency} value={spentIn} onChange={(e) => { setSpentIn(e.target.value); setRate('') }}>
                {[currency, ...CURRENCIES.filter((c) => c !== currency)].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : (
              <span className="xf-cur-fixed">{currency}</span>
            )}
          </div>
          {foreign && (
            <div className="xf-fx">
              <div className="scan-rate">
                <span>{T.formRate} 1 {spentIn} =</span>
                <input className="in num" type="number" step="any" min="0" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} aria-label={T.scanRateLbl} />
                <span>{currency}</span>
              </div>
              <div className="pp-hint">
                {amountCents > 0 ? T.formConverted(money(amountCents, currency)) + ' · ' : ''}
                {rateInfo?.date ? T.formRateFrom(fmtDate(rateInfo.date)) : rateInfo?.none ? T.scanRateNone : T.formRateLoading}
              </div>
            </div>
          )}
        </div>

        <div className="who">
          <label className="who-label" htmlFor="exp-what">{T.lblWhat}</label>
          <div className="xf-what">
            <span className="xf-what-icon" aria-hidden="true">{icon}</span>
            <input
              id="exp-what"
              className="in"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value)
                if (!iconPicked) setIcon(guessIcon(e.target.value) || DEFAULT_ICON)
              }}
              placeholder={T.phWhat}
              required
            />
          </div>
        </div>

        <div className="add-grid2">
          {canPickPayer && !editing ? (
            <div>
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
            </div>
          ) : (
            <div>
              <div className="who-label">{T.lblPaidBy}</div>
              <div className="xf-static">{payerName || T.you}</div>
            </div>
          )}
          <div>
            <label className="who-label" htmlFor="exp-date">{T.lblDate}</label>
            <input id="exp-date" className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        {canPickPayer && !editing && payerId !== viewerMemberId && <div className="pp-hint">{T.payerOnBehalf}</div>}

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
            <div className="seg" role="radiogroup" aria-label={T.lblPerPerson}>
              {[
                ['equal', T.formEven],
                ['custom', T.formCustom]
              ].map(([v, label]) => (
                <button
                  type="button"
                  key={v}
                  role="radio"
                  aria-checked={splitMode === v}
                  onClick={() => {
                    setSplitMode(v)
                    if (v === 'equal') resplit()
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {splitMode === 'equal' ? (
              <div className="pp-hint xf-even">{evenText}</div>
            ) : (
              <>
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
              </>
            )}
          </div>
        )}

        <div className="who">
          <div className="who-label">{T.lblPayMethod}</div>
          <div className="seg" role="radiogroup" aria-label={T.lblPayMethod}>
            {[
              ['cash', T.payCash],
              ['card', T.payCard]
            ].map(([v, label]) => (
              <button type="button" key={v} role="radio" aria-checked={payMethod === v} onClick={() => setPayMethod(v)}>
                {label}
              </button>
            ))}
          </div>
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

        <details className="xf-more" open={!!(initial?.note || pre?.note) || undefined}>
          <summary>{T.formMore}</summary>
          <div className="who">
            <div className="who-label">{T.lblIcon}</div>
            <div className="icon-grid">
              {ITEM_ICONS.map((emo) => (
                <button
                  type="button"
                  key={emo}
                  aria-pressed={icon === emo}
                  onClick={() => {
                    setIcon(emo)
                    setIconPicked(true)
                  }}
                >
                  {emo}
                </button>
              ))}
            </div>
          </div>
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
        </details>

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
