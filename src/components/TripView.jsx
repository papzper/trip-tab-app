import { useEffect, useMemo, useState } from 'react'
import { T } from '../i18n'
import { money, fmtDate } from '../lib/format'
import { PALETTE, autoColorMap, onColor, DEFAULT_ICON } from '../lib/palette'
import ExpenseForm from './ExpenseForm.jsx'
import Itinerary from './Itinerary.jsx'
import Modal from './Modal.jsx'
import PaymentModal from './PaymentModal.jsx'
import { paidOf, remainingOf, paidRatio } from '../lib/payments'

// avatar letter: skip Thai leading vowels (เ แ โ ใ ไ) so "เซฟ" shows ซ, not a lone เ
function initialOf(name) {
  const chars = Array.from((name || '?').trim())
  const first = chars.find((ch) => !'เแโใไ'.includes(ch)) || chars[0] || '?'
  return first.toUpperCase()
}

export default function TripView({
  trip,
  members,
  expenses,
  userId,
  ownerView,
  loading,
  onRename,
  onDelete,
  onAddMember,
  onRemoveMember,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  onRecordPayments,
  onDeletePayment,
  onChangeSlip,
  getSlipUrl,
  paymentsReady = true,
  onCopyInvite,
  onSetMemberColor,
  onClaimMember,
  memberEmails = {},
  tab,
  tripBar
}) {
  const [friendName, setFriendName] = useState('')
  const [editing, setEditing] = useState(null)
  const [pickerFor, setPickerFor] = useState(null)
  const [view, setView] = useState('balances')
  const [showAddExpense, setShowAddExpense] = useState(false)
  const [claimPickerFor, setClaimPickerFor] = useState(null)
  const [balMenuFor, setBalMenuFor] = useState(null)
  const [showAddFriend, setShowAddFriend] = useState(false)
  const [sel, setSel] = useState({}) // member id -> share ids ticked in that person's breakdown
  const [payFor, setPayFor] = useState(null) // { shareIds, title, subtitle, allowAdd }

  useEffect(() => {
    setEditing(null)
    setPickerFor(null)
    setView('balances')
    setShowAddExpense(false)
    setShowAddFriend(false)
    setPayFor(null)
    setSel({})
    setClaimPickerFor(null)
    setBalMenuFor(null)
  }, [trip.id])

  useEffect(() => {
    if (!pickerFor) return
    const onKey = (e) => {
      if (e.key === 'Escape') setPickerFor(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickerFor])

  useEffect(() => {
    if (!balMenuFor) return
    const onKey = (e) => {
      if (e.key === 'Escape') setBalMenuFor(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [balMenuFor])

  useEffect(() => {
    if (!claimPickerFor) return
    const onKey = (e) => {
      if (e.key === 'Escape') setClaimPickerFor(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [claimPickerFor])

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
  let owedToYouUnpaid = 0
  let youOweUnpaid = 0
  const referenced = {} // member id -> appears on any expense (share or payer)

  expenses.forEach((e) => {
    if (e.paid_by_member_id) referenced[e.paid_by_member_id] = true
    const payerIsViewer = e.paid_by_member_id === viewerId
    if (payerIsViewer) youPaidTotal += e.amount_cents
    ;(e.shares || []).forEach((s) => {
      referenced[s.member_id] = true
      if (s.member_id === viewerId) yourShareTotal += s.amount_cents
      if (s.member_id === e.paid_by_member_id) return // the payer's own portion is nobody's debt
      if (payerIsViewer) owedToYouUnpaid += remainingOf(s)
      if (s.member_id === viewerId) youOweUnpaid += remainingOf(s)
    })
  })
  const net = owedToYouUnpaid - youOweUnpaid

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

  // breakdown selection: only open items, and only one direction at a time
  function toggleSel(memberId, shareId) {
    setSel((cur) => {
      const list = cur[memberId] || []
      return {
        ...cur,
        [memberId]: list.includes(shareId) ? list.filter((x) => x !== shareId) : [...list, shareId]
      }
    })
  }
  function setSelAll(memberId, ids) {
    setSel((cur) => ({ ...cur, [memberId]: ids }))
  }

  function openPay(items, title, subtitle, allowAdd = true) {
    setPayFor({ shareIds: items.map((i) => i.share.id), title, subtitle, allowAdd })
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
  const owingCount = otherMembers.filter((m) => pairWith(m.id).net !== 0).length
  // linked accounts a placeholder could be folded into (e.g. someone who
  // joined via the trip-wide link under their own name instead of claiming
  // this pre-named placeholder)
  const linkableMembers = members.filter((m) => m.user_id && !m.is_owner)

  function claimAs(placeholder, target) {
    if (!window.confirm(T.confirmClaimMember(nameOf(placeholder), nameOf(target)))) return
    setClaimPickerFor(null)
    onClaimMember(placeholder.id, target.id)
  }

  function rename() {
    const n = window.prompt(T.promptRename, trip.name)
    if (n && n.trim()) onRename(trip.id, n.trim())
  }
  function remove() {
    if (window.confirm(T.confirmDelTrip(trip.name))) onDelete(trip.id)
  }
  function addFriend(e) {
    e.preventDefault()
    const n = friendName.trim()
    if (!n) return
    onAddMember(n)
    setFriendName('')
    setShowAddFriend(false)
  }

  function closeExpenseModal() {
    setEditing(null)
    setShowAddExpense(false)
  }

  const sortedExpenses = [...expenses].sort(
    (a, b) =>
      (a.spent_on || '').localeCompare(b.spent_on || '') ||
      (a.created_at || '').localeCompare(b.created_at || '')
  )

  const editingPayer = editing ? memberById[editing.paid_by_member_id] : null

  return (
    <div className={loading ? 'trip-body is-loading' : 'trip-body'}>
      <div className="trip-head">
        <div className="titles">
          <h2>{trip.name}</h2>
          <div className="sub">{T.peopleCur(otherMembers.length, cur)}</div>
        </div>
        {ownerView && (
          <div className="head-actions">
            <button className="btn sm primary" title={T.copyTripInviteHint} onClick={() => onCopyInvite()}>
              {T.copyTripInvite}
            </button>
            <button className="btn sm" onClick={rename}>
              {T.rename}
            </button>
            <button className="btn sm danger" onClick={remove}>
              {T.delTrip}
            </button>
          </div>
        )}
      </div>

      {tripBar}

      {tab === 'plan' && <Itinerary tripId={trip.id} />}

      {tab === 'expenses' && (
        <>
      {/* summary tiles */}
      <section className="block">
        <div className="tiles">
          <div className="tile">
            <div className="k">
              {net > 0 ? T.tNetOwedToYou : net < 0 ? T.tNetYouOwe : T.tAllClear}
            </div>
            <div className="v big">{net === 0 ? '—' : money(Math.abs(net), cur)}</div>
            <div className="sub">{owingCount === 0 ? T.allSquare : T.netAcross(owingCount)}</div>
          </div>
          <div className="tile">
            <div className="k">{T.tYouPaidTrip}</div>
            <div className="v mid">{money(youPaidTotal, cur)}</div>
            <div className="sub">{T.nItems(expenses.filter((e) => e.paid_by_member_id === viewerId).length)}</div>
          </div>
          <div className="tile">
            <div className="k">{T.tYourShareTotal}</div>
            <div className="v mid">{money(yourShareTotal, cur)}</div>
            <div className="sub">{T.ofTotal(money(youPaidTotal, cur))}</div>
          </div>
        </div>
      </section>

      <div className="subtabs" role="tablist">
        <button role="tab" aria-selected={view === 'balances'} className="subtab" onClick={() => setView('balances')}>
          {T.balancesTitle}
        </button>
        <button role="tab" aria-selected={view === 'items'} className="subtab" onClick={() => setView('items')}>
          {T.itemsTitle}
          <span className="count">{sortedExpenses.length}</span>
        </button>
      </div>

      {/* balances */}
      {view === 'balances' && (
      <section className="block">
        <div className="bal-list">
          {otherMembers.length === 0 && (
            <div className="empty">{ownerView ? T.noFriends : T.noBalances}</div>
          )}
          {otherMembers.map((m) => {
            const p = pairWith(m.id)
            const interacts = p.totalBetween > 0
            if (!ownerView && !interacts) return null
            const pct = p.totalBetween > 0 ? Math.round((p.paidBetween / p.totalBetween) * 100) : 0
            const state = p.net > 0 ? 'owed' : p.net < 0 ? 'owe' : interacts ? 'clear' : 'none'
            const c = colorOf(m)
            const avatarStyle = { background: c, color: onColor(c) }
            const manage = ownerView && !m.is_owner
            const canClaim = manage && !m.user_id && linkableMembers.length > 0
            const canRemove = manage && !referenced[m.id]
            const initial = initialOf(nameOf(m))
            return (
              <div className={'bal bal-' + state} key={m.id}>
                <div className="bal-top">
                  <span className="color-picker">
                    {ownerView ? (
                      <button
                        type="button"
                        className="bal-avatar is-btn"
                        style={avatarStyle}
                        title={T.changeColor}
                        aria-haspopup="true"
                        aria-expanded={pickerFor === m.id}
                        onClick={() => setPickerFor(pickerFor === m.id ? null : m.id)}
                      >
                        {initial}
                      </button>
                    ) : (
                      <span className="bal-avatar" style={avatarStyle}>
                        {initial}
                      </span>
                    )}
                    {ownerView && pickerFor === m.id && (
                      <>
                        <div className="pop-backdrop" onClick={() => setPickerFor(null)} />
                        <div className="color-pop" role="menu">
                          {PALETTE.map((pc) => (
                            <button
                              key={pc}
                              type="button"
                              role="menuitemradio"
                              aria-checked={c === pc}
                              className={'swatch' + (c === pc ? ' on' : '')}
                              style={{ background: pc }}
                              onClick={() => {
                                onSetMemberColor(m.id, pc)
                                setPickerFor(null)
                              }}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </span>
                  <div className="bal-who">
                    <span className="bal-name-text">{nameOf(m)}</span>
                    {manage && (
                      <span className={'bal-status' + (m.user_id ? ' linked' : '')}>
                        {m.user_id ? T.inviteLinked : T.invitePending}
                      </span>
                    )}
                  </div>
                  {manage && (
                    <span className="bal-menu-wrap">
                      <button
                        type="button"
                        className="btn ghost bal-more"
                        title={T.balMore}
                        aria-haspopup="true"
                        aria-expanded={balMenuFor === m.id || claimPickerFor === m.id}
                        onClick={() => {
                          setClaimPickerFor(null)
                          setBalMenuFor(balMenuFor === m.id ? null : m.id)
                        }}
                      >
                        ⋮
                      </button>
                      {balMenuFor === m.id && (
                        <>
                          <div className="pop-backdrop" onClick={() => setBalMenuFor(null)} />
                          <div className="pin-menu bal-menu" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className="pin-menu-item"
                              onClick={() => {
                                setBalMenuFor(null)
                                onCopyInvite(m.id)
                              }}
                            >
                              🔗 {T.copyLink}
                            </button>
                            {canClaim && (
                              <button
                                type="button"
                                role="menuitem"
                                className="pin-menu-item"
                                onClick={() => {
                                  setBalMenuFor(null)
                                  setClaimPickerFor(m.id)
                                }}
                              >
                                👥 {T.claimMemberBtn}
                              </button>
                            )}
                            {canRemove && (
                              <button
                                type="button"
                                role="menuitem"
                                className="pin-menu-item danger"
                                onClick={() => {
                                  setBalMenuFor(null)
                                  onRemoveMember(m.id)
                                }}
                              >
                                ✕ {T.removeFriend}
                              </button>
                            )}
                          </div>
                        </>
                      )}
                      {claimPickerFor === m.id && (
                        <>
                          <div className="pop-backdrop" onClick={() => setClaimPickerFor(null)} />
                          <div className="pin-menu bal-menu" role="menu">
                            <div className="pin-menu-label">{T.claimMemberTitle}</div>
                            {linkableMembers.map((lm) => (
                              <button
                                key={lm.id}
                                type="button"
                                role="menuitem"
                                className="pin-menu-item"
                                onClick={() => claimAs(m, lm)}
                              >
                                {memberEmails[lm.id] ? (
                                  <span className="pin-menu-stack">
                                    <span className="pin-menu-main">{memberEmails[lm.id]}</span>
                                    <span className="pin-menu-sub">{nameOf(lm)}</span>
                                  </span>
                                ) : (
                                  nameOf(lm)
                                )}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </span>
                  )}
                </div>

                <div className="bal-amount">
                  <span className={'bal-pill ' + state}>
                    {state === 'owed'
                      ? T.balOwed
                      : state === 'owe'
                        ? T.balOwe
                        : state === 'clear'
                          ? '✓ ' + T.balClear
                          : T.noSharedItems}
                  </span>
                  {(state === 'owed' || state === 'owe') && (
                    <div className="bal-money">{money(Math.abs(p.net), cur)}</div>
                  )}
                </div>

                {interacts && (
                  <div className="bal-progress">
                    <div className="bal-bar">
                      <span style={{ width: pct + '%' }} />
                    </div>
                    <div className="bal-caption">
                      {T.balPaidProgress(money(p.paidBetween, cur), money(p.totalBetween, cur))}
                    </div>
                  </div>
                )}

                {p.all.length > 0 && (() => {
                  const dirOf = (e) => (e.paid_by_member_id === viewerId ? 'they' : 'you')
                  const openById = {}
                  p.openThey.forEach((i) => (openById[i.share.id] = 'they'))
                  p.openYou.forEach((i) => (openById[i.share.id] = 'you'))
                  const ticked = (sel[m.id] || []).filter((id) => openById[id])
                  const selDir = ticked.length ? openById[ticked[0]] : null
                  const selItems = p.all.filter((i) => ticked.includes(i.share.id))
                  const selSum = selItems.reduce((sum, i) => sum + remainingOf(i.share), 0)
                  const bothSides = p.openThey.length > 0 && p.openYou.length > 0
                  const openCount = p.openThey.length + p.openYou.length
                  const payTitle = selDir === 'they' ? T.payReceiveFrom(nameOf(m)) : T.payTransferTo(nameOf(m))
                  return (
                    <details className="bal-items" open>
                      <summary>{T.balItemsTitle(p.all.length)}</summary>
                      <div className="bal-item-list">
                        {p.all.map(({ share: s, expense: e }) => {
                          const rem = remainingOf(s)
                          const paid = paidOf(s)
                          const done = rem === 0
                          const dir = dirOf(e)
                          const blocked = done || (selDir && selDir !== dir)
                          return (
                            <label className={'bal-item' + (done ? ' is-paid' : '')} key={s.id}>
                              <input
                                type="checkbox"
                                disabled={blocked}
                                checked={ticked.includes(s.id)}
                                onChange={() => toggleSel(m.id, s.id)}
                              />
                              <span className="bal-item-main">
                                <span className="bal-item-title">
                                  <span className="bal-item-ico">{e.icon || DEFAULT_ICON}</span>
                                  {e.description}
                                </span>
                                <span className="bal-item-sub">
                                  {fmtDate(e.spent_on)}
                                  {bothSides && ' · ' + (dir === 'they' ? T.balOwed : T.balOwe)}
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
                                      <span className="bal-item-sub">
                                        {T.balItemLeft(money(rem, cur), money(s.amount_cents, cur))}
                                      </span>
                                    )}
                                  </>
                                )}
                              </span>
                            </label>
                          )
                        })}
                      </div>
                      {openCount > 1 && !bothSides && !ticked.length && (
                        <button
                          type="button"
                          className="btn sm ghost bal-selall"
                          onClick={() => setSelAll(m.id, (p.openThey.length ? p.openThey : p.openYou).map((i) => i.share.id))}
                        >
                          {T.balSelectAllOpen}
                        </button>
                      )}
                      {ticked.length > 0 && (
                        <div className="bal-selbar">
                          <span className="bal-selbar-txt">{T.balSelectedN(ticked.length, money(selSum, cur))}</span>
                          <button
                            type="button"
                            className="btn sm bal-settle"
                            onClick={() => openPay(selItems.filter((i) => openById[i.share.id]), payTitle, T.balSelectedSub(ticked.length))}
                          >
                            💸 {T.balPaySelected}
                          </button>
                          <button type="button" className="btn sm ghost" onClick={() => setSelAll(m.id, [])}>
                            {T.balClearSel}
                          </button>
                        </div>
                      )}
                    </details>
                  )
                })()}

                {(p.openThey.length > 0 || p.openYou.length > 0 || p.hasPayments) && (
                  <div className="bal-act">
                    {p.openThey.length > 0 && (
                      <button
                        className="btn sm bal-settle"
                        onClick={() =>
                          openPay(p.openThey, T.payReceiveFrom(nameOf(m)), null)
                        }
                      >
                        💸 {T.payReceiveFrom(nameOf(m))}
                      </button>
                    )}
                    {p.openYou.length > 0 && (
                      <button
                        className="btn sm bal-settle"
                        onClick={() => openPay(p.openYou, T.payTransferTo(nameOf(m)), null)}
                      >
                        💸 {T.payTransferTo(nameOf(m))}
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
                )}
              </div>
            )
          })}
        </div>

        {ownerView && (
          <button type="button" className="btn sm" onClick={() => setShowAddFriend(true)}>
            + {T.addFriend}
          </button>
        )}
      </section>
      )}

      {showAddFriend && (
        <Modal onClose={() => setShowAddFriend(false)}>
          <div className="add-card">
            <h3>{T.addFriend}</h3>
            <form className="add-friend" onSubmit={addFriend}>
              <input
                className="in"
                placeholder={T.addFriend}
                value={friendName}
                onChange={(e) => setFriendName(e.target.value)}
                autoFocus
                required
              />
              <button className="btn primary" type="submit">
                {T.add}
              </button>
            </form>
          </div>
        </Modal>
      )}

      {/* items */}
      {view === 'items' && (
      <section className="block">
        <div className="exp-list">
          {sortedExpenses.length === 0 && (
            <div className="empty">{viewerMember ? T.noItemsOwner : T.noItemsFriend}</div>
          )}
          {sortedExpenses.map((e) => {
            const shares = e.shares || []
            const payer = memberById[e.paid_by_member_id]
            const payerIsViewer = e.paid_by_member_id === viewerId
            const canManage = ownerView || payerIsViewer
            const otherShares = shares.filter((s) => s.member_id !== e.paid_by_member_id)
            const payerLabel = payerIsViewer
              ? T.paidByYou
              : T.paidByName(payer ? payer.display_name : '?')
            return (
              <div className="exp" key={e.id}>
                <div className="exp-head">
                  <span className="exp-when">{fmtDate(e.spent_on)}</span>
                  <span className="exp-desc">
                    <span className="exp-icon">{e.icon || DEFAULT_ICON}</span>
                    {e.description}
                  </span>
                  <span className="exp-total">{money(e.amount_cents, cur)}</span>
                  <span className="exp-sub">
                    {payerLabel} · {otherShares.length ? T.splitWith(otherShares.length) : T.justYou}
                    {e.pay_method === 'cash' && ' · 💵 ' + T.payCash}
                    {e.pay_method === 'card' && ' · 💳 ' + (e.card_name || T.payCard)}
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
                            label + ' · ' + amt,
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
                {canManage && (
                  <div className="exp-tools">
                    <button className="btn sm ghost" onClick={() => setEditing(e)}>
                      {T.edit}
                    </button>
                    <button
                      className="btn sm ghost"
                      onClick={() => {
                        if (window.confirm(T.confirmDelItem)) onDeleteExpense(e.id)
                      }}
                    >
                      {T.del}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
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
            key={editing ? editing.id : 'new'}
            members={members}
            userId={userId}
            currency={cur}
            colorOf={colorOf}
            payerName={editing ? nameOf(editingPayer) : T.you}
            canPickPayer={ownerView}
            initial={
              editing
                ? {
                    id: editing.id,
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
              } else {
                onAddExpense(payload)
              }
              closeExpenseModal()
            }}
          />
        </Modal>
      )}

      {viewerMember && (
        <button type="button" className="fab" title={T.addItemTitle} onClick={() => setShowAddExpense(true)}>
          +
        </button>
      )}
        </>
      )}
    </div>
  )
}
