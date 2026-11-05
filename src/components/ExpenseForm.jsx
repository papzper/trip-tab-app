import { useMemo, useState } from 'react'
import { T } from '../i18n'
import { money, todayISO, toCents } from '../lib/format'
import { equalSplit } from '../lib/split'
import { ITEM_ICONS, DEFAULT_ICON } from '../lib/palette'

function detectEqual(amountCents, shares) {
  if (!shares || !shares.length) return true
  const base = Math.floor(amountCents / shares.length)
  return shares.every((s) => s.amount_cents === base || s.amount_cents === base + 1)
}

export default function ExpenseForm({ members, userId, currency, colorOf, payerName, initial, onSubmit, onCancel }) {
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
  const [mode, setMode] = useState(() =>
    editing && !detectEqual(initial.amount_cents, initialShares) ? 'custom' : 'equal'
  )
  const [custom, setCustom] = useState(() => {
    const c = {}
    initialShares.forEach((s) => {
      c[s.member_id] = String(s.amount_cents / 100)
    })
    return c
  })
  const [iconOpen, setIconOpen] = useState(false)
  const [payMethod, setPayMethod] = useState(initial?.pay_method || 'cash')
  const [cardName, setCardName] = useState(initial?.card_name || '')
  const [note, setNote] = useState(initial?.note || '')
  const [error, setError] = useState('')

  const amountCents = toCents(amount)
  const chosen = members.filter((m) => parts.has(m.id))

  const customSum = useMemo(
    () => chosen.reduce((sum, m) => sum + toCents(custom[m.id]), 0),
    [chosen, custom]
  )
  const remainder = amountCents - customSum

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
    let map
    if (mode === 'custom') {
      map = {}
      let sum = 0
      ids.forEach((id) => {
        const c = toCents(custom[id])
        map[id] = c
        sum += c
      })
      if (sum !== amountCents) {
        setError(T.errCustomSum)
        return
      }
    } else {
      map = equalSplit(amountCents, ids)
    }
    onSubmit({
      description: desc,
      amountCents,
      date: date || todayISO(),
      icon,
      payMethod,
      cardName: cardName.trim(),
      note: note.trim(),
      shares: ids.map((id) => ({ member_id: id, amount_cents: map[id] }))
    })
  }

  return (
    <div className="add-card">
      <h3>{editing ? T.editItemTitle : T.addItemTitle}</h3>
      <form onSubmit={submit}>
          {payerName && (
            <div className="paid-by">
              {T.lblPaidBy}: <strong>{payerName}</strong>
            </div>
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
                  ['cash', '💵 ' + T.payCash],
                  ['card', '💳 ' + T.payCard]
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

          <div className="split-mode">
            <span className="lab">{T.splitLabel}</span>
            <div className="opts">
              <label>
                <input type="radio" name="mode" checked={mode === 'equal'} onChange={() => setMode('equal')} />
                {T.equally}
              </label>
              <label>
                <input type="radio" name="mode" checked={mode === 'custom'} onChange={() => setMode('custom')} />
                {T.customAmt}
              </label>
            </div>
          </div>

          {mode === 'custom' && (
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
                      value={custom[m.id] || ''}
                      onChange={(e) => setCustom((c) => ({ ...c, [m.id]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
              <div className={'remainder ' + (remainder === 0 ? 'ok' : 'off')}>
                {remainder === 0
                  ? T.remOk
                  : remainder > 0
                    ? T.remLeft(money(remainder, currency))
                    : T.remOver(money(-remainder, currency))}
              </div>
            </>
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
