import { useEffect, useMemo, useState } from 'react'
import { T } from '../i18n'
import { PALETTE, onColor } from '../lib/palette'
import { initialOf } from '../lib/people'
import Modal from './Modal.jsx'
import MyCards from './MyCards.jsx'
import InviteQr from './InviteQr.jsx'

// Everything about who is on the trip: the invite link, adding a friend by name,
// who has joined with their own account, colours, linking and removing.
const NEW_PERSON = '__new__'

export default function MembersPanel({
  members,
  expenses,
  userId,
  ownerView,
  colorOf,
  memberEmails,
  onAddMember,
  onRemoveMember,
  onCopyInvite,
  onSetMemberColor,
  onClaimMember,
  tripName,
  onInviteUrl,
  joinRequests,
  onApproveRequest,
  onRejectRequest,
  myCards
}) {
  const [showQr, setShowQr] = useState(false)
  const [choice, setChoice] = useState({}) // request id -> member id, or NEW_PERSON
  const [busyReq, setBusyReq] = useState(null)
  const [pickerFor, setPickerFor] = useState(null)
  const [menuFor, setMenuFor] = useState(null)
  const [claimFor, setClaimFor] = useState(null)
  const [showAdd, setShowAdd] = useState(false)
  const [name, setName] = useState('')

  useEffect(() => {
    if (!pickerFor && !menuFor && !claimFor) return
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      setPickerFor(null)
      setMenuFor(null)
      setClaimFor(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickerFor, menuFor, claimFor])

  // members that already appear on an expense can't be removed
  const referenced = useMemo(() => {
    const map = {}
    expenses.forEach((e) => {
      if (e.paid_by_member_id) map[e.paid_by_member_id] = true
      ;(e.shares || []).forEach((s) => (map[s.member_id] = true))
    })
    return map
  }, [expenses])

  // names on the trip nobody has signed in as yet: what a join request can be linked to
  const unclaimed = members.filter((m) => !m.user_id && !m.is_owner)
  const choiceOf = (r) => choice[r.id] ?? (unclaimed.length ? '' : NEW_PERSON)
  async function approve(r) {
    const c = choiceOf(r)
    if (!c) return
    setBusyReq(r.id)
    await onApproveRequest(r, c === NEW_PERSON ? null : c)
    setBusyReq(null)
  }
  async function reject(r) {
    if (!window.confirm(T.confirmRejectRequest(r.display_name || T.someone))) return
    setBusyReq(r.id)
    await onRejectRequest(r)
    setBusyReq(null)
  }

  // joined accounts a pre-named placeholder could be folded into
  const linkable = members.filter((m) => m.user_id && !m.is_owner)
  const nameOf = (m) => (m.user_id === userId ? T.you : m.display_name)

  function claimAs(placeholder, target) {
    if (!window.confirm(T.confirmClaimMember(nameOf(placeholder), nameOf(target)))) return
    setClaimFor(null)
    onClaimMember(placeholder.id, target.id)
  }
  function add(e) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    onAddMember(n)
    setName('')
    setShowAdd(false)
  }

  return (
    <section className="block people-block">
      {ownerView && (
        <div className="invite-card">
          <div className="invite-text">
            <h3>{T.inviteTitle}</h3>
            <p>{T.copyTripInviteHint}</p>
          </div>
          <div className="invite-btns">
            <button className="btn primary" onClick={() => onCopyInvite()}>
              {T.copyTripInvite}
            </button>
            <button className="btn" onClick={() => setShowQr(true)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1" />
                <rect x="14" y="3.5" width="6.5" height="6.5" rx="1" />
                <rect x="3.5" y="14" width="6.5" height="6.5" rx="1" />
                <path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 18.5v2M18.5 14h2" />
              </svg>
              {T.showQr}
            </button>
          </div>
        </div>
      )}

      {ownerView && joinRequests && joinRequests.length > 0 && (
        <div className="req-block">
          <h3>{T.reqTitle(joinRequests.length)}</h3>
          <p className="req-hint">{T.reqHint}</p>
          <ul className="reqs">
            {joinRequests.map((r) => {
              const c = choiceOf(r)
              const busy = busyReq === r.id
              return (
                <li className="req" key={r.id}>
                  <div className="req-who">
                    <strong>{r.display_name || T.someone}</strong>
                    {r.email && <span>{r.email}</span>}
                  </div>
                  <div className="req-act">
                    <label className="sr-only" htmlFor={'req-as-' + r.id}>
                      {T.reqAsLabel}
                    </label>
                    <select
                      id={'req-as-' + r.id}
                      className="in"
                      value={c}
                      disabled={busy}
                      onChange={(e) => setChoice((cur) => ({ ...cur, [r.id]: e.target.value }))}
                    >
                      {unclaimed.length > 0 && (
                        <option value="" disabled>
                          {T.reqPick}
                        </option>
                      )}
                      {unclaimed.map((m) => (
                        <option key={m.id} value={m.id}>
                          {T.reqAsName(m.display_name)}
                        </option>
                      ))}
                      <option value={NEW_PERSON}>{T.reqAsNew(r.display_name || T.someone)}</option>
                    </select>
                    <button type="button" className="btn sm primary" disabled={busy || !c} onClick={() => approve(r)}>
                      {T.reqApprove}
                    </button>
                    <button type="button" className="btn sm ghost" disabled={busy} onClick={() => reject(r)}>
                      {T.reqReject}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {showQr && <InviteQr tripName={tripName} getUrl={onInviteUrl} onCopy={() => onCopyInvite()} onClose={() => setShowQr(false)} />}

      <div className="people-head">
        <h3>{T.peopleTitle(members.length)}</h3>
        {ownerView && (
          <button type="button" className="btn sm" onClick={() => setShowAdd(true)}>
            + {T.addFriend}
          </button>
        )}
      </div>

      <ul className="people">
        {members.map((m) => {
          const c = colorOf(m)
          const avatarStyle = { background: c, color: onColor(c) }
          const manage = ownerView && !m.is_owner
          const pending = !m.user_id
          const canClaim = manage && pending && linkable.length > 0
          const canRemove = manage && !referenced[m.id]
          const hasMenu = manage && (pending || canClaim || canRemove)
          const email = memberEmails[m.id]
          return (
            <li className="person" key={m.id}>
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
                    {initialOf(nameOf(m))}
                  </button>
                ) : (
                  <span className="bal-avatar" style={avatarStyle}>
                    {initialOf(nameOf(m))}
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

              <div className="person-main">
                <span className="person-name">
                  {nameOf(m)}
                  {m.is_owner && <span className="person-tag">{T.ownerTag}</span>}
                </span>
                {ownerView && !m.is_owner && (
                  <span className={'person-status' + (pending ? '' : ' linked')}>
                    {pending ? T.invitePending : email || T.inviteLinked}
                  </span>
                )}
              </div>

              {hasMenu && (
                <span className="bal-menu-wrap">
                  <button
                    type="button"
                    className="btn ghost bal-more"
                    title={T.balMore}
                    aria-haspopup="true"
                    aria-expanded={menuFor === m.id || claimFor === m.id}
                    onClick={() => {
                      setClaimFor(null)
                      setMenuFor(menuFor === m.id ? null : m.id)
                    }}
                  >
                    ⋮
                  </button>
                  {menuFor === m.id && (
                    <>
                      <div className="pop-backdrop" onClick={() => setMenuFor(null)} />
                      <div className="pin-menu bal-menu" role="menu">
                        {pending && (
                          <button
                            type="button"
                            role="menuitem"
                            className="pin-menu-item"
                            onClick={() => {
                              setMenuFor(null)
                              onCopyInvite(m.id)
                            }}
                          >
                            {T.copyLink}
                          </button>
                        )}
                        {canClaim && (
                          <button
                            type="button"
                            role="menuitem"
                            className="pin-menu-item"
                            onClick={() => {
                              setMenuFor(null)
                              setClaimFor(m.id)
                            }}
                          >
                            {T.claimMemberBtn}
                          </button>
                        )}
                        {canRemove && (
                          <button
                            type="button"
                            role="menuitem"
                            className="pin-menu-item danger"
                            onClick={() => {
                              setMenuFor(null)
                              onRemoveMember(m.id)
                            }}
                          >
                            ✕ {T.removeFriend}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                  {claimFor === m.id && (
                    <>
                      <div className="pop-backdrop" onClick={() => setClaimFor(null)} />
                      <div className="pin-menu bal-menu" role="menu">
                        <div className="pin-menu-label">{T.claimMemberTitle}</div>
                        {linkable.map((lm) => (
                          <button key={lm.id} type="button" role="menuitem" className="pin-menu-item" onClick={() => claimAs(m, lm)}>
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
            </li>
          )
        })}
      </ul>

      <MyCards {...myCards} />

      {showAdd && (
        <Modal onClose={() => setShowAdd(false)}>
          <div className="add-card">
            <h3>{T.addFriend}</h3>
            <form className="add-friend" onSubmit={add}>
              <input className="in" placeholder={T.addFriend} value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
              <button className="btn primary" type="submit">
                {T.add}
              </button>
            </form>
          </div>
        </Modal>
      )}
    </section>
  )
}
