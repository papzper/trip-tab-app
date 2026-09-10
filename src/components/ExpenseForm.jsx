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
      shares: ids.map((id) => ({ member_id: id, amount_cents: map[id] }))
    })
  }

  return (
    <section className="block">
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

          <div className="who">
            <div className="who-label">{T.lblIcon}</div>
            <div className="icon-grid">
              {ITEM_ICONS.map((emo) => (
                <button
                  type="button"
                  key={emo}
                  aria-pressed={icon === emo}
                  onClick={() => setIcon(emo)}
                >
                  {emo}
                </button>
              ))}
            </div>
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
            {editing && (
              <button className="btn" type="button" onClick={onCancel}>
                {T.cancel}
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  )
}
