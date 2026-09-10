import { useEffect, useMemo, useRef, useState } from 'react'
import { T } from '../i18n'
import { money, fmtDate } from '../lib/format'
import { PALETTE, autoColorMap, DEFAULT_ICON } from '../lib/palette'
import ExpenseForm from './ExpenseForm.jsx'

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
  onToggleShare,
  onBulkToggle,
  onCopyInvite,
  onSetMemberColor
}) {
  const [friendName, setFriendName] = useState('')
  const [editing, setEditing] = useState(null) // expense being edited
  const [pickerFor, setPickerFor] = useState(null) // member id whose colour popover is open
  const formRef = useRef(null)

  useEffect(() => {
    setEditing(null)
    setPickerFor(null)
  }, [trip.id])

  useEffect(() => {
    if (editing && formRef.current) formRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [editing])

  useEffect(() => {
    if (!pickerFor) return
    const onKey = (e) => {
      if (e.key === 'Escape') setPickerFor(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickerFor])

  const cur = trip.currency
  const ownerMember = members.find((m) => m.is_owner)
  const friends = members.filter((m) => !m.is_owner)
  const viewerMember = members.find((m) => m.user_id === userId)

  const autoColors = useMemo(() => autoColorMap(friends), [friends])
  function colorOf(m) {
    if (!m || m.is_owner) return 'var(--accent)'
    return m.color || autoColors[m.id] || PALETTE[0]
  }
  function currentColorKey(m) {
    return m.color || autoColors[m.id] || PALETTE[0]
  }

  // aggregate shares
  const agg = {}
  members.forEach((m) => {
    agg[m.id] = { share: 0, back: 0, paidIds: [], unpaidIds: [] }
  })
  let fronted = 0
  expenses.forEach((e) => {
    fronted += e.amount_cents
    ;(e.shares || []).forEach((s) => {
      const rec = agg[s.member_id] || (agg[s.member_id] = { share: 0, back: 0, paidIds: [], unpaidIds: [] })
      rec.share += s.amount_cents
      if (s.paid_at) {
        rec.back += s.amount_cents
        rec.paidIds.push(s.id)
      } else {
        rec.unpaidIds.push(s.id)
      }
    })
  })

  const owedToYou = friends.reduce((sum, m) => sum + (agg[m.id].share - agg[m.id].back), 0)
  const paidBack = friends.reduce((sum, m) => sum + agg[m.id].back, 0)
  const owingCount = friends.filter((m) => agg[m.id].share - agg[m.id].back > 0).length

  const mine = viewerMember ? agg[viewerMember.id] : { share: 0, back: 0 }
  const youOwe = mine.share - mine.back

  function nameOf(m) {
    if (!m) return '?'
    return m.user_id === userId ? T.you : m.display_name
  }
  function canToggleMember(m) {
    return ownerView || m.user_id === userId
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
  }

  const sortedExpenses = [...expenses].sort(
    (a, b) => (a.spent_on || '').localeCompare(b.spent_on || '') || (a.created_at || '').localeCompare(b.created_at || '')
  )

  return (
    <div className={loading ? 'trip-body is-loading' : 'trip-body'}>
      <div className="trip-head">
        <div className="titles">
          <h2>{trip.name}</h2>
          <div className="sub">{T.peopleCur(friends.length, cur)}</div>
        </div>
        {ownerView && (
          <div className="head-actions">
            <button className="btn sm" onClick={rename}>
              {T.rename}
            </button>
            <button className="btn sm danger" onClick={remove}>
              {T.delTrip}
            </button>
          </div>
        )}
      </div>

      {/* summary tiles */}
      <section className="block">
        <div className="tiles">
          {ownerView ? (
            <>
              <div className="tile">
                <div className="k">{T.tOwedToYou}</div>
                <div className="v big">{money(owedToYou, cur)}</div>
                <div className="sub">{owingCount === 0 ? T.allSquare : T.acrossN(owingCount)}</div>
              </div>
              <div className="tile">
                <div className="k">{T.tFronted}</div>
                <div className="v mid">{money(fronted, cur)}</div>
                <div className="sub">{T.nItems(expenses.length)}</div>
              </div>
              <div className="tile">
                <div className="k">{T.tPaidBack}</div>
                <div className="v mid">{money(paidBack, cur)}</div>
                <div className="sub">{T.ofTotal(money(paidBack + owedToYou, cur))}</div>
              </div>
            </>
          ) : (
            <>
              <div className="tile">
                <div className="k">{T.tYouOwe}</div>
                <div className="v big">{money(youOwe, cur)}</div>
                <div className="sub">{ownerMember ? T.paidByOwner(ownerMember.display_name) : ''}</div>
              </div>
              <div className="tile">
                <div className="k">{T.tYourShare}</div>
                <div className="v mid">{money(mine.share, cur)}</div>
                <div className="sub">{T.nItems((viewerMember && agg[viewerMember.id].paidIds.length + agg[viewerMember.id].unpaidIds.length) || 0)}</div>
              </div>
              <div className="tile">
                <div className="k">{T.tYouPaidBack}</div>
                <div className="v mid">{money(mine.back, cur)}</div>
                <div className="sub">{T.ofTotal(money(mine.share, cur))}</div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* friends / balances */}
      <section className="block">
        <h3>{T.friends}</h3>
        <div className="bal-list">
          {friends.length === 0 && <div className="empty">{ownerView ? T.noFriends : T.noItemsFriend}</div>}
          {friends.map((m) => {
            const rec = agg[m.id]
            const out = rec.share - rec.back
            const pct = rec.share > 0 ? Math.round((rec.back / rec.share) * 100) : 0
            return (
              <div className="bal" key={m.id}>
                <div className="bal-name">
                  {ownerView ? (
                    <span className="color-picker">
                      <button
                        type="button"
                        className="dot-btn"
                        style={{ background: colorOf(m) }}
                        title={T.changeColor}
                        aria-haspopup="true"
                        aria-expanded={pickerFor === m.id}
                        onClick={() => setPickerFor(pickerFor === m.id ? null : m.id)}
                      />
                      {pickerFor === m.id && (
                        <>
                          <div className="pop-backdrop" onClick={() => setPickerFor(null)} />
                          <div className="color-pop" role="menu">
                            {PALETTE.map((c) => (
                              <button
                                key={c}
                                type="button"
                                role="menuitemradio"
                                aria-checked={currentColorKey(m) === c}
                                className={'swatch' + (currentColorKey(m) === c ? ' on' : '')}
                                style={{ background: c }}
                                onClick={() => {
                                  onSetMemberColor(m.id, c)
                                  setPickerFor(null)
                                }}
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </span>
                  ) : (
                    <span className="dot-sm" style={{ background: colorOf(m) }} />
                  )}
                  <span className="bal-name-text">{nameOf(m)}</span>
                  {ownerView && (
                    <span className="tag">{m.user_id ? T.inviteLinked : T.invitePending}</span>
                  )}
                </div>
                <div className="bal-mid">
                  <div className="bal-bar">
                    <span style={{ width: pct + '%' }} />
                  </div>
                  <div className="bal-nums">
                    {out > 0 ? (
                      <span className="out">{T.owedAmt(money(out, cur))}</span>
                    ) : (
                      <span className="done">{T.settledUp}</span>
                    )}
                    <span>{T.backOf(money(rec.back, cur), money(rec.share, cur))}</span>
                  </div>
                </div>
                <div className="bal-act">
                  {canToggleMember(m) && rec.unpaidIds.length > 0 && (
                    <button
                      className="btn sm"
                      onClick={() => onBulkToggle(rec.unpaidIds, true, T.tMarkedPaid)}
                    >
                      {T.markAllPaid}
                    </button>
                  )}
                  {canToggleMember(m) && rec.paidIds.length > 0 && (
                    <button
                      className="btn sm ghost"
                      onClick={() => onBulkToggle(rec.paidIds, false, T.tReset)}
                    >
                      {T.undo}
                    </button>
                  )}
                  {ownerView && (
                    <button className="btn sm ghost" onClick={() => onCopyInvite(m.id)}>
                      {T.copyLink}
                    </button>
                  )}
                  {ownerView && rec.share === 0 && (
                    <button
                      className="btn sm ghost"
                      title={T.removeFriend}
                      onClick={() => onRemoveMember(m.id)}
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {ownerView && (
          <form className="add-friend" onSubmit={addFriend}>
            <input
              className="in"
              placeholder={T.addFriend}
              value={friendName}
              onChange={(e) => setFriendName(e.target.value)}
              required
            />
            <button className="btn" type="submit">
              {T.add}
            </button>
          </form>
        )}
      </section>

      {/* items */}
      <section className="block">
        <h3>{T.itemsTitle}</h3>
        <div className="exp-list">
          {sortedExpenses.length === 0 && (
            <div className="empty">{ownerView ? T.noItemsOwner : T.noItemsFriend}</div>
          )}
          {sortedExpenses.map((e) => {
            const shares = e.shares || []
            const friendShares = shares.filter((s) => {
              const m = members.find((x) => x.id === s.member_id)
              return m && !m.is_owner
            })
            const unpaid = friendShares.filter((s) => !s.paid_at).map((s) => s.id)
            const paid = friendShares.filter((s) => s.paid_at).map((s) => s.id)
            const allPaid = friendShares.length > 0 && unpaid.length === 0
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
                    {friendShares.length ? T.splitWith(friendShares.length) : T.justYou}
                  </span>
                </div>
                <div className="exp-splits">
                  {shares.map((s) => {
                    const m = members.find((x) => x.id === s.member_id)
                    const label = nameOf(m)
                    const amt = money(s.amount_cents, cur)
                    if (m && m.is_owner) {
                      return (
                        <span className="chip you" key={s.id}>
                          {label} <span className="num">{amt}</span>
                        </span>
                      )
                    }
                    const isPaid = !!s.paid_at
                    const allowed = ownerView || (m && m.user_id === userId)
                    const dot = <span className="chip-dot" style={{ background: colorOf(m) }} />
                    if (!allowed) {
                      return (
                        <span
                          className={'chip' + (isPaid ? ' paid' : '')}
                          key={s.id}
                          title={T.chipLockedTitle}
                        >
                          {dot} {label} <span className="num">{amt}</span>{' '}
                          <span className="tick">✓</span>
                        </span>
                      )
                    }
                    return (
                      <button
                        className={'chip' + (isPaid ? ' paid' : '')}
                        key={s.id}
                        title={isPaid ? T.chipPaidTitle : T.chipUnpaidTitle}
                        onClick={() => onToggleShare(s.id, !isPaid)}
                      >
                        {dot} {label} <span className="num">{amt}</span>{' '}
                        <span className="tick">✓</span>
                      </button>
                    )
                  })}
                </div>
                {ownerView && (
                  <div className="exp-tools">
                    {friendShares.length > 0 && (
                      <button
                        className="btn sm ghost"
                        onClick={() =>
                          allPaid ? onBulkToggle(paid, false) : onBulkToggle(unpaid, true)
                        }
                      >
                        {allPaid ? T.markAllUnpaid : T.markAllPaid}
                      </button>
                    )}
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

      {ownerView && (
        <div ref={formRef}>
          <ExpenseForm
            key={editing ? editing.id : 'new'}
            members={members}
            userId={userId}
            currency={cur}
            colorOf={colorOf}
            initial={
              editing
                ? {
                    id: editing.id,
                    description: editing.description,
                    amount_cents: editing.amount_cents,
                    spent_on: editing.spent_on,
                    icon: editing.icon,
                    shares: (editing.shares || []).map((s) => ({
                      member_id: s.member_id,
                      amount_cents: s.amount_cents
                    }))
                  }
                : null
            }
            onCancel={() => setEditing(null)}
            onSubmit={(payload) => {
              if (editing) {
                onUpdateExpense(editing.id, payload)
                setEditing(null)
              } else {
                onAddExpense(payload)
              }
            }}
          />
        </div>
      )}
    </div>
  )
}
