import { useEffect, useMemo, useRef, useState } from 'react'
import { T } from '../i18n'
import { money, toCents } from '../lib/format'
import { legsOf, settlePlan, transferAllocations } from '../lib/settle'
import { remainingOf } from '../lib/payments'
import { paymentEvents, storyOf } from '../lib/story'
import NetBreakdown from './NetBreakdown.jsx'
import Modal from './Modal.jsx'
import SettleDiagram from './SettleDiagram.jsx'

// Trip-wide: the fewest transfers that settle everyone (src/lib/settle.js), and
// debts that go round in a circle, which cancel with no money moving.
// Recording a step marks the right items paid for everyone involved.
export default function SettlePanel({ expenses, members, viewerId, ownerView, nameOf, colorOf, currency, paymentsReady, onRecordSettlement }) {
  const plan = useMemo(() => settlePlan(expenses), [expenses])
  const events = useMemo(() => paymentEvents(expenses), [expenses])
  const storyFor = (id) => storyOf(expenses, events, id)
  const byId = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m])), [members])
  const [open, setOpen] = useState(null) // { kind: 'transfer', t } | { kind: 'offset' }

  const hasDebts = useMemo(
    () => expenses.some((e) => (e.shares || []).some((s) => s.member_id !== e.paid_by_member_id && s.amount_cents > 0)),
    [expenses]
  )
  if (!hasDebts) return null

  const { transfers, offset } = plan
  const label = (id) => nameOf(byId[id])
  const canTransfer = (t) => ownerView || t.from === viewerId || t.to === viewerId
  const offsetLegs = offset.total > 0 ? legsOf(expenses, offset.allocations) : []
  const canOffset = ownerView || offsetLegs.some((l) => l.from === viewerId || l.to === viewerId)
  const done = transfers.length === 0 && offset.total === 0
  const isMine = (t) => t.from === viewerId || t.to === viewerId
  const mineList = transfers.filter(isMine)
  const othersList = transfers.filter((t) => !isMine(t))
  const row = (t) => {
    const mine = isMine(t)
    return (
      <li className={'settle-row' + (mine ? ' is-mine' : '')} key={t.from + t.to}>
        <span className="settle-who">
          <span className="settle-name">{label(t.from)}</span>
          <svg className="settle-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label={T.settleArrow}>
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
          <span className="settle-name">{label(t.to)}</span>
        </span>
        <span className="settle-amt num">{money(t.amount, currency)}</span>
        {canTransfer(t) && paymentsReady && (
          <button type="button" className={'btn sm' + (mine ? ' primary' : '')} onClick={() => setOpen({ kind: 'transfer', t })}>
            {t.to === viewerId ? T.settleGotIt : t.from === viewerId ? T.settleSentIt : T.settleRecord}
          </button>
        )}
        <details className="settle-why">
          <summary>{T.settleWhy}</summary>
          <NetBreakdown id={t.from} story={storyFor(t.from)} label={label} currency={currency} withCash />
          {transfers.filter((x) => x.from === t.from).length > 1 && (
            <p className="settle-split">
              {T.settleSplitTo(
                label(t.from),
                transfers
                  .filter((x) => x.from === t.from)
                  .map((x) => `${label(x.to)} ${money(x.amount, currency)}`)
                  .join(', ')
              )}
            </p>
          )}
        </details>
      </li>
    )
  }

  return (
    <div className="settle-card">
      <div className="settle-head">
        <h3>{T.settleTitle}</h3>
        <p className="settle-sub">
          {done
            ? T.settleDone
            : transfers.length === 0
              ? T.settleOnlyOffset
              : transfers.length < plan.pairs
                ? T.settleFewer(transfers.length, plan.pairs)
                : T.settleCount(transfers.length)}
        </p>
      </div>

      {transfers.length > 0 && (
        <>
          {mineList.length > 0 && <h4 className="settle-group">{T.settleMine}</h4>}
          {mineList.length > 0 && <ul className="settle-list">{mineList.map(row)}</ul>}
          {othersList.length > 0 && mineList.length > 0 && <h4 className="settle-group">{T.settleOthers}</h4>}
          {othersList.length > 0 && <ul className="settle-list">{othersList.map(row)}</ul>}
        </>
      )}

      {!done && colorOf && transfers.length > 0 && (
        <details className="settle-diagram">
          <summary>{T.settleDiagram}</summary>
          <SettleDiagram expenses={expenses} transfers={transfers} members={members} viewerId={viewerId} nameOf={nameOf} colorOf={colorOf} currency={currency} />
        </details>
      )}

      {/* with transfers to make, circles cancel inside the first one recorded */}
      {offset.total > 0 && transfers.length === 0 && (
        <div className="settle-offset">
          <span>{T.settleOffsetLine(money(offset.total, currency))}</span>
          {canOffset && paymentsReady && (
            <button type="button" className="btn sm ghost" onClick={() => setOpen({ kind: 'offset' })}>
              {T.settleOffsetBtn}
            </button>
          )}
        </div>
      )}

      {open?.kind === 'transfer' && (
        <TransferModal
          t={open.t}
          viewerId={viewerId}
          offset={offset}
          senderStory={storyFor(open.t.from)}
          expenses={expenses}
          label={label}
          nameFor={(id) => byId[id]?.display_name || '?'}
          currency={currency}
          onSubmit={onRecordSettlement}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'offset' && (
        <OffsetModal
          total={offset.total}
          legs={offsetLegs}
          label={label}
          currency={currency}
          onConfirm={() => onRecordSettlement({ allocations: offset.allocations, note: T.offsetNote })}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  )
}

function Legs({ legs, label, currency }) {
  return (
    <ul className="settle-legs">
      {legs.map((l) => (
        <li key={l.from + l.to}>
          <span>
            {label(l.from)} → {label(l.to)}
          </span>
          <span className="num">{money(l.amount, currency)}</span>
          <span className="settle-legs-n">{T.settleLegItems(l.count)}</span>
        </li>
      ))}
    </ul>
  )
}

function TransferModal({ t, viewerId, offset, senderStory, expenses, label, nameFor, currency, onSubmit, onClose }) {
  const [amount, setAmount] = useState((t.amount / 100).toFixed(2))
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)

  useEffect(() => {
    if (!file) return setPreview(null)
    const u = URL.createObjectURL(file)
    setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [file])

  const cents = toCents(amount)
  // debts that go round in a circle cancel in the same record, so nobody has a
  // separate step for them; skipped if they wouldn't fit what's still owed
  function withOffset(allocations) {
    if (!offset?.total) return allocations
    const left = new Map()
    for (const e of expenses) for (const s of e.shares || []) left.set(s.id, remainingOf(s))
    const sum = new Map()
    for (const a of [...allocations, ...offset.allocations]) sum.set(a.share_id, (sum.get(a.share_id) || 0) + a.amount_cents)
    for (const [id, v] of sum) if (v > (left.get(id) ?? 0)) return allocations
    return [...sum].map(([share_id, amount_cents]) => ({ share_id, amount_cents }))
  }
  const valid = cents > 0 && cents <= t.amount
  const work = useMemo(() => (valid ? transferAllocations(expenses, t.from, t.to, cents) : null), [valid, expenses, t.from, t.to, cents])
  const legs = work ? legsOf(expenses, work.allocations) : []
  const direct = legs.length === 1 && legs[0].from === t.from && legs[0].to === t.to

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (cents <= 0) return setError(T.payZeroErr)
    if (cents > t.amount) return setError(T.payOverErr(money(t.amount, currency)))
    if (!work || work.amount !== cents) return setError(T.settleCantSplit)
    setBusy(true)
    const auto = T.settleNote(nameFor(t.from), nameFor(t.to))
    const ok = await onSubmit({
      from: t.from,
      to: t.to,
      amount: cents,
      allocations: withOffset(work.allocations),
      file,
      note: note.trim() ? auto + ' · ' + note.trim() : auto
    })
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Modal onClose={onClose} size="sm">
      <div className="add-card pay-card">
        <h3>{t.to === viewerId ? T.settleGotTitle(label(t.from)) : `${label(t.from)} → ${label(t.to)}`}</h3>
        <div className="pay-summary">
          <div>
            <span className="k">{T.settleSuggested}</span>
            <strong className="v">{money(t.amount, currency)}</strong>
          </div>
        </div>
        <form onSubmit={submit} className="pay-form">
          <div className="who">
            <label className="who-label" htmlFor="settle-amount">
              {T.payAmountLbl}
            </label>
            <div className="pay-amount-row">
              <input id="settle-amount" className="in num" type="number" step="0.01" min="0" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button type="button" className="btn sm" onClick={() => setAmount((t.amount / 100).toFixed(2))}>
                {T.payFull}
              </button>
            </div>
          </div>

          <div className="who">
            <div className="who-label">{T.settleWhy}</div>
            <NetBreakdown id={t.from} story={senderStory} label={label} currency={currency} withCash />
          </div>

          {legs.length > 0 && (
            <details className="settle-legs-more">
              <summary>{T.settleLegsTitle}</summary>
              <Legs legs={legs} label={label} currency={currency} />
              {!direct && <div className="pay-hint">{T.settleLegsHint(label(t.from), label(t.to))}</div>}
            </details>
          )}

          <div className="who">
            <div className="who-label">{T.paySlipOptional}</div>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] || null)} />
            {preview ? (
              <div className="slip-picked">
                <img src={preview} alt="" />
                <button type="button" className="btn sm" onClick={() => fileRef.current?.click()}>
                  {T.paySlipChange}
                </button>
              </div>
            ) : (
              <button type="button" className="slip-drop" onClick={() => fileRef.current?.click()}>
                <svg className="slip-ico" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 16V4M7 9l5-5 5 5" />
                  <path d="M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" />
                </svg>
                {T.paySlipPick}
              </button>
            )}
          </div>

          <div className="who">
            <label className="who-label" htmlFor="settle-note">
              {T.payNote}
            </label>
            <input id="settle-note" className="in" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          {error && <div className="remainder off">{error}</div>}
          <div className="add-actions">
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? T.paySaving : t.to === viewerId ? T.settleGotSave : T.settleSave}
            </button>
            <button type="button" className="btn" onClick={onClose}>
              {T.cancel}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  )
}

function OffsetModal({ total, legs, label, currency, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false)
  async function go() {
    setBusy(true)
    const ok = await onConfirm()
    setBusy(false)
    if (ok) onClose()
  }
  return (
    <Modal onClose={onClose} size="sm">
      <div className="add-card pay-card">
        <h3>{T.offsetTitle}</h3>
        <p className="pay-hint">{T.offsetHint(money(total, currency))}</p>
        <div className="who">
          <div className="who-label">{T.settleLegsTitle}</div>
          <Legs legs={legs} label={label} currency={currency} />
        </div>
        <div className="add-actions">
          <button type="button" className="btn primary" disabled={busy} onClick={go}>
            {busy ? T.paySaving : T.settleOffsetBtn}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {T.cancel}
          </button>
        </div>
      </div>
    </Modal>
  )
}
