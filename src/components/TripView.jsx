import { useEffect, useMemo, useRef, useState } from 'react'
import { useSlide } from '../lib/useSlide'
import { T } from '../i18n'
import { money, fmtDate } from '../lib/format'
import { PALETTE, autoColorMap, onColor, DEFAULT_ICON } from '../lib/palette'
import ExpenseForm from './ExpenseForm.jsx'
import ScanBillFlow from './ScanBillFlow.jsx'
import ReceiptModal from './ReceiptModal.jsx'
import SettlePanel from './SettlePanel.jsx'
import TripReport from './TripReport.jsx'
import { settlePlan } from '../lib/settle'
import { pairOf, paymentEvents } from '../lib/story'
import { PairBreakdown } from './NetBreakdown.jsx'
import { OpenBillList, OpenBillModal } from './OpenBills.jsx'
import { draftFromBill } from '../lib/receipt'
import Itinerary from './Itinerary.jsx'
import Modal from './Modal.jsx'
import PaymentModal from './PaymentModal.jsx'
import PayoutPanel from './PayoutPanel.jsx'
import MembersPanel from './MembersPanel.jsx'
import { paidOf, remainingOf, paidRatio } from '../lib/payments'
import { payoutGroups, cardNames } from '../lib/payout'
import { tidyCard } from '../lib/cards'

import { initialOf } from '../lib/people'

