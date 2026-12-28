import { useMemo } from 'react'
import { T } from '../i18n'
import { fmtDate, money } from '../lib/format'
import { paidOf } from '../lib/payments'
import { legsOf, settlePlan } from '../lib/settle'
import { SlipThumb, fmtWhen } from './PaymentModal.jsx'
import SettleDiagram from './SettleDiagram.jsx'

// The whole trip on one page, read-only: who owed whom at the start (and for
// which items), every payment since in order (who paid whom, how much, when,
// the slip), and what's still open. Shown once the owner ends the trip, or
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

  // ---- every payment, grouped the way it was recorded ----
  const events = useMemo(() => {
    const groups = new Map()
    for (const e of expenses) {
      for (const s of e.shares || []) {
        for (const p of s.payments || []) {
          const from = s.member_id
          const to = e.paid_by_member_id
          // a settlement is one group; anything else was recorded per pair in one go
          const key = p.settle_group || [p.paid_on, p.created_by, p.slip_path || '', from, to].join('|')
          const g = groups.get(key) || { key, settle: !!p.settle_group, when: p.paid_on, by: p.created_by, slip: p.slip_path, note: p.note, rows: [] }
          g.rows.push({ e, s, p, from, to })
          if (!g.slip && p.slip_path) g.slip = p.slip_path
          groups.set(key, g)
        }
      }
    }
    const list = [...groups.values()].map((g) => {
      const out = {}
      g.rows.forEach((r) => {
        out[r.from] = (out[r.from] || 0) + r.p.amount_cents
        out[r.to] = (out[r.to] || 0) - r.p.amount_cents
      })
      const senders = Object.keys(out).filter((id) => out[id] > 0)
      const receivers = Object.keys(out).filter((id) => out[id] < 0)
      const legs = legsOf(expenses, g.rows.map((r) => ({ share_id: r.s.id, amount_cents: r.p.amount_cents })))
      if (!senders.length) return { ...g, kind: 'offset', legs }
      if (senders.length === 1 && receivers.length === 1) return { ...g, kind: 'transfer', from: senders[0], to: receivers[0], amount: out[senders[0]], legs }
      return { ...g, kind: 'mixed', legs }
    })
    list.sort((a, b) => (a.when || '').localeCompare(b.when || ''))
    return list
  }, [expenses])

  // ---- per person, and what's still open ----
  const people = useMemo(() => {
    const row = {}
    members.forEach((m) => (row[m.id] = { paid: 0, own: 0, sent: 0, got: 0 }))
    for (const e of expenses) {
      if (row[e.paid_by_member_id]) row[e.paid_by_member_id].paid += e.amount_cents
      for (const s of e.shares || []) {
        if (row[s.member_id]) row[s.member_id].own += s.amount_cents
        if (s.member_id === e.paid_by_member_id) continue
        const p = paidOf(s)
        if (row[s.member_id]) row[s.member_id].sent += p
        if (row[e.paid_by_member_id]) row[e.paid_by_member_id].got += p
      }
    }
    return members
      .filter((m) => row[m.id].paid || row[m.id].own)
      .map((m) => ({ m, ...row[m.id], start: row[m.id].paid - row[m.id].own }))
  }, [members, expenses])
  const plan = useMemo(() => settlePlan(expenses), [expenses])
  const open = plan.transfers.reduce((t, x) => t + x.amount, 0)

  const total = expenses.reduce((t, e) => t + e.amount_cents, 0)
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

      {/* 1. where it started */}
      <section className="report-sec">
        <h4>
          <span className="report-n">1</span>
          {T.reportStartTitle}
        </h4>
        <p className="report-lede">{T.reportStartLede}</p>
        {start.length === 0 ? (
          <p className="report-empty">{T.reportNoDebts}</p>
        ) : (
          <>
            <SettleDiagram expenses={unpaid} transfers={[]} members={members} viewerId={viewerId} nameOf={nameOf} colorOf={colorOf} currency={currency} />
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

      {/* 2. every payment, oldest first */}
      <section className="report-sec">
        <h4>
          <span className="report-n">2</span>
          {T.reportPayTitle}
        </h4>
        <p className="report-lede">{T.reportPayLede}</p>
        {events.length === 0 ? (
          <p className="report-empty">{T.reportNoPayments}</p>
        ) : (
          <ol className="report-events">
            {events.map((g) => (
              <li key={g.key} className="report-event">
                <div className="report-when">{fmtWhen(g.when)}</div>
                <div className="report-ev-body">
                  <div className="report-ev-head">
                    <span className="report-ev-title">
                      {g.kind === 'transfer' ? T.reportPaid(label(g.from), label(g.to)) : g.kind === 'offset' ? T.reportOffset : T.reportMixed}
                    </span>
                    {g.kind === 'transfer' && <strong className="num report-amt">{money(g.amount, currency)}</strong>}
                  </div>
                  <div className="report-ev-meta">
                    {[g.settle && g.kind === 'transfer' ? T.reportViaNetting : null, g.by && byUser[g.by] ? T.reportRecordedBy(nameOf(byUser[g.by])) : null].filter(Boolean).join(' · ')}
                  </div>
                  {(g.legs.length > 1 || g.kind !== 'transfer') && (
                    <ul className="report-legs">
                      {g.legs.map((l) => (
                        <li key={l.from + l.to}>
                          <span>{T.reportLeg(label(l.from), label(l.to))}</span>
                          <span className="num">{money(l.amount, currency)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {g.kind === 'transfer' && g.legs.length > 1 && <p className="report-note">{T.settleLegsHint(label(g.from), label(g.to))}</p>}
                  <details className="report-ev-items">
                    <summary>{T.reportCovers(g.rows.length)}</summary>
                    <ul>
                      {g.rows.map((r) => (
                        <li key={r.p.id}>
                          <span>
                            {r.e.icon} {r.e.description}
                            {g.legs.length > 1 && <span className="report-sub"> · {T.reportLeg(label(r.from), label(r.to))}</span>}
                          </span>
                          <span className="num">{money(r.p.amount_cents, currency)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                  {g.note && <p className="report-note">{g.note}</p>}
                </div>
                {g.slip ? <SlipThumb path={g.slip} getSlipUrl={getSlipUrl} /> : <span className="pay-noslip">{T.payNoSlip}</span>}
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* 3. per person, start to now */}
      <section className="report-sec">
        <h4>
          <span className="report-n">3</span>
          {T.reportPeopleTitle}
        </h4>
        <ul className="report-people">
          {people.map(({ m, paid, own, start: st, sent, got }) => {
            // still to receive (+) or to pay (−) now
            const left = st - got + sent
            return (
              <li key={m.id} style={{ '--c': colorOf(m) }}>
                <div className="report-person">
                  <span className="report-dot" aria-hidden="true" />
                  <strong>{nameOf(m)}</strong>
                </div>
                <dl>
                  <div>
                    <dt>{T.reportPaidFor}</dt>
                    <dd className="num">{money(paid, currency)}</dd>
                  </div>
                  <div>
                    <dt>{T.reportOwn}</dt>
                    <dd className="num">{money(own, currency)}</dd>
                  </div>
                  <div>
                    <dt>{st >= 0 ? T.reportStartGet : T.reportStartPay}</dt>
                    <dd className="num">{money(Math.abs(st), currency)}</dd>
                  </div>
                  <div>
                    <dt>{T.reportMoved}</dt>
                    <dd className="num">
                      {sent > 0 && T.reportSent(money(sent, currency))}
                      {sent > 0 && got > 0 && ' · '}
                      {got > 0 && T.reportGot(money(got, currency))}
                      {!sent && !got && '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>{T.reportLeft}</dt>
                    <dd className={'num' + (left ? ' is-open' : ' is-done')}>
                      {left > 0 ? T.reportLeftGet(money(left, currency)) : left < 0 ? T.reportLeftPay(money(-left, currency)) : T.reportPersonClear}
                    </dd>
                  </div>
                </dl>
              </li>
            )
          })}
        </ul>
      </section>

      {/* 4. still open */}
      {plan.transfers.length > 0 && (
        <section className="report-sec">
          <h4>
            <span className="report-n">4</span>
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
