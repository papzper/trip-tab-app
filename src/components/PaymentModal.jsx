import { useEffect, useMemo, useRef, useState } from 'react'
import { T } from '../i18n'
import { money, toCents } from '../lib/format'
import { allocate, remainingOf } from '../lib/payments'
import Modal from './Modal.jsx'

export function SlipThumb({ path, getSlipUrl }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    getSlipUrl(path).then((u) => {
      if (cancelled) return
      if (u) setUrl(u)
      else setFailed(true)
    })
    return () => {
      cancelled = true
    }
  }, [path, getSlipUrl])
  if (failed) return <span className="pay-noslip">{T.payNoSlip}</span>
  if (!url) return <span className="pay-slip-load" />
  return (
    <a href={url} target="_blank" rel="noreferrer" className="pay-slip" title={T.payViewSlip}>
      <img src={url} alt={T.payViewSlip} />
    </a>
  )
}

export function fmtWhen(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

// targets: [{ share, expense, who }] oldest first. allowAdd: show the "record a
// transfer" form (only when the viewer may record payments for these shares).
export default function PaymentModal({
  title,
  subtitle,
  targets,
  allowAdd,
  currency,
  paymentsReady,
  canDelete,
  onSubmit,
  onDelete,
  onChangeSlip,
  getSlipUrl,
  onClose
}) {
  const remainingTotal = useMemo(() => targets.reduce((sum, t) => sum + remainingOf(t.share), 0), [targets])
  const [amount, setAmount] = useState(() => (remainingTotal / 100).toFixed(2))
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [noSlip, setNoSlip] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  const replaceRef = useRef(null)
  const replaceFor = useRef(null)
  const [slipBusy, setSlipBusy] = useState(null) // payment id being changed

  // keep the default in step when a payment lands (remaining shrinks)
  const lastRemaining = useRef(remainingTotal)
  useEffect(() => {
    if (lastRemaining.current !== remainingTotal) {
      lastRemaining.current = remainingTotal
      setAmount((remainingTotal / 100).toFixed(2))
    }
  }, [remainingTotal])

  useEffect(() => {
    if (!file) {
      setPreview(null)
      return
    }
    const u = URL.createObjectURL(file)
    setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [file])

  const history = useMemo(() => {
    const rows = []
    targets.forEach((t) =>
      (t.share.payments || []).forEach((p) => rows.push({ ...p, expense: t.expense, who: t.who }))
    )
    return rows.sort((a, b) => (b.paid_on || '').localeCompare(a.paid_on || ''))
  }, [targets])

  const amountCents = toCents(amount)
  const open = targets.filter((t) => remainingOf(t.share) > 0)
  const { allocations } = allocate(open, amountCents)
  const spansItems = allocations.length > 1
  const canAdd = allowAdd && paymentsReady && remainingTotal > 0

  function pickSlipFor(p) {
    replaceFor.current = p
    if (replaceRef.current) {
      replaceRef.current.value = ''
      replaceRef.current.click()
    }
  }
  async function onReplacePicked(e) {
    const f = e.target.files?.[0]
    const p = replaceFor.current
    if (!f || !p) return
    setSlipBusy(p.id)
    await onChangeSlip(p, f)
    setSlipBusy(null)
  }
  async function removeSlip(p) {
    if (!window.confirm(T.confirmDelSlip)) return
    setSlipBusy(p.id)
    await onChangeSlip(p, null)
    setSlipBusy(null)
  }

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (amountCents <= 0) return setError(T.payZeroErr)
    if (amountCents > remainingTotal) return setError(T.payOverErr(money(remainingTotal, currency)))
    if (!file && !noSlip) return setError(T.paySlipNeed)
    setBusy(true)
    const ok = await onSubmit({ allocations, file: noSlip ? null : file, note: note.trim() })
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Modal onClose={onClose} size="sm">
      <div className="add-card pay-card">
        <input ref={replaceRef} type="file" accept="image/*" hidden onChange={onReplacePicked} />
        <h3>{title}</h3>
        {subtitle && <div className="paid-by">{subtitle}</div>}

        <div className="pay-summary">
          <div>
            <span className="k">{T.payRemaining}</span>
            <strong className="v">{money(remainingTotal, currency)}</strong>
          </div>
        </div>

        {!paymentsReady && allowAdd && <div className="remainder off">{T.warnPaymentsOff}</div>}

        {canAdd && (
          <form onSubmit={submit} className="pay-form">
            <div className="who">
              <label className="who-label" htmlFor="pay-amount">
                {T.payAmountLbl}
              </label>
              <div className="pay-amount-row">
                <input
                  id="pay-amount"
                  className="in num"
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => setAmount((remainingTotal / 100).toFixed(2))}
                >
                  {T.payFull}
                </button>
              </div>
              <div className="pay-hint">
                {amountCents > 0 && amountCents < remainingTotal
                  ? T.payPartialHint(money(remainingTotal - amountCents, currency))
                  : T.payAmountHint}
                {spansItems && ' ' + T.payAllocNote(allocations.length)}
              </div>
            </div>

            {open.length > 1 && amountCents > 0 && amountCents <= remainingTotal && (
              <div className="who">
                <div className="who-label">{T.payPreviewTitle}</div>
                <div className="pay-preview">
                  {open.map((t) => {
                    const take = allocations.find((a) => a.share_id === t.share.id)?.amount_cents || 0
                    const rem = remainingOf(t.share)
                    const state = take >= rem ? 'full' : take > 0 ? 'part' : 'none'
                    return (
                      <div className={'pay-prev-row ' + state} key={t.share.id}>
                        <span className="pay-prev-name">
                          {t.expense?.icon || ''} {t.expense?.description || ''}
                        </span>
                        <span className="pay-prev-state">
                          {state === 'full'
                            ? T.payPreviewFull
                            : state === 'part'
                              ? T.payPreviewPart(money(take, currency))
                              : T.payPreviewNone}
                        </span>
                        <span className="num pay-prev-amt">{money(rem, currency)}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="who">
              <div className="who-label">{T.paySlipLbl}</div>
              {!noSlip && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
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
                </>
              )}
              <label className="pay-noslip-toggle">
                <input
                  type="checkbox"
                  checked={noSlip}
                  onChange={(e) => {
                    setNoSlip(e.target.checked)
                    if (e.target.checked) setFile(null)
                  }}
                />
                {T.paySlipNone}
              </label>
            </div>

            <div className="who">
              <label className="who-label" htmlFor="pay-note">
                {T.payNote}
              </label>
              <input
                id="pay-note"
                className="in"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            {error && <div className="remainder off">{error}</div>}

            <div className="add-actions">
              <button className="btn primary" type="submit" disabled={busy}>
                {busy ? T.paySaving : T.paySave}
              </button>
              <button className="btn" type="button" onClick={onClose}>
                {T.cancel}
              </button>
            </div>
          </form>
        )}

        <div className="pay-history">
          <div className="who-label">{T.payHistory}</div>
          {history.length === 0 && <div className="pay-empty">{T.payNoHistory}</div>}
          {history.map((p) => (
            <div className="pay-row" key={p.id}>
              {p.slip_path ? (
                <SlipThumb path={p.slip_path} getSlipUrl={getSlipUrl} />
              ) : (
                <span className="pay-noslip">{T.payNoSlip}</span>
              )}
              <div className="pay-row-main">
                <div className="pay-row-top">
                  <strong className="num">{money(p.amount_cents, currency)}</strong>
                  <span className="pay-when">{fmtWhen(p.paid_on)}</span>
                </div>
                <div className="pay-row-sub">
                  {[p.who, p.expense?.description, p.note].filter(Boolean).join(', ')}
                </div>
              </div>
              {canDelete(p, p.expense) && (
                <div className="pay-row-acts">
                  <button
                    type="button"
                    className="btn sm ghost"
                    disabled={slipBusy === p.id}
                    onClick={() => pickSlipFor(p)}
                  >
                    {slipBusy === p.id ? T.paySaving : p.slip_path ? T.paySlipChangeBtn : T.paySlipAddBtn}
                  </button>
                  {p.slip_path && (
                    <button type="button" className="btn sm ghost" disabled={slipBusy === p.id} onClick={() => removeSlip(p)}>
                      {T.paySlipRemoveBtn}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => {
                      if (window.confirm(p.settle_group ? T.confirmDelSettle : T.confirmDelPayment)) onDelete(p)
                    }}
                  >
                    {T.payDeleteBtn}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {!canAdd && (
          <div className="add-actions">
            <button className="btn" type="button" onClick={onClose}>
              {T.close}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