export default function TripView({
  trip,
  members,
  expenses,
  userId,
  ownerView,
  loading,
  onRename,
  onDelete,
  onEndTrip,
  onAddMember,
  onRemoveMember,
  onAddExpense,
  bills = [],
  billsReady = false,
  onCreateBill,
  onBillClaim,
  onBillPieces,
  onDeleteBill,
  onCloseBill,
  onSetMyShare,
  onUpdateExpense,
  onDeleteExpense,
  onCardPaid,
  onRecordPayments,
  onRecordSettlement,
  onDeletePayment,
  onChangeSlip,
  getSlipUrl,
  onAttachReceipt,
  onRemoveReceipt,
  paymentsReady = true,
  onCopyInvite,
  onInviteUrl,
  joinRequests,
  onApproveRequest,
  onRejectRequest,
  onSetMemberColor,
  onClaimMember,
  memberEmails = {},
  myCards,
  tab,
  onTab,
  tripSwitcher
}) {
  const [editing, setEditing] = useState(null)
  const [viewPicked, setView] = useState('balances')
  const [showAddExpense, setShowAddExpense] = useState(false)
  // bill-scan journey: open flag, the values it hands to the form, and its state to resume
  const [scanOpen, setScanOpen] = useState(false)
  const [scanPrefill, setScanPrefill] = useState(null)
  const [scanResume, setScanResume] = useState(null)
  const [receiptId, setReceiptId] = useState(null) // expense whose bill photo is open
  // picking several items at once in a person's row: { memberId, ids: Set of share ids, dir: 'they' | 'you' | null }
  const [pick, setPick] = useState(null)
  const [billId, setBillId] = useState(null) // open bill being picked from
  const [attaching, setAttaching] = useState(null) // expense id getting a bill photo
  const attachRef = useRef(null)
  const attachFor = useRef(null)
  const [headMenuOpen, setHeadMenuOpen] = useState(false)
  const [expMenu, setExpMenu] = useState(null) // expense id whose ⋯ menu is open
  const [addMenu, setAddMenu] = useState(false) // the + button's choice: scan or type
  const [reportOpen, setReportOpen] = useState(false)
  // an ended trip shows its report instead of the expense screens
  const ended = !!trip.ended_at
  const showReport = ended || reportOpen
  const [rowOpen, setRowOpen] = useState({}) // member id -> ledger row expanded
  const [payFor, setPayFor] = useState(null) // { shareIds, title, subtitle, allowAdd }

  useEffect(() => {
    setEditing(null)
    setView('balances')
    setShowAddExpense(false)
    setScanOpen(false)
    setScanPrefill(null)
    setScanResume(null)
    setPayFor(null)
    setHeadMenuOpen(false)
    setExpMenu(null)
    setAddMenu(false)
    setRowOpen({})
  }, [trip.id])

  const cur = trip.currency
  const viewerMember = members.find((m) => m.user_id === userId)
  const viewerId = viewerMember?.id || null
  const memberById = useMemo(() => {
    const map = {}
    members.forEach((m) => (map[m.id] = m))
    return map
  }, [members])

  const autoColors = useMemo(() => autoColorMap(members), [members])
  function colorOf(m) {
    if (!m) return PALETTE[0]
    return m.color || autoColors[m.id] || PALETTE[0]
  }
  function nameOf(m) {
    if (!m) return '?'
    return m.user_id === userId ? T.you : m.display_name
  }

  // ---- viewer-centric totals ----
  let youPaidTotal = 0
  let yourShareTotal = 0

  expenses.forEach((e) => {
    const payerIsViewer = e.paid_by_member_id === viewerId
    if (payerIsViewer) youPaidTotal += e.amount_cents
    ;(e.shares || []).forEach((s) => {
      if (s.member_id === viewerId) yourShareTotal += s.amount_cents
    })
  })
  const view = viewPicked === 'payout' && !(viewerMember && expenses.some((e) => e.paid_by_member_id === viewerMember.id)) ? 'balances' : viewPicked
  const subtabsRef = useSlide('[aria-selected="true"]', [view, expenses.length, viewerMember?.id])
  const tripTotal = expenses.reduce((t, e) => t + e.amount_cents, 0)
  // the card / cash tab only matters to someone who paid for something
  const canPayout = !!viewerMember && youPaidTotal > 0
  // the one answer to "what do I do": the viewer's own steps in the trip-wide plan
  const plan = useMemo(() => settlePlan(expenses), [expenses])
  const myOut = viewerId ? plan.transfers.filter((t) => t.from === viewerId) : []
  const myIn = viewerId ? plan.transfers.filter((t) => t.to === viewerId) : []
  const anyDebt = expenses.some((e) => (e.shares || []).some((s) => s.member_id !== e.paid_by_member_id && s.amount_cents > 0))

  // ---- pairwise balance between the viewer and one other member ----
  function pairWith(mId) {
    let theyOwe = 0
    let youOwe = 0
    let paidBetween = 0
    let totalBetween = 0
    const openThey = [] // they still owe the viewer (viewer paid the expense)
    const openYou = [] // the viewer still owes them
    const all = []
    expenses.forEach((e) => {
      const payer = e.paid_by_member_id
      ;(e.shares || []).forEach((s) => {
        if (s.member_id === payer) return
        const viewerFromM = payer === mId && s.member_id === viewerId
        const mFromViewer = payer === viewerId && s.member_id === mId
        if (!viewerFromM && !mFromViewer) return
        const item = { share: s, expense: e, who: nameOf(memberById[s.member_id]) }
        all.push(item)
        totalBetween += s.amount_cents
        paidBetween += Math.min(paidOf(s), s.amount_cents)
        const rem = remainingOf(s)
        if (rem > 0) {
          if (mFromViewer) {
            theyOwe += rem
            openThey.push(item)
          } else {
            youOwe += rem
            openYou.push(item)
          }
        }
      })
    })
    const oldestFirst = (a, b) =>
      (a.expense.spent_on || '').localeCompare(b.expense.spent_on || '') ||
      (a.expense.created_at || '').localeCompare(b.expense.created_at || '')
    openThey.sort(oldestFirst)
    openYou.sort(oldestFirst)
    all.sort(oldestFirst)
    return {
      theyOwe,
      youOwe,
      net: theyOwe - youOwe,
      paidBetween,
      totalBetween,
      openThey,
      openYou,
      all,
      hasPayments: paidBetween > 0
    }
  }

  // every recorded payment as what it was (real money, part of a netted transfer, a cancelled circle)
  const payEvents = useMemo(() => paymentEvents(expenses), [expenses])

  // ---- payment dialog (partial transfers + slips) ----
  const shareIndex = useMemo(() => {
    const map = {}
    expenses.forEach((e) =>
      (e.shares || []).forEach((s) => {
        map[s.id] = { share: s, expense: e, who: nameOf(memberById[s.member_id]) }
      })
    )
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, memberById, userId])
  const payTargets = payFor ? payFor.shareIds.map((id) => shareIndex[id]).filter(Boolean) : []

  function toggleRow(id) {
    setRowOpen((cur) => ({ ...cur, [id]: !cur[id] }))
  }

  function openPay(items, title, subtitle, allowAdd = true) {
    setPayFor({ shareIds: items.map((i) => i.share.id), title, subtitle, allowAdd })
  }
  function togglePick(shareId, dir) {
    setPick((cur) => {
      if (!cur) return cur
      const ids = new Set(cur.ids)
      if (ids.has(shareId)) ids.delete(shareId)
      else ids.add(shareId)
      return { ...cur, ids, dir: ids.size ? cur.dir || dir : null }
    })
  }
  // every open item, on the side already chosen (or the side with more owed)
  function pickAll(p) {
    setPick((cur) => {
      const dir = cur.dir || (p.openThey.length && (!p.openYou.length || p.theyOwe >= p.youOwe) ? 'they' : 'you')
      const items = dir === 'they' ? p.openThey : p.openYou
      return { ...cur, dir, ids: new Set(items.map((it) => it.share.id)) }
    })
  }
  function recordPicked(m) {
    const items = Object.values(shareIndex).filter((it) => pick.ids.has(it.share.id) && remainingOf(it.share) > 0)
    if (!items.length) return
    const oldestFirst = (a, b) =>
      (a.expense.spent_on || '').localeCompare(b.expense.spent_on || '') ||
      (a.expense.created_at || '').localeCompare(b.expense.created_at || '')
    items.sort(oldestFirst)
    const total = items.reduce((t, it) => t + remainingOf(it.share), 0)
    openPay(items, T.payManyTitle(nameOf(m)), T.pickSum(items.length, money(total, cur)), true)
    setPick(null)
  }

  // who may record / delete payments on a share: the participant, the payer, the owner
  function canRecordFor(s, e) {
    const m = memberById[s.member_id]
    return ownerView || e.paid_by_member_id === viewerId || (m && m.user_id === userId)
  }
  function canDeletePayment(p, e) {
    return ownerView || e.paid_by_member_id === viewerId || p.created_by === userId
  }

  const otherMembers = members.filter((m) => m.id !== viewerId)
  function rename() {
    const n = window.prompt(T.promptRename, trip.name)
    if (n && n.trim()) onRename(trip.id, n.trim())
  }
  function remove() {
    if (window.confirm(T.confirmDelTrip(trip.name))) onDelete(trip.id)
  }
  function endTrip() {
    const left = plan.transfers.reduce((t, x) => t + x.amount, 0)
    if (window.confirm(T.confirmEndTrip(left ? money(left, cur) : null))) onEndTrip(true)
  }
  function closeExpenseModal() {
    setEditing(null)
    setShowAddExpense(false)
    dropScan()
  }
  function dropScan() {
    setScanResume((r) => {
      if (r?.photo) URL.revokeObjectURL(r.photo)
      return null
    })
    setScanPrefill(null)
  }

  // follows the live list, so a replaced photo shows at once and a removed one closes the viewer
  const receiptOf = receiptId ? expenses.find((e) => e.id === receiptId && e.receipt_path) || null : null

  const openBill = billId ? bills.find((b) => b.id === billId) || null : null
  // bills the viewer hasn't ticked anything on yet
  const billsForMe = viewerMember ? bills.filter((b) => !(b.items || []).some((it) => (it.claims || []).some((c) => c.member_id === viewerId))) : []
  // whoever scanned the bill goes through the scan journey with everyone's picks, then the expense form
  function startClose(bill, photo) {
    const { scan, draft } = draftFromBill(bill, cur)
    setBillId(null)
    setScanResume({ photo: photo || null, scan, draft, bill })
    setScanOpen(true)
  }
  // join / leave an evenly split expense yourself: only while it's even and nothing is paid on it
  function selfJoin(e) {
    if (!viewerMember || !onSetMyShare || e.paid_by_member_id === viewerId) return null
    const shares = e.shares || []
    if (!shares.length) return null
    const amts = shares.map((s) => s.amount_cents)
    if (Math.max(...amts) - Math.min(...amts) > 1) return null
    if (shares.some((s) => paidOf(s) > 0)) return null
    return shares.some((s) => s.member_id === viewerId) ? 'leave' : 'join'
  }

  const sortedExpenses = [...expenses].sort(
    (a, b) =>
      (a.spent_on || '').localeCompare(b.spent_on || '') ||
      (a.created_at || '').localeCompare(b.created_at || '')
  )

  const editingPayer = editing ? memberById[editing.paid_by_member_id] : null
  // the list reads newest first, a heading per day
  const byDay = []
  for (const e of [...sortedExpenses].reverse()) {
    const day = e.spent_on || ''
    if (!byDay.length || byDay[byDay.length - 1][0] !== day) byDay.push([day, []])
    byDay[byDay.length - 1][1].push(e)
  }

  return (
    <div className={loading ? 'trip-body is-loading' : 'trip-body'}>
      <div className="trip-head">
        <div className="titles">
          <h2>{tripSwitcher || trip.name}</h2>
          <div className="sub">{T.peopleCur(members.length, cur)}</div>
        </div>
        <div className="head-actions">
          {tab === 'expenses' && !showReport && (
            <button type="button" className="btn sm" onClick={() => setReportOpen(true)}>
              {T.reportOpen}
            </button>
          )}
          {ownerView && (
            <span className="pin-menu-wrap">
              <button
                type="button"
                className="btn sm"
                title={T.pinMoreOptions}
                aria-label={T.pinMoreOptions}
                aria-haspopup="menu"
                aria-expanded={headMenuOpen}
                onClick={() => setHeadMenuOpen((o) => !o)}
              >
                ⋯
              </button>
              {headMenuOpen && (
                <>
                  <div className="pop-backdrop" onClick={() => setHeadMenuOpen(false)} />
                  <div className="pin-menu" role="menu">
                    {!ended && onEndTrip && (
                      <button
                        type="button"
                        role="menuitem"
                        className="pin-menu-item"
                        onClick={() => {
                          setHeadMenuOpen(false)
                          endTrip()
                        }}
                      >
                        {T.endTrip}
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="pin-menu-item"
                      onClick={() => {
                        setHeadMenuOpen(false)
                        rename()
                      }}
                    >
                      {T.rename}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="pin-menu-item danger"
                      onClick={() => {
                        setHeadMenuOpen(false)
                        remove()
                      }}
                    >
                      {T.delTrip}
                    </button>
                  </div>
                </>
              )}
            </span>
          )}
        </div>
      </div>

      {tab === 'plan' && <Itinerary tripId={trip.id} />}

      {tab === 'members' && (
        <MembersPanel
          members={members}
          expenses={expenses}
          userId={userId}
          ownerView={ownerView}
          colorOf={colorOf}
          memberEmails={memberEmails}
          onAddMember={onAddMember}
          onRemoveMember={onRemoveMember}
          onCopyInvite={onCopyInvite}
          onSetMemberColor={onSetMemberColor}
          onClaimMember={onClaimMember}
          tripName={trip.name}
          onInviteUrl={onInviteUrl}
          joinRequests={joinRequests}
          onApproveRequest={onApproveRequest}
          onRejectRequest={onRejectRequest}
          myCards={myCards}
        />
      )}

      {tab === 'expenses' && showReport && (
        <TripReport
          trip={trip}
          members={members}
          expenses={expenses}
          viewerId={viewerId}
          nameOf={nameOf}
          colorOf={colorOf}
          currency={cur}
          getSlipUrl={getSlipUrl}
          ownerView={ownerView}
          onReopen={() => onEndTrip(false)}
          onClose={() => setReportOpen(false)}
        />
      )}

      {tab === 'expenses' && !showReport && (
        <>
      {/* what this means for the viewer, in one line */}
      <section className="block">
        <div className="me-card">
          {!viewerMember || expenses.length === 0 ? (
            <>
              <div className="me-kicker">{T.meTripTotal}</div>
              <div className="me-amt num">{money(tripTotal, cur)}</div>
              <div className="me-sub">{expenses.length ? T.nItems(expenses.length) : T.meNoItems}</div>
            </>
          ) : myOut.length > 0 ? (
            <>
              <div className="me-kicker">{T.meYouPay}</div>
              <div className="me-amt num is-pay">{money(myOut.reduce((t, x) => t + x.amount, 0), cur)}</div>
              <div className="me-sub">{T.meTo(myOut.map((t) => (myOut.length > 1 ? `${nameOf(memberById[t.to])} ${money(t.amount, cur)}` : nameOf(memberById[t.to]))).join(', '))}</div>
            </>
          ) : myIn.length > 0 ? (
            <>
              <div className="me-kicker">{T.meYouGet}</div>
              <div className="me-amt num is-get">{money(myIn.reduce((t, x) => t + x.amount, 0), cur)}</div>
              <div className="me-sub">{T.meFrom(myIn.map((t) => nameOf(memberById[t.from])).join(', '))}</div>
            </>
          ) : (
            <>
              <div className="me-kicker">{anyDebt ? T.meClear : T.meNothing}</div>
              <div className="me-amt is-clear">✓</div>
              <div className="me-sub">{anyDebt ? T.meClearSub : T.meNothingSub}</div>
            </>
          )}
          {viewerMember && expenses.length > 0 && (
            <dl className="me-facts">
              <div>
                <dt>{T.meFronted}</dt>
                <dd className="num">{money(youPaidTotal, cur)}</dd>
              </div>
              <div>
                <dt>{T.meShare}</dt>
                <dd className="num">{money(yourShareTotal, cur)}</dd>
              </div>
              <div>
                <dt>{T.meTripTotal}</dt>
                <dd className="num">{money(tripTotal, cur)}</dd>
              </div>
            </dl>
          )}
        </div>
      </section>

      <div className="subtabs slide" role="tablist" ref={subtabsRef}>
        <button role="tab" aria-selected={view === 'balances'} className="subtab" onClick={() => setView('balances')}>
          {T.balancesTitle}
        </button>
        <button role="tab" aria-selected={view === 'items'} className="subtab" onClick={() => setView('items')}>
          {T.itemsTitle}
          <span className="count">{sortedExpenses.length}</span>
        </button>
        {canPayout && (
          <button role="tab" aria-selected={view === 'payout'} className="subtab" onClick={() => setView('payout')}>
            {T.payoutTitle}
          </button>
        )}
      </div>

      {/* balances */}
      {view === 'balances' && (
      <section className="block">
        {otherMembers.length === 0 && (
          <div className="empty">
            {ownerView ? T.noFriends : T.noBalances}
            {ownerView && onTab && (
              <div className="empty-act">
                <button type="button" className="btn sm" onClick={() => onTab('members')}>
                  {T.goAddFriends}
                </button>
              </div>
            )}
          </div>
        )}
        {billsForMe.length > 0 && (
          <div className="obill-nudge">
            <span>{T.billNudge(billsForMe.length)}</span>
            <button type="button" className="btn sm" onClick={() => setView('items')}>
              {T.billNudgeBtn}
            </button>
          </div>
        )}
        {viewerMember && (
          <SettlePanel
            expenses={expenses}
            members={members}
            viewerId={viewerId}
            ownerView={ownerView}
            nameOf={nameOf}
            colorOf={colorOf}
            currency={cur}
            paymentsReady={paymentsReady}
            onRecordSettlement={onRecordSettlement}
          />
        )}
        {otherMembers.length > 0 && viewerMember && (
        <details className="pair-fold">
          <summary>
            <span className="pair-fold-title">{T.pairFoldTitle}</span>
            <span className="pair-fold-sub">{T.pairFoldSub}</span>
          </summary>
          <p className="pair-fold-lede">{T.pairFoldLede}</p>
        <ul className="ledger">
          {otherMembers.map((m) => {
            const p = pairWith(m.id)
            const interacts = p.totalBetween > 0
            if (!ownerView && !interacts) return null
            // progress in plain terms: how much of what they owed each other at the start is cleared
            const pair = viewerId ? pairOf(expenses, payEvents, viewerId, m.id) : null
            const startAbs = pair ? Math.abs(pair.start) : 0
            const sameSide = pair && (pair.now === 0 || Math.sign(pair.now) === Math.sign(pair.start))
            const cleared = startAbs ? (sameSide ? startAbs - Math.abs(pair.now) : startAbs) : 0
            const pct = startAbs ? Math.round((cleared / startAbs) * 100) : 100
            const showWhy = pair && (pair.steps.length > 0 || (pair.theyOwe > 0 && pair.youOwe > 0))
            const state = p.net > 0 ? 'owed' : p.net < 0 ? 'owe' : interacts ? 'clear' : 'none'
            const c = colorOf(m)
            const avatarStyle = { background: c, color: onColor(c) }
            const initial = initialOf(nameOf(m))
            const open = !!rowOpen[m.id]
            const bothSides = p.openThey.length > 0 && p.openYou.length > 0
            const openCount = p.openThey.length + p.openYou.length
            const picking = open && pick?.memberId === m.id
            const pickTotal = picking ? p.all.filter((it) => pick.ids.has(it.share.id)).reduce((t, it) => t + remainingOf(it.share), 0) : 0
            return (
              <li className={'lrow lrow-' + state + (open ? ' is-open' : '')} key={m.id}>
                <div className="lrow-head">
                  <span className="bal-avatar" style={avatarStyle}>
                    {initial}
                  </span>
                  <button
                    type="button"
                    className="lrow-toggle"
                    aria-expanded={open}
                    aria-controls={'lrow-body-' + m.id}
                    onClick={() => toggleRow(m.id)}
                  >
                    <span className="lrow-who">
                      <span className="bal-name-text">{nameOf(m)}</span>
                      <span className="lrow-sub">
                        {p.all.length > 0 && (
                          <span className={openCount === 0 ? 'all-paid' : undefined}>
                            {openCount === 0 ? T.balItemsAllPaid : T.balItemsOpen(openCount)}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="lrow-state">
                      <span className={'bal-pill ' + state}>
                        {state === 'owed'
                          ? T.balOwed
                          : state === 'owe'
                            ? T.balOwe
                            : state === 'clear'
                              ? '✓ ' + T.balClear
                              : T.noSharedItems}
                      </span>
                    </span>
                    <span className="lrow-prog">
                      {interacts && (
                        <>
                          <span className="bal-bar">
                            <span style={{ width: pct + '%' }} />
                          </span>
                          <span className="bal-caption">
                            {startAbs ? T.pairCleared(money(cleared, cur), money(startAbs, cur)) : T.pairEven}
                          </span>
                        </>
                      )}
                    </span>
                    <span className="lrow-amt num">
                      {state === 'owed' || state === 'owe' ? money(Math.abs(p.net), cur) : '—'}
                    </span>
                    <svg className="lrow-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </div>
                {open && (
                  <div className="lrow-body" id={'lrow-body-' + m.id}>
                    {showWhy && (
                      <div className="lrow-why">
                        <div className="lrow-why-title">{T.pairWhy}</div>
                        <PairBreakdown a={viewerId} b={m.id} pair={pair} label={(id) => nameOf(memberById[id])} currency={cur} />
                      </div>
                    )}
                    <div className="bal-item-list">
                        {p.all.map(({ share: s, expense: e }) => {
                          const rem = remainingOf(s)
                          const paid = paidOf(s)
                          const done = rem === 0
                          const dir = e.paid_by_member_id === viewerId ? 'they' : 'you'
                          const picked = picking && pick.ids.has(s.id)
                          // while picking: paid items and the other direction can't be ticked
                          const blocked = picking && (done || (pick.dir && pick.dir !== dir))
                          return (
                            <button
                              type="button"
                              className={'bal-item' + (done ? ' is-paid' : '') + (picking ? ' is-picking' : '') + (picked ? ' is-picked' : '')}
                              key={s.id}
                              title={picking ? undefined : done ? T.chipViewTitle : T.chipOpenTitle}
                              disabled={blocked}
                              aria-pressed={picking ? picked : undefined}
                              onClick={() =>
                                picking
                                  ? togglePick(s.id, dir)
                                  : openPay(
                                      [{ share: s }],
                                      T.payItemTitle(e.description),
                                      nameOf(m) + ', ' + money(s.amount_cents, cur),
                                      true
                                    )
                              }
                            >
                              <span className={'bal-check' + (picking && !done ? (picked ? ' picked' : ' empty') : done ? ' full' : paid > 0 ? ' part' : '')} aria-hidden="true">
                                {done || picked ? '✓' : ''}
                              </span>
                              <span className="bal-item-main">
                                <span className="bal-item-title">
                                  <span className="bal-item-ico">{e.icon || DEFAULT_ICON}</span>
                                  {e.description}
                                </span>
                                <span className="bal-item-sub">
                                  {fmtDate(e.spent_on)}
                                  {bothSides && ', ' + (dir === 'they' ? T.balOwed : T.balOwe)}
                                </span>
                              </span>
                              <span className="bal-item-amt">
                                {done ? (
                                  <>
                                    <span className="bal-item-done">{T.balItemPaid}</span>
                                    <span className="bal-item-sub">{money(s.amount_cents, cur)}</span>
                                  </>
                                ) : (
                                  <>
                                    <span className="num">{money(rem, cur)}</span>
                                    {paid > 0 && (
                                      <span className="bal-item-sub">{T.balItemLeft(money(rem, cur), money(s.amount_cents, cur))}</span>
                                    )}
                                  </>
                                )}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    {picking ? (
                      <div className="pick-bar">
                        <span className="pick-sum">
                          {pick.ids.size ? T.pickSum(pick.ids.size, money(pickTotal, cur)) : T.pickNone}
                        </span>
                        <div className="pick-btns">
                          <button type="button" className="btn sm primary" disabled={!pick.ids.size} onClick={() => recordPicked(m)}>
                            {T.pickRecord}
                          </button>
                          <button type="button" className="btn sm" onClick={() => pickAll(p)}>
                            {T.pickAll}
                          </button>
                          <button type="button" className="btn sm ghost" onClick={() => setPick(null)}>
                            {T.cancel}
                          </button>
                        </div>
                      </div>
                    ) : (
                      (openCount >= 2 || p.hasPayments) && (
                        <div className="bal-act">
                          {openCount >= 2 && (
                            <button type="button" className="btn sm" onClick={() => setPick({ memberId: m.id, ids: new Set(), dir: null })}>
                              {T.pickStart}
                            </button>
                          )}
                          {p.hasPayments && (
                            <button
                              className="btn sm ghost"
                              onClick={() => openPay(p.all, T.payHistoryWith(nameOf(m)), null, false)}
                            >
                              {T.payHistory}
                            </button>
                          )}
                        </div>
                      )
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        </details>
        )}
      </section>
      )}

      {/* items */}
      {view === 'items' && (
      <section className="block">
        <OpenBillList bills={bills} viewerId={viewerId} memberById={memberById} nameOf={nameOf} currency={cur} onOpen={setBillId} />
        {sortedExpenses.length === 0 && bills.length === 0 && (
          <div className="empty">{viewerMember ? T.noItemsOwner : T.noItemsFriend}</div>
        )}
        {sortedExpenses.length > 0 && <p className="exp-legend">{T.expLegend}</p>}
        {byDay.map(([day, list]) => (
          <div className="exp-day" key={day}>
            <h4 className="exp-day-head">{fmtDate(day)}</h4>
            <div className="exp-list">
          {list.map((e) => {
            const shares = e.shares || []
            const payer = memberById[e.paid_by_member_id]
            const payerIsViewer = e.paid_by_member_id === viewerId
            const canManage = ownerView || payerIsViewer
            const join = canManage ? null : selfJoin(e)
            const payerLabel = payerIsViewer
              ? T.paidByYou
              : T.paidByName(payer ? payer.display_name : '?')
            const hasMenu = canManage || e.receipt_path
            return (
              <div className="exp" key={e.id}>
                <div className="exp-head">
                  <span className="exp-desc">
                    <span className="exp-icon">{e.icon || DEFAULT_ICON}</span>
                    {e.description}
                  </span>
                  <span className="exp-total">{money(e.amount_cents, cur)}</span>
                  {hasMenu && (
                    <span className="pin-menu-wrap exp-more">
                      <button
                        type="button"
                        className="btn sm ghost"
                        title={T.balMore}
                        aria-label={T.balMore}
                        aria-haspopup="menu"
                        aria-expanded={expMenu === e.id}
                        onClick={() => setExpMenu((o) => (o === e.id ? null : e.id))}
                      >
                        ⋯
                      </button>
                      {expMenu === e.id && (
                        <>
                          <div className="pop-backdrop" onClick={() => setExpMenu(null)} />
                          <div className="pin-menu" role="menu">
                            {e.receipt_path && (
                              <button type="button" role="menuitem" className="pin-menu-item" onClick={() => { setExpMenu(null); setReceiptId(e.id) }}>
                                {T.receiptView}
                              </button>
                            )}
                            {!e.receipt_path && canManage && (
                              <button
                                type="button"
                                role="menuitem"
                                className="pin-menu-item"
                                disabled={attaching === e.id}
                                onClick={() => {
                                  setExpMenu(null)
                                  attachFor.current = e
                                  attachRef.current?.click()
                                }}
                              >
                                {T.receiptAttach}
                              </button>
                            )}
                            {canManage && (
                              <button type="button" role="menuitem" className="pin-menu-item" onClick={() => { setExpMenu(null); setEditing(e) }}>
                                {T.edit}
                              </button>
                            )}
                            {canManage && (
                              <button
                                type="button"
                                role="menuitem"
                                className="pin-menu-item danger"
                                onClick={() => {
                                  setExpMenu(null)
                                  if (window.confirm(T.confirmDelItem)) onDeleteExpense(e.id)
                                }}
                              >
                                {T.del}
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </span>
                  )}
                  <span className="exp-sub">
                    {[
                      payerLabel,
                      shares.length > 1 ? T.splitWith(shares.length) : T.justPayer,
                      e.pay_method === 'cash' ? T.payCash : e.pay_method === 'card' ? tidyCard(e.card_name) || T.payCard : null,
                      attaching === e.id ? T.receiptSaving : e.receipt_path ? T.expHasReceipt : null
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {e.note && <span className="exp-note">{e.note}</span>}
                </div>
                <div className="exp-splits">
                  {shares.map((s) => {
                    const m = memberById[s.member_id]
                    const label = nameOf(m)
                    const amt = money(s.amount_cents, cur)
                    if (s.member_id === e.paid_by_member_id) {
                      return (
                        <span className="chip payer" key={s.id} title={payerLabel}>
                          {label} <span className="num">{amt}</span>
                        </span>
                      )
                    }
                    const paid = paidOf(s)
                    const isPaid = s.amount_cents > 0 && paid >= s.amount_cents
                    const isPartial = !isPaid && paid > 0
                    const allowed = canRecordFor(s, e)
                    const c = colorOf(m)
                    const style = { '--c': c, '--ct': onColor(c), '--pct': Math.round(paidRatio(s) * 100) + '%' }
                    const cls = 'chip friend' + (isPaid ? ' paid' : isPartial ? ' partial' : '')
                    const title = isPartial
                      ? T.chipPaidSoFar(money(paid, cur), amt)
                      : allowed
                        ? isPaid
                          ? T.chipViewTitle
                          : T.chipOpenTitle
                        : T.chipViewTitle
                    return (
                      <button
                        className={cls}
                        key={s.id}
                        style={style}
                        title={title}
                        onClick={() =>
                          openPay(
                            [{ share: s }],
                            T.payItemTitle(e.description),
                            label + ', ' + amt,
                            allowed
                          )
                        }
                      >
                        {label} <span className="num">{amt}</span>
                        {isPartial && <span className="chip-part">{money(paid, cur)}</span>}
                        <span className="tick">✓</span>
                      </button>
                    )
                  })}
                </div>
                {join && (
                  <div className="exp-tools">
                    <button
                      className={'btn sm' + (join === 'join' ? '' : ' ghost')}
                      onClick={() => {
                        if (join === 'join' || window.confirm(T.confirmLeaveItem)) onSetMyShare(e, join === 'join')
                      }}
                    >
                      {join === 'join' ? T.joinItem : T.leaveItem}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
            </div>
          </div>
        ))}
      </section>
      )}

      {/* which card to pay, how much to keep as cash */}
      {view === 'payout' && canPayout && (
        <section className="block">
          <PayoutPanel groups={payoutGroups(sortedExpenses, viewerId)} currency={cur} onEdit={setEditing} onCardPaid={onCardPaid} />
        </section>
      )}

      {payFor && payTargets.length > 0 && (
        <PaymentModal
          key={payFor.shareIds.join(',')}
          title={payFor.title}
          subtitle={payFor.subtitle}
          targets={payTargets}
          allowAdd={payFor.allowAdd && payTargets.some((t) => canRecordFor(t.share, t.expense))}
          currency={cur}
          paymentsReady={paymentsReady}
          canDelete={canDeletePayment}
          onSubmit={onRecordPayments}
          onDelete={onDeletePayment}
          onChangeSlip={onChangeSlip}
          getSlipUrl={getSlipUrl}
          onClose={() => setPayFor(null)}
        />
      )}

      {viewerMember && (showAddExpense || editing) && (
        <Modal onClose={closeExpenseModal}>
          <ExpenseForm
            key={editing ? editing.id : scanPrefill ? 'scan' : 'new'}
            prefill={editing ? null : scanPrefill}
            onEditScan={
              scanPrefill
                ? () => {
                    setShowAddExpense(false)
                    setScanPrefill(null)
                    setScanOpen(true)
                  }
                : null
            }
            members={members}
            userId={userId}
            currency={cur}
            colorOf={colorOf}
            payerName={editing ? nameOf(editingPayer) : T.you}
            canPickPayer={ownerView}
            cardsOf={(id) => (id === viewerId ? myCards.cards : cardNames(expenses, id))}
            initial={
              editing
                ? {
                    id: editing.id,
                    paid_by_member_id: editing.paid_by_member_id,
                    description: editing.description,
                    amount_cents: editing.amount_cents,
                    spent_on: editing.spent_on,
                    icon: editing.icon,
                    pay_method: editing.pay_method,
                    card_name: editing.card_name,
                    note: editing.note,
                    shares: (editing.shares || []).map((s) => ({
                      member_id: s.member_id,
                      amount_cents: s.amount_cents
                    }))
                  }
                : null
            }
            onCancel={closeExpenseModal}
            onSubmit={(payload) => {
              if (editing) {
                onUpdateExpense(editing.id, payload)
              } else if (scanPrefill && scanResume?.bill) {
                onCloseBill(payload, scanResume.bill)
              } else {
                // from the bill-scan journey: the photo that was read is kept with the expense
                const jpeg = scanPrefill ? scanResume?.scan?.jpeg : null
                onAddExpense(jpeg ? { ...payload, receipt: jpeg } : payload)
              }
              // a card typed here joins the viewer's own list, if they are the one who paid
              const payer = editing ? editing.paid_by_member_id : payload.paidBy || viewerId
              if (payer === viewerId && payload.payMethod === 'card' && payload.cardIsNew && payload.cardName) myCards.onUsed(payload.cardName)
              closeExpenseModal()
            }}
          />
        </Modal>
      )}

      <input
        ref={attachRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (ev) => {
          const file = ev.target.files?.[0]
          ev.target.value = ''
          const target = attachFor.current
          if (!file || !target) return
          setAttaching(target.id)
          await onAttachReceipt(target, file)
          setAttaching(null)
        }}
      />
      {openBill && (
        <OpenBillModal
          bill={openBill}
          members={members}
          viewerId={viewerId}
          canManage={openBill.created_by === userId}
          nameOf={nameOf}
          colorOf={colorOf}
          currency={cur}
          getUrl={getSlipUrl}
          onClaim={onBillClaim}
          onPieces={onBillPieces}
          onCloseBill={startClose}
          onDelete={(b) => {
            setBillId(null)
            onDeleteBill(b)
          }}
          onExit={() => setBillId(null)}
        />
      )}
      {receiptOf && (
        <ReceiptModal
          expense={receiptOf}
          getUrl={getSlipUrl}
          canManage={ownerView || receiptOf.paid_by_member_id === viewerId}
          onReplace={(file) => onAttachReceipt(receiptOf, file)}
          onRemove={async () => {
            if (await onRemoveReceipt(receiptOf)) setReceiptId(null)
          }}
          onClose={() => setReceiptId(null)}
        />
      )}

      {viewerMember && scanOpen && (
        <Modal
          onClose={() => {
            setScanOpen(false)
            dropScan()
          }}
        >
          <ScanBillFlow
            key={scanResume ? 'resume' : 'fresh'}
            tripId={trip.id}
            members={members}
            nameOf={nameOf}
            colorOf={colorOf}
            currency={cur}
            resume={scanResume}
            onSaveOpen={
              billsReady && onCreateBill
                ? async (state) => {
                    const ok = await onCreateBill({ scan: state.scan, draft: state.draft, jpeg: state.scan.jpeg })
                    if (ok) {
                      setScanOpen(false)
                      dropScan()
                      setView('items')
                    }
                    return ok
                  }
                : null
            }
            onDone={(payload, state) => {
              setScanResume(state)
              setScanPrefill(state.bill ? { ...payload, paidBy: state.bill.paid_by_member_id } : payload)
              setScanOpen(false)
              setShowAddExpense(true)
            }}
            onManual={() => {
              setScanOpen(false)
              dropScan()
              setShowAddExpense(true)
            }}
          />
        </Modal>
      )}

      {viewerMember && (
        <div className="fab-stack">
          {addMenu && (
            <>
              <div className="pop-backdrop" onClick={() => setAddMenu(false)} />
              <div className="fab-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddMenu(false)
                    dropScan()
                    setScanOpen(true)
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 8a2 2 0 0 1 2-2h1.5l1.4-2h6.2l1.4 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
                    <circle cx="12" cy="12.5" r="3.5" />
                  </svg>
                  <span>
                    <strong>{T.scanFab}</strong>
                    <small>{T.addScanSub}</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddMenu(false)
                    setShowAddExpense(true)
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                  </svg>
                  <span>
                    <strong>{T.addTypeIt}</strong>
                    <small>{T.addTypeSub}</small>
                  </span>
                </button>
              </div>
            </>
          )}
          <button type="button" className="fab" title={T.addItemTitle} aria-label={T.addItemTitle} aria-haspopup="menu" aria-expanded={addMenu} onClick={() => setAddMenu((o) => !o)}>
            {addMenu ? '×' : '+'}
          </button>
        </div>
      )}
        </>
      )}
    </div>
  )
}
