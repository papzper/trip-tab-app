import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth, signOut } from '../auth.jsx'
import { useToast } from '../components/Toasts.jsx'
import { T } from '../i18n'
import TripView from '../components/TripView.jsx'
import TopBar from '../components/TopBar.jsx'
import TripSwitcher from '../components/TripSwitcher.jsx'
import Modal from '../components/Modal.jsx'
import { compressImage } from '../lib/payments'
import { CATEGORY_ICON, MAX_PIECES, toJpeg } from '../lib/receipt'
import { useMyCards, hasCard } from '../lib/cards'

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
  const cardStore = useMyCards(user.id)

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

  // the trip on screen right now; a load that finishes for any other trip is stale
  // (e.g. a realtime "refresh" for a trip that was just deleted) and must not
  // overwrite what is shown
  const selectedRef = useRef(null)
  selectedRef.current = selectedId

  useEffect(() => {
    if (selectedId && typeof localStorage !== 'undefined') localStorage.setItem(SEL_KEY, selectedId)
  }, [selectedId])

  const loadDetail = useCallback(async (id) => {
    if (!id) {
      setDetail(null)
      return
    }
    if (id !== selectedRef.current) return
    setDetailLoading(true)
    const expenseQuery = (cols) =>
      supabase.from('expenses').select(cols).eq('trip_id', id).order('spent_on', { ascending: true })
    const [tripRes, membersRes, withPayments, billsRes] = await Promise.all([
      supabase.from('trips').select('*').eq('id', id).maybeSingle(),
      supabase.from('trip_members').select('*').eq('trip_id', id).order('created_at', { ascending: true }),
      expenseQuery('*, shares:expense_shares(*, payments:share_payments(*))'),
      // open bills friends pick items from; an error means the tables aren't there yet
      supabase.from('bills').select('*, items:bill_items(*, claims:bill_claims(*))').eq('trip_id', id).order('created_at', { ascending: true })
    ])
    // schema.sql not re-run yet -> no share_payments table: fall back to the old shape
    let expensesRes = withPayments
    const paymentsReady = !withPayments.error
    if (!paymentsReady) expensesRes = await expenseQuery('*, shares:expense_shares(*)')
    if (id !== selectedRef.current) return
    setDetailLoading(false)
    if (tripRes.error || !tripRes.data) {
      setDetail(null)
      return
    }
    setDetail({
      trip: tripRes.data,
      members: membersRes.data || [],
      expenses: expensesRes.data || [],
      paymentsReady,
      bills: billsRes.error ? [] : billsRes.data || [],
      billsReady: !billsRes.error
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

  // owner: people who opened the trip-wide link and wait to be let in.
  // requestsReady stays false while the table isn't there (schema.sql not re-run).
  const [joinRequests, setJoinRequests] = useState([])
  const [requestsReady, setRequestsReady] = useState(false)
  const isOwnerOfDetail = !!detail && detail.trip.owner_id === user.id
  const detailTripId = detail?.trip.id
  const loadJoinRequests = useCallback(async () => {
    if (!detailTripId || !isOwnerOfDetail) {
      setJoinRequests([])
      return
    }
    const { data, error } = await supabase
      .from('trip_join_requests')
      .select('*')
      .eq('trip_id', detailTripId)
      .order('created_at', { ascending: true })
    setRequestsReady(!error)
    setJoinRequests(error ? [] : data || [])
  }, [detailTripId, isOwnerOfDetail])
  useEffect(() => {
    loadJoinRequests()
  }, [loadJoinRequests])

  // the signed-in person's own requests still waiting for an owner
  const [myRequests, setMyRequests] = useState([])
  const loadMyRequests = useCallback(async () => {
    const { data, error } = await supabase
      .from('trip_join_requests')
      .select('id, trip_id, trip_name, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })
    setMyRequests(error ? [] : data || [])
  }, [user.id])
  useEffect(() => {
    loadMyRequests()
    // approved or turned away -> the row goes; then the trip list may have changed
    const ch = supabase
      .channel('my-requests-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_join_requests', filter: 'user_id=eq.' + user.id }, () => {
        loadMyRequests()
        loadTrips()
      })
      .subscribe()
    const onFocus = () => loadMyRequests()
    window.addEventListener('focus', onFocus)
    return () => {
      supabase.removeChannel(ch)
      window.removeEventListener('focus', onFocus)
    }
  }, [user.id, loadMyRequests, loadTrips])

  async function cancelMyRequest(id) {
    const { error } = await supabase.from('trip_join_requests').delete().eq('id', id)
    if (error) return fail(error)
    loadMyRequests()
  }

  async function approveRequest(req, memberId) {
    const { error } = await supabase.rpc('approve_join_request', { p_request: req.id, p_member: memberId || null })
    if (error) return fail(error)
    await Promise.all([loadJoinRequests(), loadDetail(selectedId)])
    toast(T.tRequestApproved(req.display_name || T.someone))
  }

  async function rejectRequest(req) {
    const { error } = await supabase.from('trip_join_requests').delete().eq('id', req.id)
    if (error) return fail(error)
    await loadJoinRequests()
    toast(T.tRequestRejected)
  }

  // live updates + refresh when the tab regains focus
  const paymentsReady = !!detail?.paymentsReady
  const billsReady = !!detail?.billsReady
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
    if (billsReady) {
      for (const table of ['bills', 'bill_items', 'bill_claims']) {
        channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: 'trip_id=eq.' + selectedId }, refresh)
      }
    }
    if (requestsReady) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: 'trip_join_requests', filter: 'trip_id=eq.' + selectedId }, () => loadJoinRequests())
    }
    channel.subscribe()
    const onFocus = () => refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      supabase.removeChannel(channel)
      window.removeEventListener('focus', onFocus)
    }
  }, [selectedId, paymentsReady, billsReady, requestsReady, loadDetail, loadTrips, loadJoinRequests])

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

  // the owner ends the trip (everyone sees the report) or opens it again
  async function endTrip(ended) {
    const { error } = await supabase
      .from('trips')
      .update({ ended_at: ended ? new Date().toISOString() : null })
      .eq('id', selectedId)
    if (error) {
      if (error.code === 'PGRST204' || error.code === '42703') return toast(T.warnEndOff, true)
      return fail(error)
    }
    await loadDetail(selectedId)
    toast(ended ? T.tTripEnded : T.tTripReopened)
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
    if (error) {
      fail(error)
      return null
    }
    if (newId) await saveExtras(newId, payload)
    let receiptOk = true
    if (newId && payload.receipt) receiptOk = await saveReceipt(newId, payload.receipt, null, T.errReceiptUpload)
    // a closed open bill: its photo is already uploaded, just point at it
    else if (newId && payload.receiptPath) await supabase.from('expenses').update({ receipt_path: payload.receiptPath }).eq('id', newId)
    await loadDetail(selectedId)
    if (receiptOk && !payload.quiet) toast(T.tItemAdded)
    return newId
  }

  // ---- open bills: scanned, saved without picks, friends tick their own items ----
  async function createBill({ scan, draft, jpeg }) {
    const { bill, fx } = scan
    const same = fx.from === fx.to
    const { data: billId, error } = await supabase.rpc('create_bill', {
      p_trip: selectedId,
      p_store: draft.store.trim() || bill.store_name || T.scanDefaultName,
      p_bill_date: /^\d{4}-\d{2}-\d{2}$/.test(bill.date || '') ? bill.date : null,
      p_currency: fx.from,
      p_rate: same ? 1 : parseFloat(draft.rate) || null,
      p_total: parseFloat(draft.total) || 0,
      p_icon: CATEGORY_ICON[bill.category] || CATEGORY_ICON.other,
      p_scan: { bill, fx },
      p_items: draft.items.map((it) => ({
        name: it.name,
        name_th: it.name_th,
        quantity: it.quantity,
        amount: Math.abs(parseFloat(it.amount) || 0),
        discount: !!it.discount,
        // "3 beers" is saved as 3 pieces, so friends only tick, never split
        pieces: it.discount ? 1 : it.pieces.length > 1 ? it.pieces.length : Number.isInteger(it.quantity) && it.quantity > 1 ? Math.min(it.quantity, MAX_PIECES) : 1
      }))
    })
    if (error) {
      fail(error)
      return false
    }
    if (jpeg) {
      const path = selectedId + '/receipts/bill-' + billId + '-' + crypto.randomUUID().slice(0, 8) + '.jpg'
      const up = await supabase.storage.from('slips').upload(path, jpeg, { contentType: 'image/jpeg', upsert: false })
      if (!up.error) {
        const { error: e2 } = await supabase.rpc('set_bill_receipt', { p_bill: billId, p_path: path })
        if (e2) removeSlipFile(path)
      }
    }
    await loadDetail(selectedId)
    toast(T.tBillSaved)
    return true
  }

  // optimistic: the tick shows at once, and is put back if the database refuses
  function patchBills(fn) {
    setDetail((d) => (d ? { ...d, bills: fn(d.bills || []) } : d))
  }
  async function setBillClaim(item, piece, memberId, on) {
    patchBills((bills) =>
      bills.map((b) => ({
        ...b,
        items: b.items.map((it) =>
          it.id !== item.id
            ? it
            : {
                ...it,
                claims: on
                  ? [...it.claims.filter((c) => !(c.piece === piece && c.member_id === memberId)), { item_id: it.id, piece, member_id: memberId, trip_id: it.trip_id }]
                  : it.claims.filter((c) => !(c.piece === piece && c.member_id === memberId))
              }
        )
      }))
    )
    const { error } = await supabase.rpc('set_bill_claim', { p_item: item.id, p_piece: piece, p_member: memberId, p_on: on })
    if (error) {
      fail(error)
      loadDetail(selectedId)
    }
  }
  async function setBillPieces(item, n) {
    patchBills((bills) =>
      bills.map((b) => ({
        ...b,
        items: b.items.map((it) => (it.id !== item.id ? it : { ...it, pieces: n, claims: it.claims.filter((c) => c.piece < n) }))
      }))
    )
    const { error } = await supabase.rpc('set_bill_item_pieces', { p_item: item.id, p_pieces: n })
    if (error) {
      fail(error)
      loadDetail(selectedId)
    }
  }
  async function deleteBill(bill) {
    const { error } = await supabase.from('bills').delete().eq('id', bill.id)
    if (error) return fail(error)
    removeSlipFile(bill.receipt_path)
    await loadDetail(selectedId)
    toast(T.tBillDeleted)
  }
  // whoever scanned the bill went through the scan journey with everyone's picks:
  // save the expense with the bill's photo, then the bill is done
  async function closeBill(payload, bill) {
    const newId = await addExpense({ ...payload, receiptPath: bill.receipt_path, quiet: true })
    if (!newId) return
    const { error } = await supabase.from('bills').delete().eq('id', bill.id)
    if (error) fail(error)
    await loadDetail(selectedId)
    toast(T.tBillClosed)
  }

  // join / leave an evenly split expense yourself
  async function setMyShare(expense, on) {
    const { error } = await supabase.rpc('set_my_share', { p_expense: expense.id, p_in: on })
    if (error) {
      if (error.code === 'PGRST202') return toast(T.warnBillsOff, true)
      return fail(error)
    }
    await loadDetail(selectedId)
    toast(on ? T.tJoinedItem : T.tLeftItem)
  }

  // The photo of a bill, kept in the private 'slips' bucket under <trip>/receipts/
  // (trip members only) and linked from expenses.receipt_path. Each upload gets a new
  // file name, so replacing a photo never overwrites one; the old file is removed after.
  // Returns false after a toast (failMsg) if it couldn't be kept.
  async function saveReceipt(expenseId, blob, oldPath, failMsg) {
    const path = selectedId + '/receipts/' + expenseId + '-' + crypto.randomUUID().slice(0, 8) + '.jpg'
    const up = await supabase.storage.from('slips').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
    if (up.error) {
      toast(failMsg, true)
      return false
    }
    const { error } = await supabase.from('expenses').update({ receipt_path: path }).eq('id', expenseId)
    if (error) {
      removeSlipFile(path)
      // PGRST204 / 42703: the receipt_path column isn't in the database yet (schema.sql not re-run)
      toast(error.code === 'PGRST204' || error.code === '42703' ? T.warnReceiptOff : failMsg, true)
      return false
    }
    if (oldPath) removeSlipFile(oldPath)
    return true
  }

  // add or replace the bill photo of an expense already saved (e.g. one scanned
  // before photos were kept), picked from the phone's album
  async function attachReceipt(expense, file) {
    let blob
    try {
      blob = (await toJpeg(file)).blob
    } catch {
      toast(T.errReceiptImage, true)
      return false
    }
    const ok = await saveReceipt(expense.id, blob, expense.receipt_path, T.errReceiptAttach)
    if (!ok) return false
    await loadDetail(selectedId)
    toast(expense.receipt_path ? T.tReceiptChanged : T.tReceiptAdded)
    return true
  }

  async function removeReceipt(expense) {
    const { error } = await supabase.from('expenses').update({ receipt_path: null }).eq('id', expense.id)
    if (error) {
      fail(error)
      return false
    }
    removeSlipFile(expense.receipt_path)
    await loadDetail(selectedId)
    toast(T.tReceiptRemoved)
    return true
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

  // "paid this card" (or undo) for a set of the viewer's own card expenses
  async function setCardPaid(ids, paid) {
    const { error } = await supabase.rpc('set_card_paid', { p_expenses: ids, p_paid: paid })
    if (error) {
      // PGRST202: the function isn't in the database yet (schema.sql not re-run)
      if (error.code === 'PGRST202') return toast(T.warnCardPaidOff, true)
      return fail(error)
    }
    await loadDetail(selectedId)
    toast(paid ? T.tCardPaid : T.tCardUnpaid)
  }

  // the viewer's own cards; each resolves to true when saved
  async function cardAction(run, msg) {
    try {
      await run()
    } catch (error) {
      fail(error)
      return false
    }
    if (msg) toast(msg)
    return true
  }
  const myCards = {
    cards: cardStore.cards,
    onAdd: (name) => cardAction(() => cardStore.add(name), T.tCardAdded(name)),
    onRemove: (name) => cardAction(() => cardStore.remove(name), T.tCardRemoved),
    onRename: async (from, to) => {
      const ok = await cardAction(() => cardStore.rename(from, to), T.tCardRenamed)
      await loadDetail(selectedId)
      return ok
    },
    onUsed: (name) => {
      if (!hasCard(cardStore.cards, name)) cardAction(() => cardStore.add(name))
    }
  }

  async function setMemberColor(memberId, color) {
    const { error } = await supabase.from('trip_members').update({ color }).eq('id', memberId)
    if (error) return fail(error)
    await loadDetail(selectedId)
  }

  async function deleteExpense(id) {
    const receipt = detail?.expenses.find((e) => e.id === id)?.receipt_path
    const { error } = await supabase.from('expenses').delete().eq('id', id)
    if (error) return fail(error)
    if (receipt) removeSlipFile(receipt)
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

  // one step of the trip-wide plan: a direct transfer (from -> to), or an offset
  // of circular debts (from/to null, no money). The database checks it adds up.
  async function recordSettlement({ from, to, amount, allocations, file, note }) {
    if (!allocations.length) return false
    let slipPath = null
    if (file) {
      slipPath = await uploadSlip(file)
      if (!slipPath) return false
    }
    const { error } = await supabase.rpc('record_settlement', {
      p_allocations: allocations,
      p_from: from || null,
      p_to: to || null,
      p_amount: amount || 0,
      p_slip_path: slipPath,
      p_note: note || null
    })
    if (error) {
      removeSlipFile(slipPath)
      // PGRST202: the function isn't in the database yet (schema.sql not re-run)
      if (error.code === 'PGRST202') toast(T.warnSettleOff, true)
      else fail(error)
      return false
    }
    await loadDetail(selectedId)
    toast(from ? T.tSettleSaved : T.tOffsetSaved)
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
  async function inviteUrl(memberId) {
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
      if (created.error) {
        fail(created.error)
        return null
      }
      token = created.data.token
    }
    return window.location.origin + '/join/' + token
  }

  async function copyInvite(memberId) {
    const url = await inviteUrl(memberId)
    if (!url) return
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

  const tripSwitcher = (
    <TripSwitcher
      trips={trips}
      selectedId={selectedId}
      userId={user.id}
      onSelect={select}
      onNew={() => setShowNewTrip(true)}
    />
  )

  return (
    <div className="app">
      <TopBar
        tab={tab}
        onTab={setTab}
        email={user.email}
        roleNote={detail ? (ownerView ? T.connOwner : T.connFriend) : T.tagline}
        onSignOut={() => signOut()}
      />

      <main className="main">
        {myRequests.length > 0 && (
          <ul className="wait-list">
            {myRequests.map((r) => (
              <li className="wait-card" key={r.id}>
                <span className="wait-dot" aria-hidden="true" />
                <span className="wait-text">
                  <strong>{T.waitTitle(r.trip_name || T.someTrip)}</strong>
                  <span>{T.waitHint}</span>
                </span>
                <button type="button" className="btn sm ghost" onClick={() => cancelMyRequest(r.id)}>
                  {T.waitCancel}
                </button>
              </li>
            ))}
          </ul>
        )}
        {!detail && !detailLoading && (
          <>
            <div className="empty">{tripsLoaded && trips.length === 0 ? T.noTripOwner : T.loading}</div>
            {tripsLoaded && (
              <button type="button" className="btn primary" onClick={() => setShowNewTrip(true)}>
                + {T.newTripBtn}
              </button>
            )}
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
            onEndTrip={endTrip}
            onAddMember={addMember}
            onRemoveMember={removeMember}
            onAddExpense={addExpense}
            bills={detail.bills || []}
            billsReady={!!detail.billsReady}
            onCreateBill={createBill}
            onBillClaim={setBillClaim}
            onBillPieces={setBillPieces}
            onDeleteBill={deleteBill}
            onCloseBill={closeBill}
            onSetMyShare={setMyShare}
            onUpdateExpense={updateExpense}
            onDeleteExpense={deleteExpense}
            onCardPaid={setCardPaid}
            onRecordPayments={recordPayments}
            onRecordSettlement={recordSettlement}
            onDeletePayment={deletePayment}
            onChangeSlip={changePaymentSlip}
            getSlipUrl={getSlipUrl}
            onAttachReceipt={attachReceipt}
            onRemoveReceipt={removeReceipt}
            paymentsReady={!!detail.paymentsReady}
            onCopyInvite={copyInvite}
            onInviteUrl={inviteUrl}
            joinRequests={requestsReady ? joinRequests : null}
            onApproveRequest={approveRequest}
            onRejectRequest={rejectRequest}
            onSetMemberColor={setMemberColor}
            onClaimMember={claimMember}
            memberEmails={memberEmails}
            myCards={myCards}
            tab={tab}
            onTab={setTab}
            tripSwitcher={tripSwitcher}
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
