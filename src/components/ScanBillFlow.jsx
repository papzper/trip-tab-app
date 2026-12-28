import { useEffect, useMemo, useRef, useState } from 'react'
import { T } from '../i18n'
import { money } from '../lib/format'
import { CATEGORY_ICON, MAX_PIECES, breakdown, countOf, draftFromScan, evaluateDraft, num, scanReceipt, setPieces } from '../lib/receipt'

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

function CameraIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8a2 2 0 0 1 2-2h1.5l1.4-2h6.2l1.4 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </svg>
  )
}

function GalleryIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m20.5 16-5-5-8.5 8.5" />
    </svg>
  )
}

const STEPS = ['shoot', 'assign', 'confirm']

function Stepper({ step }) {
  const at = STEPS.indexOf(step === 'reading' || step === 'error' ? 'shoot' : step)
  const labels = [T.scanStepShoot, T.scanStepAssign, T.scanStepConfirm]
  return (
    <ol className="scan-steps" aria-label={T.scanStepsLabel}>
      {labels.map((label, i) => (
        <li key={label} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
          <span className="scan-step-n">{i + 1}</span>
          <span className="scan-step-t">{label}</span>
        </li>
      ))}
    </ol>
  )
}

// The dedicated "photograph a bill" journey:
//   1 shoot -> (reading) -> 2 who had what -> 3 confirm amounts -> the usual expense form.
// resume: the state handed back with onDone, to come back and edit from step 2.
// onSaveOpen(state): save the bill for friends to pick their own items (absent when
// closing such a bill, or when the database doesn't have open bills yet).
export default function ScanBillFlow({ tripId, members, nameOf, colorOf, currency, resume, onDone, onManual, onSaveOpen }) {
  const [step, setStep] = useState(resume ? 'assign' : 'shoot')
  const [photo, setPhoto] = useState(resume?.photo || null) // object URL of the bill photo
  const [scan, setScan] = useState(resume?.scan || null) // { bill, fx }
  const [draft, setDraft] = useState(resume?.draft || null)
  const [errorMsg, setErrorMsg] = useState('')
  const cameraRef = useRef(null)
  const albumRef = useRef(null)
  const runRef = useRef(0)
  const handedOff = useRef(false)

  // the photo URL lives until the journey ends without being handed over
  useEffect(
    () => () => {
      if (!handedOff.current && photo) URL.revokeObjectURL(photo)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [photo]
  )

  async function onPicked(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (photo) URL.revokeObjectURL(photo)
    setPhoto(URL.createObjectURL(file))
    setErrorMsg('')
    setStep('reading')
    const run = ++runRef.current
    try {
      const res = await scanReceipt(file, currency || 'THB', tripId)
      if (run !== runRef.current) return
      setScan(res)
      setDraft(draftFromScan(res.bill, res.fx, members.map((m) => m.id)))
      setStep('assign')
    } catch (err) {
      if (run !== runRef.current) return
      setErrorMsg(T.scanErr[err.code] || T.scanErr.server)
      setStep('error')
    }
  }

  function cancelReading() {
    runRef.current += 1
    setStep('shoot')
  }

  function finish(payload) {
    handedOff.current = true
    onDone(payload, { photo, scan, draft, bill: resume?.bill || null })
  }

  return (
    <div className="add-card scan-flow">
      <h3>{T.scanFlowTitle}</h3>
      <Stepper step={step} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={onPicked} />
      <input ref={albumRef} type="file" accept="image/*" hidden onChange={onPicked} />

      {(step === 'shoot' || step === 'error') && (
        <div className="scan-shoot">
          {step === 'error' && photo && <img className="scan-photo dim" src={photo} alt={T.scanPhotoAlt} />}
          {step === 'error' && <div className="remainder off">{errorMsg}</div>}
          {step === 'shoot' && (
            <div className="scan-intro">
              <CameraIcon size={36} />
              <p>{T.scanIntro}</p>
              <ul>
                <li>{T.scanTip1}</li>
                <li>{T.scanTip2}</li>
              </ul>
            </div>
          )}
          <div className="scan-pick">
            <button type="button" className="btn primary scan-pick-main" onClick={() => cameraRef.current?.click()}>
              <CameraIcon size={20} />
              {step === 'error' ? T.scanRetake : T.scanTakePhoto}
            </button>
            <button type="button" className="btn" onClick={() => albumRef.current?.click()}>
              <GalleryIcon />
              {T.scanFromAlbum}
            </button>
          </div>
          <div className="scan-foot">
            <button type="button" className="btn ghost sm" onClick={onManual}>
              {T.scanManual}
            </button>
          </div>
        </div>
      )}

      {step === 'reading' && (
        <div className="scan-reading" role="status" aria-live="polite">
          {photo && <img className="scan-photo" src={photo} alt={T.scanPhotoAlt} />}
          <div className="scan-reading-msg">
            <span className="scan-spinner" aria-hidden="true" />
            <div>
              <strong>{T.scanReading}</strong>
              <span>{T.scanReadingHint}</span>
            </div>
          </div>
          <button type="button" className="btn" onClick={cancelReading}>
            {T.cancel}
          </button>
        </div>
      )}

      {step === 'assign' && draft && scan && (
        <AssignStep
          bill={scan.bill}
          fx={scan.fx}
          photo={photo}
          draft={draft}
          setDraft={setDraft}
          members={members}
          nameOf={nameOf}
          colorOf={colorOf}
          currency={currency}
          onBack={() => setStep('shoot')}
          onNext={() => setStep('confirm')}
          closing={!!resume?.bill}
          onSaveOpen={onSaveOpen ? () => onSaveOpen({ scan, draft }) : null}
        />
      )}

      {step === 'confirm' && draft && scan && (
        <ConfirmStep
          bill={scan.bill}
          fx={scan.fx}
          draft={draft}
          members={members}
          nameOf={nameOf}
          colorOf={colorOf}
          currency={currency}
          onBack={() => setStep('assign')}
          onConfirm={finish}
        />
      )}

    </div>
  )
}

function AssignStep({ bill, fx, photo, draft, setDraft, members, nameOf, colorOf, currency, onBack, onNext, onSaveOpen, closing }) {
  const [openProblem, setOpenProblem] = useState(null)
  const [saving, setSaving] = useState(false)
  const [showPhoto, setShowPhoto] = useState(false)
  const [tried, setTried] = useState(false) // pressed next: show what is still missing
  const ev = useMemo(() => evaluateDraft(draft, fx), [draft, fx])
  const allIds = members.map((m) => m.id)

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const setItems = (fn) => setDraft((d) => ({ ...d, items: fn(d.items) }))
  const setItem = (key, fn) => setItems((items) => items.map((it) => (it.key === key ? fn(it) : it)))
  const setPiece = (key, i, fn) => setItem(key, (it) => ({ ...it, pieces: it.pieces.map((who, j) => (j === i ? fn(new Set(who)) : who)) }))
  const flip = (who, id, on) => {
    if (on) who.add(id)
    else who.delete(id)
    return who
  }
  function everyLine(id, on) {
    setItems((items) => items.map((it) => ({ ...it, pieces: it.pieces.map((who) => flip(new Set(who), id, on)) })))
  }
  const goods = draft.items.filter((it) => !it.discount)
  const discounts = draft.items.filter((it) => it.discount)

  // the row of names under a line, or under one piece of a split line
  function whoRow(it, i) {
    const who = it.pieces[i]
    const everyone = allIds.every((id) => who.has(id))
    return (
      <>
        <button type="button" className={'scan-all' + (everyone ? ' on' : '')} aria-pressed={everyone} onClick={() => setPiece(it.key, i, () => new Set(everyone ? [] : allIds))}>
          {T.scanEveryone}
        </button>
        {members.map((m) => (
          <button
            type="button"
            key={m.id}
            className={'scan-who' + (who.has(m.id) ? ' on' : '')}
            style={colorOf ? { '--c': colorOf(m) } : undefined}
            aria-pressed={who.has(m.id)}
            onClick={() => setPiece(it.key, i, (w) => flip(w, m.id, !w.has(m.id)))}
          >
            {nameOf(m)}
          </button>
        ))}
      </>
    )
  }

  function next() {
    if (ev.problem) setTried(true)
    else onNext()
  }

  // who had what can wait; the bill itself (items, rate, total) has to be right
  async function saveOpen() {
    const problem = !goods.length ? 'noItems' : !ev.same && !(ev.rate > 0) ? 'rate' : !(ev.total > 0) ? 'total' : null
    setOpenProblem(problem)
    if (problem) return
    setSaving(true)
    const ok = await onSaveOpen()
    setSaving(false)
    if (!ok) setOpenProblem(null)
  }

  const gap = ev.result.gap || 0

  return (
    <div className="scan-assign">
      <p className="scan-lede">{closing ? T.billCloseLede : T.scanAssignLede}</p>
      {onSaveOpen && !closing && (
        <div className="scan-later">
          <div>
            <strong>{T.billLaterTitle}</strong>
            <span>{T.billLaterHint}</span>
          </div>
          <button type="button" className="btn" disabled={saving} onClick={saveOpen}>
            {saving ? T.paySaving : T.billLaterBtn}
          </button>
          {openProblem && <div className="remainder off">{T.scanProblem[openProblem]}</div>}
        </div>
      )}

      <div className="scan-billhead">
        {photo && (
          <button type="button" className="scan-thumb" onClick={() => setShowPhoto((v) => !v)} aria-expanded={showPhoto}>
            <img src={photo} alt="" />
            <span>{showPhoto ? T.scanHidePhoto : T.scanShowPhoto}</span>
          </button>
        )}
        <div className="scan-billhead-main">
          <label className="who-label" htmlFor="scan-store">
            {T.scanStore}
          </label>
          <input id="scan-store" className="in" value={draft.store} maxLength={120} onChange={(e) => set({ store: e.target.value })} />
          {bill.store_name && bill.store_name !== draft.store && <div className="scan-orig">{bill.store_name}</div>}
        </div>
      </div>
      {showPhoto && photo && <img className="scan-photo big" src={photo} alt={T.scanPhotoAlt} />}

      {!ev.same && (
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
              value={draft.rate}
              onChange={(e) => set({ rate: e.target.value })}
            />
            <span>{fx.to}</span>
          </div>
          <div className="pp-hint">{fx.rate ? T.scanRateFrom(fx.rateDate || '') : T.scanRateNone}</div>
        </div>
      )}

      {bill.remark && <div className="scan-remark">{bill.remark}</div>}

      <div className="who">
        <div className="who-label">{T.scanItems(goods.length)}</div>
        <div className="scan-everyone">
          <span className="pp-hint">{T.scanWholeBill}</span>
          <div className="who-chips">
            {members.map((m) => {
              const onAll = goods.length > 0 && goods.every((it) => it.pieces.every((who) => who.has(m.id)))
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
          {goods.map((it) => {
            const amt = num(it.amount)
            const count = it.pieces.length
            const split = count > 1
            return (
              <li className={'scan-item' + (!split && it.pieces[0].size === 0 ? ' unassigned' : '')} key={it.key}>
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
                      onChange={(e) => {
                        const v = e.target.value
                        setItem(it.key, (x) => ({ ...x, amount: v }))
                      }}
                    />
                    {!ev.same && ev.rate > 0 && <span className="scan-conv">≈ {money(Math.round(amt * ev.rate * 100), currency)}</span>}
                  </div>
                </div>
                {split ? (
                  <>
                    <div className="scan-pieces-head">
                      <div className="scan-stepper">
                        <button type="button" aria-label={T.scanPieceLess} onClick={() => setItem(it.key, (x) => setPieces(x, count - 1))}>
                          −
                        </button>
                        <span aria-live="polite">{T.scanPieceCount(count)}</span>
                        <button type="button" aria-label={T.scanPieceMore} disabled={count >= MAX_PIECES} onClick={() => setItem(it.key, (x) => setPieces(x, count + 1))}>
                          +
                        </button>
                      </div>
                      <span className="scan-piece-each">{T.scanPieceEach(billMoney(amt / count, fx.from))}</span>
                    </div>
                    <ul className="scan-pieces">
                      {it.pieces.map((who, i) => (
                        <li key={i} className={who.size === 0 ? 'unassigned' : undefined}>
                          <span className="scan-piece-n">{T.scanPieceN(i + 1)}</span>
                          <div className="scan-item-who">{whoRow(it, i)}</div>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <div className="scan-item-who">{whoRow(it, 0)}</div>
                )}
                <div className="scan-item-tools">
                  <button type="button" className="btn sm" onClick={() => setItem(it.key, (x) => setPieces(x, split ? 1 : countOf(x)))}>
                    {split ? T.scanMerge : T.scanSplit(countOf(it))}
                  </button>
                  <button type="button" className="btn sm ghost" onClick={() => setItems((items) => items.filter((x) => x.key !== it.key))}>
                    {T.scanDropItem}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      {discounts.length > 0 && (
        <div className="who">
          <div className="who-label">{T.scanDiscounts}</div>
          <div className="pp-hint">{T.scanDiscountHint}</div>
          <ul className="scan-items">
            {discounts.map((it) => (
              <li className="scan-item scan-discount" key={it.key}>
                <div className="scan-item-name">
                  <strong>{it.name_th || it.name}</strong>
                  {it.name_th && it.name !== it.name_th && <span className="scan-orig">{it.name}</span>}
                </div>
                <div className="scan-discount-amt">
                  <span aria-hidden="true">−</span>
                  <input
                    className="in num"
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    value={it.amount}
                    aria-label={T.scanAmountOf(it.name_th || it.name)}
                    onChange={(e) => {
                      const v = e.target.value
                      setItem(it.key, (x) => ({ ...x, amount: v }))
                    }}
                  />
                </div>
                <button type="button" className="btn sm ghost" onClick={() => setItems((items) => items.filter((x) => x.key !== it.key))}>
                  {T.scanDropItem}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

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
            value={draft.total}
            onChange={(e) => set({ total: e.target.value })}
          />
          <span>{fx.from}</span>
          {!ev.same && ev.result.totalCents > 0 && <strong className="scan-conv">= {money(ev.result.totalCents, currency)}</strong>}
        </div>
      </div>

      {tried && ev.problem && <div className="remainder off">{T.scanProblem[ev.problem]}</div>}

      <div className="scan-bar">
        <span className="scan-bar-note">{ev.unassigned > 0 ? T.scanLeft(ev.unassigned) : T.scanAllSet}</span>
        <div className="add-actions">
          <button type="button" className="btn primary" onClick={next}>
            {T.scanNext}
          </button>
          <button type="button" className="btn" onClick={onBack}>
            {T.scanNewPhoto}
          </button>
        </div>
      </div>
    </div>
  )
}

// "2 ชิ้น", "หาร 3 คน", "1 ชิ้น, 1 ชิ้นหาร 2 คน"
function PieceNote({ line }) {
  const bits =
    line.of === 1
      ? line.shared.map(([people]) => T.scanSharedBy(people))
      : [line.whole ? T.scanWholePieces(line.whole) : null, ...line.shared.map(([people, n]) => T.scanSharedPieces(n, people))].filter(Boolean)
  return bits.length ? <span className="scan-orig inline">{bits.join(', ')}</span> : null
}

function ConfirmStep({ bill, fx, draft, members, nameOf, colorOf, currency, onBack, onConfirm }) {
  const ev = useMemo(() => evaluateDraft(draft, fx), [draft, fx])
  const bd = useMemo(() => breakdown(draft, ev), [draft, ev])
  const [open, setOpen] = useState({})
  const people = members.filter((m) => ev.result.cents?.[m.id] > 0)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(bill.date || '') ? bill.date : null

  function confirm() {
    const lines = draft.items.map((it) => {
      const label = it.name_th && it.name_th !== it.name ? `${it.name_th} (${it.name})` : it.name
      if (it.discount) return `${label} ${billMoney(-Math.abs(num(it.amount)), fx.from)}`
      // pieces taken by the same people are counted together
      const groups = new Map()
      it.pieces.forEach((who) => {
        const names = who.size === members.length ? T.scanEveryone : members.filter((m) => who.has(m.id)).map(nameOf).join('+')
        groups.set(names, (groups.get(names) || 0) + 1)
      })
      const who = [...groups].map(([names, n]) => (it.pieces.length > 1 ? `${names} ${T.scanWholePieces(n)}` : names))
      return `${label} ${billMoney(num(it.amount), fx.from)}: ${who.join(', ')}`
    })
    const head = [
      bill.store_name && bill.store_name !== draft.store ? bill.store_name : null,
      ev.same ? null : T.scanNoteRate(billMoney(ev.total, fx.from), draft.rate, fx.from, fx.to)
    ].filter(Boolean)
    let note = [...head, ...lines].join('\n')
    if (note.length > NOTE_MAX) note = note.slice(0, NOTE_MAX - 1) + '…'
    onConfirm({
      description: draft.store.trim() || bill.store_name || T.scanDefaultName,
      amountCents: ev.result.totalCents,
      date,
      icon: CATEGORY_ICON[bill.category] || CATEGORY_ICON.other,
      note,
      shares: ev.result.cents
    })
  }

  return (
    <div className="scan-confirm">
      <div className="scan-sum">
        <div className="scan-sum-store">
          <span className="scan-sum-icon" aria-hidden="true">
            {CATEGORY_ICON[bill.category] || CATEGORY_ICON.other}
          </span>
          <div>
            <strong>{draft.store || bill.store_name}</strong>
            {date && <span>{new Date(date + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })}</span>}
          </div>
        </div>
        <div className="scan-sum-total">
          <span className="k">{T.scanSumTotal}</span>
          <strong className="num">{money(ev.result.totalCents, currency)}</strong>
          {!ev.same && <span className="scan-orig">{T.scanSumFrom(billMoney(ev.total, fx.from), draft.rate, fx.from)}</span>}
        </div>
      </div>

      <div className="who-label">{T.scanWhoPays}</div>
      <ul className="scan-payers">
        {people.map((m) => {
          const mine = bd[m.id]
          const isOpen = !!open[m.id]
          return (
            <li key={m.id} className="scan-payer" style={colorOf ? { '--c': colorOf(m) } : undefined}>
              <button type="button" className="scan-payer-head" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [m.id]: !o[m.id] }))}>
                <span className="scan-payer-name">
                  {colorOf && <span className="dot-sm" style={{ background: colorOf(m) }} />}
                  {nameOf(m)}
                  <span className="scan-payer-count">{T.scanItemCount(mine.lines.length)}</span>
                </span>
                <span className="scan-payer-amt">
                  <strong className="num">{money(ev.result.cents[m.id], currency)}</strong>
                  {!ev.same && <span className="scan-orig">{billMoney(ev.result.billShare[m.id], fx.from)}</span>}
                </span>
                <svg className="scan-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {isOpen && (
                <ul className="scan-payer-lines">
                  {mine.lines.map((l) => (
                    <li key={l.key}>
                      <span>
                        {l.label}
                        <PieceNote line={l} />
                      </span>
                      <span className="num">{money(l.cents, currency)}</span>
                    </li>
                  ))}
                  {mine.discount !== 0 && (
                    <li className="scan-payer-adj">
                      <span>{T.scanDiscountShare}</span>
                      <span className="num">{money(mine.discount, currency)}</span>
                    </li>
                  )}
                  {mine.gap !== 0 && (
                    <li className="scan-payer-adj">
                      <span>{T.scanGapShare}</span>
                      <span className="num">{money(mine.gap, currency)}</span>
                    </li>
                  )}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      <p className="pp-hint">{T.scanConfirmHint}</p>

      <div className="add-actions">
        <button type="button" className="btn primary" onClick={confirm}>
          {T.scanToForm}
        </button>
        <button type="button" className="btn" onClick={onBack}>
          {T.scanEdit}
        </button>
      </div>
    </div>
  )
}
