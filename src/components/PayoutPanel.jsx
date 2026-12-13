import { useState } from 'react'
import { T } from '../i18n'
import { money, fmtDate } from '../lib/format'
import { DEFAULT_ICON } from '../lib/palette'

const localDay = (ts) => fmtDate(new Date(ts).toLocaleDateString('sv-SE')) // YYYY-MM-DD in local time

// Where the money goes: how much to pay to each credit card, how much to keep as cash.
// groups: see lib/payout.js; onEdit(expense) opens the expense to set or fix its card;
// onCardPaid(expenseIds, paid) records (or undoes) having paid the card company.
export default function PayoutPanel({ groups, currency, onEdit, onCardPaid }) {
  const [open, setOpen] = useState({})
  // expense id -> paid or not, as just ticked, until the saved state has loaded
  const [saving, setSaving] = useState({})
  async function mark(ids, paid) {
    setSaving((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, paid])) }))
    await onCardPaid(ids, paid)
    setSaving((s) => Object.fromEntries(Object.entries(s).filter(([id]) => !ids.includes(id))))
  }
  const m = (cents) => money(cents, currency)
  if (!groups.length) return <div className="empty">{T.poEmpty}</div>

  const sum = (kind, k) => groups.filter((g) => g.kind === kind).reduce((s, g) => s + g[k], 0)
  const inCard = sum('card', 'toCard')
  const inBack = sum('card', 'back')
  const inCash = sum('cash', 'received')
  const inNone = sum('none', 'received')
  const inAll = inCard + inBack + inCash + inNone

  return (
    <>
      <p className="po-lede">
        {inAll === 0 ? T.poNothingIn : T.poLede(m(inAll), [inCard && T.poToCard(m(inCard)), inBack && T.poBack(m(inBack)), inCash && T.poToCash(m(inCash)), inNone && T.poToNone(m(inNone))].filter(Boolean))}
      </p>
      <ul className="po-list">
        {groups.map((g) => {
          const isOpen = !!open[g.key]
          const cash = g.kind === 'cash'
          const card = g.kind === 'card'
          const settled = card && g.left === 0 && g.paid > 0
          const busy = g.items.some((i) => i.expense.id in saving)
          const isPaid = (i) => saving[i.expense.id] ?? (i.paid > 0 && i.left === 0)
          const title = g.kind === 'card' ? g.name || T.poCardNoName : cash ? T.payCash : T.poNoMethod
          const unclear = g.kind === 'none' || (g.kind === 'card' && !g.name)
          return (
            <li className="po" key={g.key}>
              <div className="po-head">
                <h4>{title}</h4>
                <div className="po-amt">
                  <span className={settled ? 'po-done' : undefined}>
                    {settled ? T.poPaidDone : card ? (g.paid > 0 ? T.poLeftCard : T.poPayCard) : cash ? T.poKeepCash : T.poSpent}
                  </span>
                  <strong className="num">{m(cash ? g.received + g.pending : card && !settled ? g.left : g.total)}</strong>
                </div>
              </div>
              {unclear && <p className="po-hint">{g.kind === 'none' ? T.poNoMethodHint : T.poCardNoNameHint}</p>}
              {g.paid > 0 && (
                <p className="po-hint">
                  {[!settled && T.poPaidPart(m(g.paid), m(g.total)), g.lastPaid && T.poPaidOn(localDay(g.lastPaid.at))].filter(Boolean).join(', ')}
                </p>
              )}
              <dl className="po-parts">
                <div>
                  <dt>{T.poReceived}</dt>
                  <dd className={'num' + (g.received > 0 ? ' in-hand' : '')}>{m(g.received)}</dd>
                </div>
                <div>
                  <dt>{T.poPending}</dt>
                  <dd className="num">{m(g.pending)}</dd>
                </div>
                <div className={cash ? 'po-aside' : undefined}>
                  <dt>{cash ? T.poOwnCash : T.poOwn}</dt>
                  <dd className="num">{m(g.own)}</dd>
                </div>
              </dl>
              <div className="po-acts">
                {card && g.left > 0 && (
                  <button type="button" className="btn sm primary" disabled={busy} onClick={() => mark(g.items.filter((i) => i.left > 0).map((i) => i.expense.id), true)}>
                    {g.paid > 0 ? T.poMarkPaidAgain(m(g.left)) : T.poMarkPaid}
                  </button>
                )}
                <button type="button" className="btn sm" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))}>
                  {isOpen ? T.poHideItems : card ? T.poPickPaid(g.items.filter(isPaid).length, g.items.length) : T.poShowItems(g.items.length)}
                </button>
                {g.lastPaid && (
                  <button
                    type="button"
                    className="btn sm ghost"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(T.poConfirmUndo(title, m(g.lastPaid.cents), localDay(g.lastPaid.at)))) mark(g.lastPaid.ids, false)
                    }}
                  >
                    {T.poUndoPaid}
                  </button>
                )}
              </div>
              {isOpen && (
                <div className="bal-item-list">
                  {g.items.map((i) => {
                    const e = i.expense
                    const done = card && isPaid(i)
                    return (
                      <div className="po-row" key={e.id}>
                        {card && (
                          <label className="po-tick">
                            <input
                              type="checkbox"
                              checked={done}
                              disabled={e.id in saving}
                              aria-label={T.poTick(e.description)}
                              onChange={() => mark([e.id], !done)}
                            />
                          </label>
                        )}
                        <button type="button" className="bal-item po-item" title={T.poEditItem} onClick={() => onEdit(e)}>
                          <span className="bal-item-main">
                            <span className="bal-item-title">
                              <span className="bal-item-ico">{e.icon || DEFAULT_ICON}</span>
                              {e.description}
                            </span>
                            <span className="bal-item-sub">
                              {[
                                fmtDate(e.spent_on),
                                done ? T.poItemPaid(i.paid > 0 && e.card_paid_at && localDay(e.card_paid_at)) : i.paid > 0 && i.left > 0 && T.poItemPart(m(i.paid), m(i.left))
                              ]
                                .filter(Boolean)
                                .join(', ')}
                            </span>
                          </span>
                          <span className="bal-item-amt num">{m(i.total)}</span>
                        </button>
                      </div>
                    )
                  })}
                  <p className="po-hint">{card ? T.poPickHint : T.poEditHint}</p>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <p className="po-hint">{T.poFoot}</p>
    </>
  )
}
