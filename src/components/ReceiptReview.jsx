import { useMemo, useState } from 'react'
import { T } from '../i18n'
import { money } from '../lib/format'
import { CATEGORY_ICON, splitBill } from '../lib/receipt'

const NOTE_MAX = 500

function billMoney(amount, currency) {
  try {
    return new Intl.NumberFormat('th-TH', {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      maximumFractionDigits: 2
    }).format(amount || 0)
  } catch {
    return `${amount} ${currency}`
  }
}

// The bill as Claude read it, for the person to check and to say who had what.
// startWith: member ids ticked by default on every line.
export default function ReceiptReview({ bill, fx, members, startWith, nameOf, colorOf, currency, onApply, onBack }) {
  const same = fx.from === fx.to
  const [store, setStore] = useState(bill.store_name_th || bill.store_name || '')
  const [rate, setRate] = useState(fx.rate ? String(Number(fx.rate.toPrecision(6))) : same ? '1' : '')
  const [total, setTotal] = useState(String(bill.total ?? ''))
  const [items, setItems] = useState(() =>
    (bill.items || []).map((it, i) => ({
      key: i,
      name: it.name,
      name_th: it.name_th,
      quantity: it.quantity,
      amount: String(it.amount),
      who: new Set(startWith)
    }))
  )
  const [error, setError] = useState('')

  const rateNum = parseFloat(String(rate).replace(',', '.')) || 0
  const totalNum = parseFloat(String(total).replace(',', '.')) || 0
  const result = useMemo(
    () =>
      splitBill(
        items.map((it) => ({ amount: parseFloat(it.amount) || 0, who: it.who })),
        totalNum,
        rateNum
      ),
    [items, totalNum, rateNum]
  )

  function setItem(key, patch) {
    setItems((cur) => cur.map((it) => (it.key === key ? { ...it, ...patch } : it)))
  }
  function toggle(key, id) {
    setItems((cur) =>
      cur.map((it) => {
        if (it.key !== key) return it
        const who = new Set(it.who)
        if (who.has(id)) who.delete(id)
        else who.add(id)
        return { ...it, who }
      })
    )
  }
  function setAll(key, on) {
    setItem(key, { who: new Set(on ? members.map((m) => m.id) : []) })
  }
  function everyLine(id, on) {
    setItems((cur) =>
      cur.map((it) => {
        const who = new Set(it.who)
        if (on) who.add(id)
        else who.delete(id)
        return { ...it, who }
      })
    )
  }

  function apply() {
    setError('')
    if (!items.length) return setError(T.scanErrNoItems)
    if (!same && !(rateNum > 0)) return setError(T.scanErrRate)
    if (!(totalNum > 0)) return setError(T.scanErrTotal)
    if (result.error === 'unassigned') return setError(T.scanErrUnassigned)
    if (result.error === 'negative') return setError(T.scanErrNegative)
    if (result.error) return setError(T.scanErrTotal)

    const lines = items.map((it) => {
      const who = members.filter((m) => it.who.has(m.id)).map(nameOf)
      const label = it.name_th && it.name_th !== it.name ? `${it.name_th} (${it.name})` : it.name
      return `${label} ${billMoney(parseFloat(it.amount) || 0, fx.from)}: ${who.length === members.length ? T.scanEveryone : who.join(', ')}`
    })
    const head = [
      bill.store_name && bill.store_name !== store ? bill.store_name : null,
      same ? null : T.scanNoteRate(billMoney(totalNum, fx.from), rate, fx.from, fx.to)
    ].filter(Boolean)
    let note = [...head, ...lines].join('\n')
    if (note.length > NOTE_MAX) note = note.slice(0, NOTE_MAX - 1) + '…'

    onApply({
      description: store.trim() || bill.store_name || T.scanDefaultName,
      amountCents: result.totalCents,
      date: /^\d{4}-\d{2}-\d{2}$/.test(bill.date || '') ? bill.date : null,
      icon: CATEGORY_ICON[bill.category] || CATEGORY_ICON.other,
      note,
      shares: result.cents
    })
  }

  const gap = result.gap || 0
  const allIds = members.map((m) => m.id)

  return (
    <div className="add-card scan-card">
      <h3>{T.scanReviewTitle}</h3>
      <p className="scan-lede">{T.scanReviewLede}</p>

      <div className="who">
        <label className="who-label" htmlFor="scan-store">
          {T.scanStore}
        </label>
        <input id="scan-store" className="in" value={store} maxLength={120} onChange={(e) => setStore(e.target.value)} />
        {bill.store_name && bill.store_name !== store && <div className="scan-orig">{bill.store_name}</div>}
      </div>

      {!same && (
        <div className="who">
          <label className="who-label" htmlFor="scan-rate">
            {T.scanRateLbl}
          </label>
          <div className="scan-rate">
            <span>1 {fx.from} =</span>
            <input
              id="scan-rate"
              className="in num"
              type="number"
              step="any"
              min="0"
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
            <span>{fx.to}</span>
          </div>
          <div className="pp-hint">{fx.rate ? T.scanRateFrom(fx.rateDate || '') : T.scanRateNone}</div>
        </div>
      )}

      {bill.remark && <div className="scan-remark">{bill.remark}</div>}

      <div className="who">
        <div className="who-label-row">
          <span className="who-label">{T.scanItems(items.length)}</span>
        </div>
        <div className="scan-everyone">
          <span className="pp-hint">{T.scanWholeBill}</span>
          <div className="who-chips">
            {members.map((m) => {
              const onAll = items.length > 0 && items.every((it) => it.who.has(m.id))
              return (
                <label key={m.id} className={colorOf ? 'who-friend' : undefined} style={colorOf ? { '--c': colorOf(m) } : undefined}>
                  <input type="checkbox" checked={onAll} onChange={() => everyLine(m.id, !onAll)} />
                  {colorOf && <span className="dot-sm" style={{ background: colorOf(m) }} />}
                  {nameOf(m)}
                </label>
              )
            })}
          </div>
        </div>

        <ul className="scan-items">
          {items.map((it) => {
            const amt = parseFloat(it.amount) || 0
            const everyone = allIds.every((id) => it.who.has(id))
            return (
              <li className={'scan-item' + (it.who.size === 0 ? ' unassigned' : '')} key={it.key}>
                <div className="scan-item-top">
                  <div className="scan-item-name">
                    <strong>{it.name_th || it.name}</strong>
                    {it.name_th && it.name !== it.name_th && <span className="scan-orig">{it.name}</span>}
                    {it.quantity > 1 && <span className="scan-qty">{T.scanQty(it.quantity)}</span>}
                  </div>
                  <div className="scan-item-amt">
                    <input
                      className="in num"
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={it.amount}
                      aria-label={T.scanAmountOf(it.name_th || it.name)}
                      onChange={(e) => setItem(it.key, { amount: e.target.value })}
                    />
                    {!same && rateNum > 0 && <span className="scan-conv">≈ {money(Math.round(amt * rateNum * 100), currency)}</span>}
                  </div>
                </div>
                <div className="scan-item-who">
                  <button type="button" className={'scan-all' + (everyone ? ' on' : '')} aria-pressed={everyone} onClick={() => setAll(it.key, !everyone)}>
                    {T.scanEveryone}
                  </button>
                  {members.map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      className={'scan-who' + (it.who.has(m.id) ? ' on' : '')}
                      style={colorOf ? { '--c': colorOf(m) } : undefined}
                      aria-pressed={it.who.has(m.id)}
                      onClick={() => toggle(it.key, m.id)}
                    >
                      {nameOf(m)}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn sm ghost scan-drop"
                    onClick={() => setItems((cur) => cur.filter((x) => x.key !== it.key))}
                  >
                    {T.scanDropItem}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      {Math.abs(gap) >= 0.01 && (
        <div className="scan-gap">
          <span>{gap > 0 ? T.scanGapPlus : T.scanGapMinus}</span>
          <span className="num">{billMoney(gap, fx.from)}</span>
        </div>
      )}

      <div className="who scan-total">
        <label className="who-label" htmlFor="scan-total">
          {T.scanTotal}
        </label>
        <div className="scan-rate">
          <input
            id="scan-total"
            className="in num"
            type="number"
            step="any"
            min="0"
            inputMode="decimal"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
          />
          <span>{fx.from}</span>
          {!same && result.totalCents > 0 && <strong className="scan-conv">= {money(result.totalCents, currency)}</strong>}
        </div>
      </div>

      {!result.error && (
        <div className="who">
          <div className="who-label">{T.scanPerPerson}</div>
          <ul className="scan-people">
            {members
              .filter((m) => result.cents[m.id] > 0)
              .map((m) => (
                <li key={m.id}>
                  <span>
                    {colorOf && <span className="dot-sm" style={{ background: colorOf(m) }} />}
                    {nameOf(m)}
                  </span>
                  <span className="num">
                    {money(result.cents[m.id], currency)}
                    {!same && <span className="scan-orig"> {billMoney(result.billShare[m.id], fx.from)}</span>}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}

      {error && <div className="remainder off">{error}</div>}

      <div className="add-actions">
        <button type="button" className="btn primary" onClick={apply}>
          {T.scanApply}
        </button>
        <button type="button" className="btn" onClick={onBack}>
          {T.scanBack}
        </button>
      </div>
    </div>
  )
}
