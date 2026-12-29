import { useMemo } from 'react'
import { T } from '../i18n'
import { fmtDate, money } from '../lib/format'
import { tidyCard } from '../lib/cards'
import { settlePlan } from '../lib/settle'
import { paymentEvents, realFlows, routeNotes, storyOf } from '../lib/story'
import { SlipThumb, fmtWhen } from './PaymentModal.jsx'
import NetBreakdown from './NetBreakdown.jsx'
import SettleDiagram from './SettleDiagram.jsx'

// The whole trip on one page, read-only, told the way people think about it:
// who owed whom at the start (and for which items), what each person had to
// pay or get as a sum, the real money that changed hands (when, slip), and
// what's still open. Booking details (which items each transfer ticked off,
// circles that cancelled) stay folded away. Shown once the owner ends the trip, or
// opened from the trip header at any time.
export default function TripReport({ trip, members, expenses, viewerId, nameOf, colorOf, currency, getSlipUrl, ownerView, onReopen, onClose }) {
  const byId = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m])), [members])
  const byUser = useMemo(() => Object.fromEntries(members.filter((m) => m.user_id).map((m) => [m.user_id, m])), [members])
  const label = (id) => nameOf(byId[id])

  const sorted = useMemo(
    () => [...expenses].sort((a, b) => (a.spent_on || '').localeCompare(b.spent_on || '') || (a.created_at || '').localeCompare(b.created_at || '')),
    [expenses]
  )

  // ---- at the start: every share someone else paid for, nothing paid back yet ----
  const start = useMemo(() => {
    const dir = new Map() // "from|to" -> { amount, items: [{ e, s }] }
    for (const e of sorted) {
      for (const s of e.shares || []) {
        if (s.member_id === e.paid_by_member_id || s.amount_cents <= 0) continue
        const k = s.member_id + '|' + e.paid_by_member_id
        const d = dir.get(k) || { amount: 0, items: [] }
        d.amount += s.amount_cents
        d.items.push({ e, s })
        dir.set(k, d)
      }
    }
    // one row per pair, the bigger direction first
    const seen = new Set()
    const pairs = []
    for (const k of dir.keys()) {
      const [a, b] = k.split('|')
      const key = a < b ? a + '|' + b : b + '|' + a
      if (seen.has(key)) continue
      seen.add(key)
      const ab = dir.get(a + '|' + b) || { amount: 0, items: [] }
      const ba = dir.get(b + '|' + a) || { amount: 0, items: [] }
      const [from, to, main, back] = ab.amount >= ba.amount ? [a, b, ab, ba] : [b, a, ba, ab]
      pairs.push({ from, to, main, back, net: main.amount - back.amount })
    }
    pairs.sort((x, y) => y.net - x.net)
    return pairs
  }, [sorted])

  // the same expenses with nothing paid, for the diagram of where it started
  const unpaid = useMemo(() => expenses.map((e) => ({ ...e, shares: (e.shares || []).map((s) => ({ ...s, payments: [] })) })), [expenses])

  // ---- the money that moved, and each person's story ----
  const events = useMemo(() => paymentEvents(expenses), [expenses])
  const cashEvents = events.filter((g) => g.kind !== 'offset')
  // the real money as arrows, and why it doesn't match who owed whom
  const flows = useMemo(() => realFlows(events), [events])
  const notes = useMemo(() => routeNotes(events), [events])
  const people = useMemo(() => {
    const list = members
      .map((m) => {
        let paid = 0
        let own = 0
        for (const e of expenses) {
          if (e.paid_by_member_id === m.id) paid += e.amount_cents
          for (const s of e.shares || []) if (s.member_id === m.id) own += s.amount_cents
        }
        return { m, paid, own, story: storyOf(expenses, events, m.id) }
      })
      .filter((p) => p.paid || p.own)
    // who had to pay first (biggest first), then who was owed
    return list.sort((a, b) => b.story.start.net - a.story.start.net)
  }, [members, expenses, events])
  // what someone typed, without the note the app adds to every settlement
  const userNote = (g) => {
    if (!g.note) return null
    if (!g.settle) return g.note
    const i = g.note.indexOf(' · ')
    return i >= 0 ? g.note.slice(i + 3) : null
  }
  const plan = useMemo(() => settlePlan(expenses), [expenses])
  const m = (c) => money(c, currency)
  const what = (items) => (items?.length ? T.reportRouteItems(items) : '')
  const legText = (l) => `${T.termOwes(label(l.from), label(l.to))} ${m(l.amount)}`
  function routeText(n) {
    if (n.kind === 'via') return T.reportRouteVia(label(n.payer), label(n.owed), label(n.to), m(n.amount), what(n.items))
    if (n.kind === 'back') return T.reportRouteBack(label(n.a), label(n.b), m(n.amount), what(n.items))
    if (n.kind === 'cycle') {
      const [x, y] = n.legs
      const two = n.legs.length === 2 && x.from === y.to && x.to === y.from && x.amount === y.amount
      // two people owing each other: told from the side with fewer items (the one people remember)
      const lead = two && y.items.length < x.items.length ? y : x
      return two
        ? T.reportRouteTwo(label(lead.from), label(lead.to), m(lead.amount), what(lead.items))
        : T.reportRouteCycle(n.legs.map(legText).join(', '))
    }
    return T.reportRouteMore(label(n.from), label(n.to), n.legs.map(legText).join(', '))
  }
  const open = plan.transfers.reduce((t, x) => t + x.amount, 0)

  const total = expenses.reduce((t, e) => t + e.amount_cents, 0)
  // the expense list, a group per day in the order they happened
  const byDay = []
  for (const e of sorted) {
    const day = e.spent_on || ''
    if (!byDay.length || byDay[byDay.length - 1][0] !== day) byDay.push([day, []])
    byDay[byDay.length - 1][1].push(e)
  }
  const days = sorted.map((e) => e.spent_on).filter(Boolean)
  const span = days.length ? (days[0] === days[days.length - 1] ? fmtDate(days[0]) : `${fmtDate(days[0])} – ${fmtDate(days[days.length - 1])}`) : ''
  const ended = trip.ended_at

  return (
    <div className="report">
      <div className="report-bar no-print">
        {ended ? (
          <span className="report-ended">{T.reportEndedOn(fmtWhen(ended))}</span>
        ) : (
          <button type="button" className="btn sm" onClick={onClose}>
            {T.reportBack}
          </button>
        )}
        <span className="report-bar-btns">
          <button type="button" className="btn sm" onClick={() => window.print()}>
            {T.reportPrint}
          </button>
          {ended && ownerView && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                if (window.confirm(T.confirmReopen)) onReopen()
              }}
            >
              {T.reportReopen}
            </button>
          )}
        </span>
      </div>

      <section className="report-head">
        <p className="report-kicker">{T.reportKicker}</p>
        <h3>{trip.name}</h3>
        <dl className="report-facts">
          <div>
            <dt>{T.reportSpan}</dt>
            <dd>{span || '—'}</dd>
          </div>
          <div>
            <dt>{T.reportTotal}</dt>
            <dd className="num">{money(total, currency)}</dd>
          </div>
          <div>
            <dt>{T.reportItems}</dt>
            <dd>{T.reportItemsPeople(expenses.length, people.length)}</dd>
          </div>
          <div>
            <dt>{T.reportStatus}</dt>
            <dd className={open ? 'is-open' : 'is-done'}>{open ? T.reportStillOpen(money(open, currency)) : T.reportAllClear}</dd>
          </div>
        </dl>
      </section>

      {/* 1. every expense, day by day */}
      <section className="report-sec">
        <h4>
          <span className="report-n">1</span>
          {T.reportExpTitle}
        </h4>
        <p className="report-lede">{T.reportExpLede(expenses.length, money(total, currency))}</p>
        {byDay.length === 0 ? (
          <p className="report-empty">{T.noItemsFriend}</p>
        ) : (
          <div className="report-exp">
            {byDay.map(([day, list]) => (
              <div className="report-exp-day" key={day}>
                <div className="report-exp-dayhead">
                  <span>{day ? fmtDate(day) : '—'}</span>
                  <span className="num">{money(list.reduce((t, e) => t + e.amount_cents, 0), currency)}</span>
                </div>
                <ul>
                  {list.map((e) => {
                    const shares = (e.shares || []).filter((x) => x.amount_cents > 0)
                    const method = e.pay_method === 'card' ? tidyCard(e.card_name) || T.payCard : e.pay_method === 'cash' ? T.payCash : null
                    return (
                      <li key={e.id}>
                        <div className="report-exp-row">
                          <span className="report-exp-name">
                            {e.icon} {e.description}
                          </span>
                          <span className="num report-amt">{money(e.amount_cents, currency)}</span>
                        </div>
                        <div className="report-sub">
                          {[T.paidByName(label(e.paid_by_member_id)), shares.length > 1 ? T.splitWith(shares.length) : T.justPayer, method].filter(Boolean).join(' · ')}
                        </div>
                        {shares.length > 1 && (
                          <div className="report-exp-shares">
                            {shares.map((x) => (
                              <span key={x.id}>
                                {label(x.member_id)} <span className="num">{money(x.amount_cents, currency)}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        {e.note && <div className="report-exp-note">{e.note}</div>}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
            <div className="report-exp-total">
              <span>{T.reportExpTotal}</span>
              <span className="num">{money(total, currency)}</span>
            </div>
          </div>
        )}
      </section>

      {/* 2. where it started */}
      <section className="report-sec">
        <h4>
          <span className="report-n">2</span>
          {T.reportStartTitle}
        </h4>
        <p className="report-lede">{T.reportStartLede}</p>
        {start.length === 0 ? (
          <p className="report-empty">{T.reportNoDebts}</p>
        ) : (
          <>
            <SettleDiagram expenses={unpaid} transfers={flows} real members={members} viewerId={viewerId} nameOf={nameOf} colorOf={colorOf} currency={currency} />
            {notes.length > 0 && (
              <div className="report-routes">
                <p className="report-routes-title">{T.reportRoutesTitle}</p>
                <ul>
                  {notes.map((n, i) => (
                    <li key={i}>{routeText(n)}</li>
                  ))}
                </ul>
              </div>
            )}
            <ul className="report-pairs">
              {start.map((p) => (
                <li key={p.from + p.to}>
                  <details>
                    <summary>
                      <span className="report-pair-who">{T.reportOwes(label(p.from), label(p.to))}</span>
                      <span className="num report-amt">{p.net > 0 ? money(p.net, currency) : T.reportEven}</span>
                      <span className="report-pair-n">{T.reportPairItems(p.main.items.length + p.back.items.length)}</span>
                    </summary>
                    <ItemList title={T.reportOwesFor(label(p.from), label(p.to))} items={p.main.items} amount={p.main.amount} currency={currency} />
                    {p.back.items.length > 0 && (
                      <>
                        <ItemList title={T.reportOwesFor(label(p.to), label(p.from))} items={p.back.items} amount={p.back.amount} currency={currency} minus />
                        <div className="report-net">
                          <span>{T.reportNetLine(label(p.from), label(p.to))}</span>
                          <strong className="num">{money(p.net, currency)}</strong>
                        </div>
                      </>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* 2. each person as a sum: what they had to pay or get, and what moved */}
      <section className="report-sec">
        <h4>
          <span className="report-n">3</span>
          {T.reportWhoTitle}
        </h4>
        <p className="report-lede">{T.reportWhoLede}</p>
        <ul className="report-people">
          {people.map(({ m, paid, own, story }) => (
            <li key={m.id} style={{ '--c': colorOf(m) }}>
              <div className="report-person">
                <span className="report-dot" aria-hidden="true" />
                <strong>{nameOf(m)}</strong>
                <span className={'report-badge' + (story.left ? ' is-open' : ' is-done')}>
                  {story.left > 0 ? T.reportLeftPay(money(story.left, currency)) : story.left < 0 ? T.reportLeftGet(money(-story.left, currency)) : T.reportPersonClear}
                </span>
              </div>
              <p className="report-person-sub">{T.reportPaidOwn(money(paid, currency), money(own, currency))}</p>
              {story.start.net === 0 && !story.start.owe.length && !story.start.owed.length ? (
                <p className="report-empty">{T.reportNothingOwed}</p>
              ) : (
                <NetBreakdown id={m.id} story={story} label={label} currency={currency} withCash dated />
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* 3. the real money that changed hands, oldest first */}
      <section className="report-sec">
        <h4>
          <span className="report-n">4</span>
          {T.reportPayTitle}
        </h4>
        <p className="report-lede">{T.reportPayLede}</p>
        {cashEvents.length === 0 ? (
          <p className="report-empty">{T.reportNoPayments}</p>
        ) : (
          <ol className="report-events">
            {cashEvents.map((g) => (
              <li key={g.key} className="report-event">
                <div className="report-when">{fmtWhen(g.when)}</div>
                <div className="report-ev-body">
                  <div className="report-ev-head">
                    <span className="report-ev-title">{g.kind === 'transfer' ? T.reportPaid(label(g.from), label(g.to)) : T.reportMixed}</span>
                    {g.kind === 'transfer' && <strong className="num report-amt">{money(g.amount, currency)}</strong>}
                  </div>
                  {g.by && byUser[g.by] && <div className="report-ev-meta">{T.reportRecordedBy(nameOf(byUser[g.by]))}</div>}
                  {userNote(g) && <p className="report-note">{userNote(g)}</p>}
                  <details className="report-ev-items">
                    <summary>{T.reportCovers(g.rows.length)}</summary>
                    <ul>
                      {g.rows.map((r) => (
                        <li key={r.p.id}>
                          <span>
                            {r.e.icon} {r.e.description}
                            <span className="report-sub"> · {T.reportLeg(label(r.from), label(r.to))}</span>
                          </span>
                          <span className="num">{money(r.p.amount_cents, currency)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
                {g.slip ? <SlipThumb path={g.slip} getSlipUrl={getSlipUrl} /> : <span className="pay-noslip">{T.payNoSlip}</span>}
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* 4. still open */}
      {plan.transfers.length > 0 && (
        <section className="report-sec">
          <h4>
            <span className="report-n">5</span>
            {T.reportOpenTitle}
          </h4>
          <ul className="report-legs">
            {plan.transfers.map((t) => (
              <li key={t.from + t.to}>
                <span>{T.reportLeg(label(t.from), label(t.to))}</span>
                <span className="num">{money(t.amount, currency)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function ItemList({ title, items, amount, currency, minus }) {
  return (
    <div className="report-items">
      <div className="report-items-head">
        <span>{title}</span>
        <span className="num">
          {minus ? '−' : ''}
          {money(amount, currency)}
        </span>
      </div>
      <ul>
        {items.map(({ e, s }) => (
          <li key={s.id}>
            <span className="report-item-date">{fmtDate(e.spent_on)}</span>
            <span className="report-item-name">
              {e.icon} {e.description}
            </span>
            <span className="num">{money(s.amount_cents, currency)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
