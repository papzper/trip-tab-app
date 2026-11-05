import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth, signOut } from '../auth.jsx'
import { useToast } from '../components/Toasts.jsx'
import { T } from '../i18n'
import TripView from '../components/TripView.jsx'
import Spike from '../components/Spike.jsx'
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
    const [tripRes, membersRes, expensesRes] = await Promise.all([
      supabase.from('trips').select('*').eq('id', id).maybeSingle(),
      supabase.from('trip_members').select('*').eq('trip_id', id).order('created_at', { ascending: true }),
      supabase
        .from('expenses')
        .select('*, shares:expense_shares(*)')
        .eq('trip_id', id)
        .order('spent_on', { ascending: true })
    ])
    setDetailLoading(false)
    if (tripRes.error || !tripRes.data) {
      setDetail(null)
      return
    }
    setDetail({
      trip: tripRes.data,
      members: membersRes.data || [],
      expenses: expensesRes.data || []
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
  useEffect(() => {
    if (!selectedId) return
    const refresh = () => {
      loadDetail(selectedId)
      loadTrips()
    }
    const channel = supabase
      .channel('trip-' + selectedId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter: 'trip_id=eq.' + selectedId }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_members', filter: 'trip_id=eq.' + selectedId }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_shares' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trips', filter: 'id=eq.' + selectedId }, refresh)
      .subscribe()
    const onFocus = () => refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      supabase.removeChannel(channel)
      window.removeEventListener('focus', onFocus)
    }
  }, [selectedId, loadDetail, loadTrips])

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
      p_paid_by: myMemberId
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

  async function toggleShare(shareId, paid) {
    const { error } = await supabase.rpc('set_share_paid', { p_share_id: shareId, p_paid: paid })
    if (error) return fail(error)
    await loadDetail(selectedId)
  }

  async function bulkToggle(shareIds, paid, message) {
    if (!shareIds.length) return
    const results = await Promise.all(
      shareIds.map((id) => supabase.rpc('set_share_paid', { p_share_id: id, p_paid: paid }))
    )
    const firstError = results.find((r) => r.error)
    if (firstError) return fail(firstError.error)
    await loadDetail(selectedId)
    if (message) toast(message)
  }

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

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <Spike size={18} />
          <h1>{T.brand}</h1>
        </div>

        <div className="rail-label trips-lab">{T.trips}</div>
        <div className="trip-list">
          {trips.map((t) => (
            <button
              key={t.id}
              className="trip-item"
              aria-current={t.id === selectedId}
              onClick={() => select(t.id)}
            >
              <span className="t-name">{t.name}</span>
              <span className="t-meta">
                {(t.owner_id === user.id ? 'เจ้าของ' : 'เพื่อน') + ' · ' + t.currency}
              </span>
            </button>
          ))}
          {tripsLoaded && trips.length === 0 && <div className="rail-note">{T.noTripOwner}</div>}
        </div>

        <form className="new-trip" onSubmit={createTrip}>
          <input
            className="in"
            placeholder={T.newTripName}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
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
            <button className="btn primary" type="submit">
              {T.add}
            </button>
          </div>
        </form>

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
        {trips.length > 1 && (
          <div className="mobile-trip">
            <select className="in" aria-label={T.selectTrip} value={selectedId || ''} onChange={(e) => select(e.target.value)}>
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {!detail && !detailLoading && (
          <div className="empty">{tripsLoaded && trips.length === 0 ? T.noTripOwner : T.loading}</div>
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
            onToggleShare={toggleShare}
            onBulkToggle={bulkToggle}
            onCopyInvite={copyInvite}
            onSetMemberColor={setMemberColor}
            onClaimMember={claimMember}
            memberEmails={memberEmails}
          />
        )}
      </main>
    </div>
  )
}
