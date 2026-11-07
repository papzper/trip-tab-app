import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth, signOut } from '../auth.jsx'
import { useToast } from '../components/Toasts.jsx'
import { T } from '../i18n'
import TripView from '../components/TripView.jsx'
import Spike from '../components/Spike.jsx'
import Modal from '../components/Modal.jsx'
import { compressImage } from '../lib/payments'
import ThemeToggle from '../components/ThemeToggle.jsx'

const CURRENCIES = ['THB', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'SGD', 'MYR', 'KRW', 'CNY', 'HKD', 'TWD', 'VND', 'IDR', 'PHP', 'INR', 'CHF', 'CAD']
const SEL_KEY = 'tripTab.selected'

export default function Home() {
  const { user } = useAuth()
  const toast = useToast()
  const [params, setParams] = useSearchParams()

  const [trips, setTrips] = useState([])
  const [tripsLoaded, setTripsLoaded] = useState(false)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [memberEmails, setMemberEmails] = useState({})
  const [newName, setNewName] = useState('')
  const [newCurrency, setNewCurrency] = useState('THB')
  const [showNewTrip, setShowNewTrip] = useState(false)
  const [tab, setTab] = useState('expenses')

  const requestedId = params.get('trip') || (typeof localStorage !== 'undefined' ? localStorage.getItem(SEL_KEY) : null)

  const loadTrips = useCallback(async () => {
    const { data, error } = await supabase.from('trips').select('*').order('created_at', { ascending: true })
    if (!error) setTrips(data || [])
    setTripsLoaded(true)
  }, [])

  useEffect(() => {
    loadTrips()
  }, [loadTrips])

  const selectedId = useMemo(() => {
    if (requestedId && trips.some((t) => t.id === requestedId)) return requestedId
    return trips[0]?.id || null
  }, [requestedId, trips])

  useEffect(() => {
    if (selectedId && typeof localStorage !== 'undefined') localStorage.setItem(SEL_KEY, selectedId)
  }, [selectedId])

  const loadDetail = useCallback(async (id) => {
    if (!id) {
      setDetail(null)
      return
    }
    setDetailLoading(true)
    const expenseQuery = (cols) =>
      supabase.from('expenses').select(cols).eq('trip_id', id).order('spent_on', { ascending: true })
    const [tripRes, membersRes, withPayments] = await Promise.all([
      supabase.from('trips').select('*').eq('id', id).maybeSingle(),
      supabase.from('trip_members').select('*').eq('trip_id', id).order('created_at', { ascending: true }),
      expenseQuery('*, shares:expense_shares(*, payments:share_payments(*))')
    ])
    // schema.sql not re-run yet -> no share_payments table: fall back to the old shape
    let expensesRes = withPayments
    const paymentsReady = !withPayments.error
    if (!paymentsReady) expensesRes = await expenseQuery('*, shares:expense_shares(*)')
    setDetailLoading(false)
    if (tripRes.error || !tripRes.data) {
      setDetail(null)
      return
    }
    setDetail({
      trip: tripRes.data,
      members: membersRes.data || [],
      expenses: expensesRes.data || [],
      paymentsReady
    })
  }, [])

  useEffect(() => {
    loadDetail(selectedId)
  }, [selectedId, loadDetail])

  // owner-only: sign-in emails of linked members, shown when linking a
  // placeholder. If schema.sql hasn't been re-run yet the call just fails and
  // the picker falls back to display names.
  useEffect(() => {
    if (!detail || detail.trip.owner_id !== user.id) {
      setMemberEmails({})
      return
    }
    let cancelled = false
    supabase.rpc('trip_member_emails', { p_trip: detail.trip.id }).then(({ data, error }) => {
      if (cancelled || error) return
      const map = {}
      ;(data || []).forEach((r) => (map[r.member_id] = r.email))
      setMemberEmails(map)
    })
    return () => {
      cancelled = true
    }
  }, [detail, user.id])

  // live updates + refresh when the tab regains focus
  const paymentsReady = !!detail?.paymentsReady
  useEffect(() => {
    if (!selectedId) return
    const refresh = () => {
      loadDetail(selectedId)
      loadTrips()
    }
    let channel = supabase
      .channel('trip-' + selectedId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter: 'trip_id=eq.' + selectedId }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_members', filter: 'trip_id=eq.' + selectedId }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_shares' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trips', filter: 'id=eq.' + selectedId }, refresh)
    // only listen once the table exists, so a missing table can't break the channel
    if (paymentsReady) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: 'share_payments' }, refresh)
    }
    channel.subscribe()
    const onFocus = () => refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      supabase.removeChannel(channel)
      window.removeEventListener('focus', onFocus)
    }
  }, [selectedId, paymentsReady, loadDetail, loadTrips])

  function select(id) {
    setParams(id ? { trip: id } : {}, { replace: true })
  }

  function fail(error) {
    toast((error && error.message) || T.errGeneric, true)
  }

  async function createTrip(e) {
    e.preventDefault()
    const name = newName.trim()
    if (!name) return
    const { data, error } = await supabase.rpc('create_trip', { p_name: name, p_currency: newCurrency })
    if (error) return fail(error)
    setNewName('')
    setShowNewTrip(false)
    await loadTrips()
    select(data)
    toast(T.tTripCreated)
  }

  async function renameTrip(id, name) {
    const { error } = await supabase.from('trips').update({ name }).eq('id', id)
    if (error) return fail(error)
    await Promise.all([loadTrips(), loadDetail(id)])
    toast(T.tRenamed)
  }

  async function deleteTrip(id) {
    const { error } = await supabase.from('trips').delete().eq('id', id)
    if (error) return fail(error)
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SEL_KEY)
    await loadTrips()
    select(null)
    toast(T.tTripDeleted)
  }

  async function addMember(name) {
    const { error } = await supabase.from('trip_members').insert({ trip_id: selectedId, display_name: name })
    if (error) return fail(error)
    await loadDetail(selectedId)
    toast(T.tFriendAdded(name))
  }

  async function removeMember(id) {
    const { error } = await supabase.from('trip_members').delete().eq('id', id)
    if (error) return fail(error)
    await loadDetail(selectedId)
    toast(T.tFriendRemoved)
  }

  // display-only fields kept outside the add/update RPCs. If the new columns
  // aren't in the database yet, still save the icon and tell the user.
  async function saveExtras(id, payload) {
    const full = {
      icon: payload.icon || null,
      pay_method: payload.payMethod || null,
      card_name: payload.payMethod === 'card' ? payload.cardName || null : null,
      note: payload.note || null
    }
    const { error } = await supabase.from('expenses').update(full).eq('id', id)
    if (error) {
      await supabase.from('expenses').update({ icon: full.icon }).eq('id', id)
      toast(T.warnExtraCols)
    }
  }

  async function addExpense(payload) {
    const myMemberId = detail?.members.find((m) => m.user_id === user.id)?.id || null
    const { data: newId, error } = await supabase.rpc('add_expense', {
      p_trip: selectedId,
      p_description: payload.description,
      p_amount: payload.amountCents,
      p_spent_on: payload.date,
      p_shares: payload.shares,
      p_paid_by: payload.paidBy || myMemberId
    })
    if (error) return fail(error)
    if (newId) await saveExtras(newId, payload)
    await loadDetail(selectedId)
    toast(T.tItemAdded)
  }

  async function updateExpense(id, payload) {
    const { error } = await supabase.rpc('update_expense', {
      p_expense: id,
      p_description: payload.description,
      p_amount: payload.amountCents,
      p_spent_on: payload.date,
      p_shares: payload.shares
    })
    if (error) return fail(error)
    await saveExtras(id, payload)
    await loadDetail(selectedId)
    toast(T.tItemUpdated)
  }

  async function setMemberColor(memberId, color) {
    const { error } = await supabase.from('trip_members').update({ color }).eq('id', memberId)
    if (error) return fail(error)
    await loadDetail(selectedId)
  }

  async function deleteExpense(id) {
    const { error } = await supabase.from('expenses').delete().eq('id', id)
    if (error) return fail(error)
    await loadDetail(selectedId)
    toast(T.tItemDeleted)
  }

  // Upload a slip image to the private bucket; returns its path, or null (after a toast) on failure.
  async function uploadSlip(file) {
    const blob = await compressImage(file)
    const ext = blob.type === 'image/jpeg' ? 'jpg' : (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')
    const path = selectedId + '/' + crypto.randomUUID() + '.' + ext
    const up = await supabase.storage
      .from('slips')
      .upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false })
    if (up.error) {
      toast(T.errSlipUpload, true)
      return null
    }
    return path
  }
  // best effort: a file nothing points at any more is deleted; if another payment of the
  // same transfer still uses it the policy refuses and the file simply stays
  function removeSlipFile(path) {
    if (path) supabase.storage.from('slips').remove([path]).catch(() => {})
  }

  // One transfer (optionally with a bank slip) spread over one or more shares.
  // Returns true on success so the dialog knows it can close.
  async function recordPayments({ allocations, file, note }) {
    if (!allocations.length) return false
    let slipPath = null
    if (file) {
      slipPath = await uploadSlip(file)
      if (!slipPath) return false
    }
    const { error } = await supabase.rpc('record_payments', {
      p_allocations: allocations,
      p_slip_path: slipPath,
      p_note: note || null
    })
    if (error) {
      removeSlipFile(slipPath)
      fail(error)
      return false
    }
    await loadDetail(selectedId)
    toast(T.tPaymentSaved)
    return true
  }

  async function deletePayment(payment) {
    const { error } = await supabase.rpc('delete_payment', { p_payment: payment.id })
    if (error) return fail(error)
    removeSlipFile(payment.slip_path)
    await loadDetail(selectedId)
    toast(T.tPaymentDeleted)
  }

  // add / replace the slip of a recorded payment (file) or remove it (file = null)
  async function changePaymentSlip(payment, file) {
    let newPath = null
    if (file) {
      newPath = await uploadSlip(file)
      if (!newPath) return false
    }
    const { error } = await supabase.rpc('set_payment_slip', { p_payment: payment.id, p_slip_path: newPath })
    if (error) {
      removeSlipFile(newPath)
      fail(error)
      return false
    }
    removeSlipFile(payment.slip_path)
    await loadDetail(selectedId)
    toast(file ? T.tSlipChanged : T.tSlipRemoved)
    return true
  }

  const getSlipUrl = useCallback(async (path) => {
    const { data, error } = await supabase.storage.from('slips').createSignedUrl(path, 3600)
    return error ? null : data.signedUrl
  }, [])

  // memberId omitted -> a trip-wide link: anyone who opens it joins as a
  // brand-new member under their own name (redeem_invite already supports
  // this when trip_invites.member_id is null). One link, share it anywhere.
  async function copyInvite(memberId) {
    let token
    let query = supabase.from('trip_invites').select('token').eq('trip_id', selectedId).limit(1)
    query = memberId ? query.eq('member_id', memberId) : query.is('member_id', null)
    const existing = await query
    if (existing.data && existing.data.length) {
      token = existing.data[0].token
    } else {
      const created = await supabase
        .from('trip_invites')
        .insert({ trip_id: selectedId, member_id: memberId || null })
        .select('token')
        .single()
      if (created.error) return fail(created.error)
      token = created.data.token
    }
    const url = window.location.origin + '/join/' + token
    try {
      await navigator.clipboard.writeText(url)
      toast(memberId ? T.tInviteCopied : T.tTripInviteCopied)
    } catch {
      window.prompt(T.copyLink, url)
    }
  }

  async function claimMember(placeholderId, newMemberId) {
    const { error } = await supabase.rpc('claim_member', {
      p_placeholder_member: placeholderId,
      p_new_member: newMemberId
    })
    if (error) return fail(error)
    await loadDetail(selectedId)
    toast(T.tMemberClaimed)
  }

  const ownerView = !!detail && detail.trip.owner_id === user.id

  const tripBar = (
    <div className="tripbar">
      <div className="tripbar-list" role="tablist" aria-label={T.trips}>
        {trips.map((t) => (
          <button
            key={t.id}
            role="tab"
            className="trip-chip"
            aria-selected={t.id === selectedId}
            onClick={() => select(t.id)}
          >
            <span className="t-name">{t.name}</span>
            <span className="t-meta">{(t.owner_id === user.id ? 'เจ้าของ' : 'เพื่อน') + ' · ' + t.currency}</span>
          </button>
        ))}
      </div>
      <button className="btn sm tripbar-new" onClick={() => setShowNewTrip(true)}>
        + {T.newTripBtn}
      </button>
    </div>
  )

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <Spike size={18} />
          <h1>{T.brand}</h1>
        </div>

        <nav className="nav" aria-label={T.mainMenu}>
          <div className="rail-label">{T.mainMenu}</div>
          <button className="nav-item" aria-current={tab === 'expenses' ? 'page' : undefined} onClick={() => setTab('expenses')}>
            <span className="nav-ico" aria-hidden="true">💳</span>
            {T.tabExpenses}
          </button>
          <button className="nav-item" aria-current={tab === 'plan' ? 'page' : undefined} onClick={() => setTab('plan')}>
            <span className="nav-ico" aria-hidden="true">🗺️</span>
            {T.tabPlan}
          </button>
        </nav>

        <div className="rail-foot">
          <ThemeToggle />
          <span className={'conn ' + (ownerView ? 'live' : 'friend')}>
            {detail ? (ownerView ? T.connOwner : T.connFriend) : T.tagline}
          </span>
          <button className="btn ghost sm" onClick={() => signOut()}>
            {T.signOut} · {user.email}
          </button>
        </div>
      </aside>

      <main className="main">
        {!detail && !detailLoading && (
          <>
            {tripBar}
            <div className="empty">{tripsLoaded && trips.length === 0 ? T.noTripOwner : T.loading}</div>
          </>
        )}

        {detail && (
          <TripView
            trip={detail.trip}
            members={detail.members}
            expenses={detail.expenses}
            userId={user.id}
            ownerView={ownerView}
            loading={detailLoading}
            onRename={renameTrip}
            onDelete={deleteTrip}
            onAddMember={addMember}
            onRemoveMember={removeMember}
            onAddExpense={addExpense}
            onUpdateExpense={updateExpense}
            onDeleteExpense={deleteExpense}
            onRecordPayments={recordPayments}
            onDeletePayment={deletePayment}
            onChangeSlip={changePaymentSlip}
            getSlipUrl={getSlipUrl}
            paymentsReady={!!detail.paymentsReady}
            onCopyInvite={copyInvite}
            onSetMemberColor={setMemberColor}
            onClaimMember={claimMember}
            memberEmails={memberEmails}
            tab={tab}
            tripBar={tripBar}
          />
        )}
      </main>

      {showNewTrip && (
        <Modal onClose={() => setShowNewTrip(false)}>
          <div className="add-card">
            <h3>{T.newTripTitle}</h3>
            <form className="new-trip" onSubmit={createTrip}>
              <input
                className="in"
                placeholder={T.newTripName}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                autoFocus
                required
              />
              <div className="field-row">
                <select
                  className="in"
                  aria-label={T.currency}
                  value={newCurrency}
                  onChange={(e) => setNewCurrency(e.target.value)}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="add-actions">
                <button className="btn primary" type="submit">
                  {T.add}
                </button>
                <button className="btn" type="button" onClick={() => setShowNewTrip(false)}>
                  {T.cancel}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  )
}
