import { useState } from 'react'
import { T } from '../i18n'
import { money, fmtDate } from '../lib/format'
import { DEFAULT_ICON } from '../lib/palette'

// Where the money goes: how much to pay to each credit card, how much to keep as cash.
// groups: see lib/payout.js; onEdit(expense) opens the expense to set or fix its card.
export default function PayoutPanel({ groups, currency, onEdit }) {
  const [open, setOpen] = useState({})
  const m = (cents) => money(cents, currency)
  if (!groups.length) return <div className="empty">{T.poEmpty}</div>

  const sum = (kind, k) => groups.filter((g) => g.kind === kind).reduce((s, g) => s + g[k], 0)
  const inCard = sum('card', 'received')
  const inCash = sum('cash', 'received')
  const inNone = sum('none', 'received')
  const inAll = inCard + inCash + inNone

  return (
    <>
      <p className="po-lede">
        {inAll === 0 ? T.poNothingIn : T.poLede(m(inAll), [inCard && T.poToCard(m(inCard)), inCash && T.poToCash(m(inCash)), inNone && T.poToNone(m(inNone))].filter(Boolean))}
      </p>
      <ul className="po-list">
        {groups.map((g) => {
          const isOpen = !!open[g.key]
          const cash = g.kind === 'cash'
          const title = g.kind === 'card' ? g.name || T.poCardNoName : cash ? T.payCash : T.poNoMethod
          const unclear = g.kind === 'none' || (g.kind === 'card' && !g.name)
          return (
            <li className="po" key={g.key}>
              <div className="po-head">
                <h4>{title}</h4>
                <div className="po-amt">
                  <span>{g.kind === 'card' ? T.poPayCard : cash ? T.poKeepCash : T.poSpent}</span>
                  <strong className="num">{m(cash ? g.received + g.pending : g.total)}</strong>
                </div>
              </div>
              {unclear && <p className="po-hint">{g.kind === 'none' ? T.poNoMethodHint : T.poCardNoNameHint}</p>}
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
              <button type="button" className="btn sm" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))}>
                {isOpen ? T.poHideItems : T.poShowItems(g.items.length)}
              </button>
              {isOpen && (
                <div className="bal-item-list">
                  {g.items.map(({ expense: e, total }) => (
                    <button type="button" className="bal-item po-item" key={e.id} title={T.poEditItem} onClick={() => onEdit(e)}>
                      <span className="bal-item-main">
                        <span className="bal-item-title">
                          <span className="bal-item-ico">{e.icon || DEFAULT_ICON}</span>
                          {e.description}
                        </span>
                        <span className="bal-item-sub">{fmtDate(e.spent_on)}</span>
                      </span>
                      <span className="bal-item-amt num">{m(total)}</span>
                    </button>
                  ))}
                  <p className="po-hint">{T.poEditHint}</p>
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
