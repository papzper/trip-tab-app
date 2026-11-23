import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { loadGoogleMaps, mapsConfigured, pinIcon } from '../googleMapsClient'
import { useToast } from './Toasts.jsx'
import { T } from '../i18n'
import { fmtDate, todayISO } from '../lib/format'
import { PALETTE, autoColorMap } from '../lib/palette'
import { compressImage } from '../lib/payments'
import { PIN_BUCKET, PIN_FILE_MAX, TITLE_MAX, extOf, fileLabel, isImage } from '../lib/pinFiles'
import PinFilesModal from './PinFilesModal.jsx'

const FILE_CHIPS = 3 // file names shown on a place; the rest are behind "อีก N ไฟล์"
const THAILAND_CENTER = { lat: 13.7563, lng: 100.5018 }
// Postgres raw code for an undefined table, or PostgREST's own
// "not in schema cache" code -- either means schema.sql hasn't been (re)run yet.
function isMissingTable(error) {
  return error && (error.code === '42P01' || error.code === 'PGRST205')
}

// Line icons for the three pin categories (interface icons, drawn rather than emoji).
function CatIcon({ children }) {
  return (
    <svg className="cat-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}
function TourIcon() {
  return (
    <svg className="tour-ic" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" />
    </svg>
  )
}
const SightIcon = () => (
  <CatIcon>
    <path d="M12 21s-6-5.4-6-10a6 6 0 0 1 12 0c0 4.6-6 10-6 10z" />
    <circle cx="12" cy="11" r="2.2" />
  </CatIcon>
)
const StayIcon = () => (
  <CatIcon>
    <path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5" />
    <circle cx="7" cy="11" r="1.6" />
  </CatIcon>
)
const TransportIcon = () => (
  <CatIcon>
    <path d="M5 16V11l1.8-4.5A2 2 0 0 1 8.7 5h6.6a2 2 0 0 1 1.9 1.5L19 11v5M3 16h18M7 19v-3M17 19v-3" />
    <circle cx="8" cy="13" r="0.8" />
    <circle cx="16" cy="13" r="0.8" />
  </CatIcon>
)
const PIN_CATEGORIES = [
  { key: 'sight', Icon: SightIcon, label: T.categorySight },
  { key: 'stay', Icon: StayIcon, label: T.categoryStay },
  { key: 'transport', Icon: TransportIcon, label: T.categoryTransport }
]
function categoryOf(key) {
  return PIN_CATEGORIES.find((c) => c.key === key) || null
}
function mapsNavUrl(pin) {
  return 'https://www.google.com/maps/dir/?api=1&destination=' + pin.lat + ',' + pin.lng
}

export default function Itinerary({ tripId }) {
  const toast = useToast()

  const [days, setDays] = useState([])
  const [pins, setPins] = useState([])
  const [pinFiles, setPinFiles] = useState([])
  const [filesOpenId, setFilesOpenId] = useState(null) // file to show straight away when the dialog opens
  const [filesReady, setFilesReady] = useState(false) // false until schema.sql has created pin_files
  const [filesPinId, setFilesPinId] = useState(null)
  const [filesBusy, setFilesBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [setupMissing, setSetupMissing] = useState(false)
  const [mapReady, setMapReady] = useState(false)
  const [activeDayId, setActiveDayId] = useState(null)
  const [showAllDays, setShowAllDays] = useState(false)
  const [addMode, setAddMode] = useState(false)
  const [newDate, setNewDate] = useState(todayISO())
  const [newLabel, setNewLabel] = useState('')
  const [editingDayId, setEditingDayId] = useState(null)
  const [dayFormOpen, setDayFormOpen] = useState(false)
  const [dayMenuFor, setDayMenuFor] = useState(null)
  const stripRef = useRef(null)
  const [pinMenuFor, setPinMenuFor] = useState(null)
  const [categoryPickerFor, setCategoryPickerFor] = useState(null)

  const mapElRef = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef([])
  const polylinesRef = useRef([])
  const markerByPinRef = useRef(new Map())
  const infoWindowRef = useRef(null)
  const searchBoxRef = useRef(null)
  const autocompleteRef = useRef(null)
  const activeDayRef = useRef(null)
  const addModeRef = useRef(false)

  useEffect(() => {
    activeDayRef.current = activeDayId
  }, [activeDayId])
  useEffect(() => {
    addModeRef.current = addMode
  }, [addMode])
  useEffect(() => {
    if (editingDayId && !days.some((d) => d.id === editingDayId)) {
      setEditingDayId(null)
      setNewLabel('')
      setNewDate(todayISO())
    }
  }, [days, editingDayId])
  useEffect(() => {
    if (!pinMenuFor) return
    const onKey = (e) => {
      if (e.key === 'Escape') setPinMenuFor(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pinMenuFor])
  useEffect(() => {
    if (!categoryPickerFor) return
    const onKey = (e) => {
      if (e.key === 'Escape') setCategoryPickerFor(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [categoryPickerFor])

  const dayColors = useMemo(() => autoColorMap(days), [days])
  const colorOfDay = useCallback((id) => dayColors[id] || PALETTE[0], [dayColors])

  const pinsByDay = useMemo(() => {
    const map = {}
    for (const p of pins) {
      ;(map[p.day_id] ||= []).push(p)
    }
    for (const id in map) map[id].sort((a, b) => a.sort_order - b.sort_order)
    return map
  }, [pins])

  const addPin = useCallback(
    async (dayId, name, lat, lng, note, category, isTour) => {
      const dayPins = pinsByDay[dayId] || []
      const nextOrder = dayPins.length ? dayPins[dayPins.length - 1].sort_order + 1 : 0
      const { data: userRes } = await supabase.auth.getUser()
      const { error } = await supabase.from('trip_pins').insert({
        trip_id: tripId,
        day_id: dayId,
        name,
        note: note || null,
        lat,
        lng,
        sort_order: nextOrder,
        category: category || null,
        ...(isTour ? { is_tour: true } : {}),
        created_by: userRes?.user?.id || null
      })
      if (error) {
        toast(error.message, true)
        return
      }
      toast(T.tPinAdded(name))
    },
    [pinsByDay, tripId, toast]
  )
  // The map-click and search listeners below are attached once (guarded by
  // mapRef.current / autocompleteRef.current so they don't get re-bound on
  // every render) and would otherwise close over the addPin from that first
  // render forever -- a stale pinsByDay snapshot, so every pin added later
  // recomputes the same nextOrder and collides on sort_order. Route through a
  // ref so they always call the current addPin.
  const addPinRef = useRef(addPin)
  useEffect(() => {
    addPinRef.current = addPin
  }, [addPin])

  // ---- load + realtime -----------------------------------------------------
  const load = useCallback(async () => {
    const [dRes, pRes] = await Promise.all([
      supabase.from('trip_days').select('*').eq('trip_id', tripId).order('day_date', { ascending: true }),
      supabase.from('trip_pins').select('*').eq('trip_id', tripId).order('sort_order', { ascending: true })
    ])
    if (isMissingTable(dRes.error) || isMissingTable(pRes.error)) {
      setSetupMissing(true)
      setReady(true)
      return
    }
    setSetupMissing(false)
    const fRes = await supabase.from('pin_files').select('*').eq('trip_id', tripId).order('created_at', { ascending: true })
    if (fRes.error) {
      setFilesReady(false)
      setPinFiles([])
    } else {
      setFilesReady(true)
      setPinFiles(fRes.data || [])
    }
    const nextDays = dRes.data || []
    setDays(nextDays)
    setPins(pRes.data || [])
    setActiveDayId((cur) => (cur && nextDays.some((d) => d.id === cur) ? cur : nextDays[0]?.id || null))
    setReady(true)
  }, [tripId])

  useEffect(() => {
    if (!mapsConfigured) return
    setReady(false)
    load()
    const channel = supabase
      .channel('itin-' + tripId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_days', filter: 'trip_id=eq.' + tripId }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_pins', filter: 'trip_id=eq.' + tripId }, load)
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [tripId, load])

  useEffect(() => {
    if (!mapsConfigured || !filesReady) return
    const channel = supabase
      .channel('itin-files-' + tripId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pin_files', filter: 'trip_id=eq.' + tripId }, load)
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [tripId, filesReady, load])

  // soft fade only on the side(s) where the day strip still has more to scroll
  const updateStripFade = useCallback(() => {
    const el = stripRef.current
    if (!el) return
    const more = (cond) => (cond ? '28px' : '0px')
    el.style.setProperty('--fade-l', more(el.scrollLeft > 4))
    el.style.setProperty('--fade-r', more(el.scrollLeft + el.clientWidth < el.scrollWidth - 4))
  }, [])
  useEffect(() => {
    const el = stripRef.current
    if (!el) return
    updateStripFade()
    // keep the selected day in view as days are added or selected
    el.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    el.addEventListener('scroll', updateStripFade, { passive: true })
    window.addEventListener('resize', updateStripFade)
    return () => {
      el.removeEventListener('scroll', updateStripFade)
      window.removeEventListener('resize', updateStripFade)
    }
  }, [days, activeDayId, ready, updateStripFade])

  // ---- map init --------------------------------------------------------
  useEffect(() => {
    if (!mapsConfigured || !mapElRef.current || mapRef.current) return
    let cancelled = false
    loadGoogleMaps()
      .then(() => {
        if (cancelled || !mapElRef.current || mapRef.current) return
        const map = new google.maps.Map(mapElRef.current, {
          center: THAILAND_CENTER,
          zoom: 6,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false
        })
        map.addListener('click', (e) => {
          if (!addModeRef.current) return
          const dayId = activeDayRef.current
          if (!dayId) {
            toast(T.selectDayFirst, true)
            return
          }
          const name = window.prompt(T.pinNamePrompt)
          if (name && name.trim()) addPinRef.current(dayId, name.trim(), e.latLng.lat(), e.latLng.lng())
        })
        mapRef.current = map
        setMapReady(true)
      })
      .catch((err) => toast(err.message, true))
    return () => {
      cancelled = true
    }
  }, [toast])

  // ---- search box (PlaceAutocompleteElement -- the legacy Autocomplete
  // widget isn't available to Google Cloud projects created after March 2025) --
  useEffect(() => {
    if (!mapReady || !searchBoxRef.current || autocompleteRef.current) return
    const el = new google.maps.places.PlaceAutocompleteElement()
    el.setAttribute('placeholder', T.searchPlacePh)
    searchBoxRef.current.appendChild(el)
    autocompleteRef.current = el
    el.addEventListener('gmp-select', async ({ placePrediction }) => {
      const place = placePrediction.toPlace()
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] })
      if (!place.location) return
      if (!activeDayRef.current) {
        toast(T.selectDayFirst, true)
        return
      }
      const lat = place.location.lat()
      const lng = place.location.lng()
      addPinRef.current(activeDayRef.current, place.displayName || place.formattedAddress, lat, lng, place.formattedAddress)
      el.value = ''
      mapRef.current.panTo({ lat, lng })
      mapRef.current.setZoom(15)
    })
  }, [mapReady, toast])

  // ---- render markers ----------------------------------------------------
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    markersRef.current.forEach((m) => m.setMap(null))
    markersRef.current = []
    polylinesRef.current.forEach((p) => p.setMap(null))
    polylinesRef.current = []
    markerByPinRef.current.clear()

    const dayIds = showAllDays ? days.map((d) => d.id) : activeDayId ? [activeDayId] : []
    const bounds = new google.maps.LatLngBounds()
    let count = 0

    dayIds.forEach((dayId) => {
      const dayPins = pinsByDay[dayId] || []
      const color = colorOfDay(dayId)
      const path = dayPins.map((p) => ({ lat: p.lat, lng: p.lng }))
      path.forEach((pos) => bounds.extend(pos))
      count += path.length
      if (path.length > 1) {
        const line = new google.maps.Polyline({
          path,
          map,
          strokeOpacity: 0,
          icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.7, strokeColor: color, scale: 3 }, offset: '0', repeat: '10px' }]
        })
        polylinesRef.current.push(line)
      }
      dayPins.forEach((p, i) => {
        const marker = new google.maps.Marker({
          position: { lat: p.lat, lng: p.lng },
          map,
          icon: pinIcon(color, i + 1, { tour: !!p.is_tour }),
          title: p.name
        })
        marker.addListener('click', () => {
          if (!infoWindowRef.current) infoWindowRef.current = new google.maps.InfoWindow()
          infoWindowRef.current.setContent(
            `<strong>${escapeHtml(p.name)}</strong>${p.is_tour ? '<br>★ ' + escapeHtml(T.tourInfo) : ''}${p.note ? '<br>' + escapeHtml(p.note) : ''}`
          )
          infoWindowRef.current.open({ map, anchor: marker })
        })
        markersRef.current.push(marker)
        markerByPinRef.current.set(p.id, marker)
      })
    })

    if (count === 1) {
      map.setCenter(bounds.getCenter())
      map.setZoom(15)
    } else if (count > 1) {
      map.fitBounds(bounds, 32)
    }
  }, [days, pinsByDay, activeDayId, showAllDays, colorOfDay, mapReady])

  useEffect(() => {
    const map = mapRef.current
    if (map) map.setOptions({ draggableCursor: addMode ? 'crosshair' : null })
  }, [addMode, mapReady])

  // ---- day actions --------------------------------------------------------
  function startEditDay(day) {
    setDayMenuFor(null)
    setDayFormOpen(true)
    setEditingDayId(day.id)
    setNewDate(day.day_date)
    setNewLabel(day.label || '')
  }

  function cancelEditDay() {
    setDayFormOpen(false)
    setEditingDayId(null)
    setNewLabel('')
    setNewDate(todayISO())
  }

  async function submitDayForm(e) {
    e.preventDefault()
    if (!newDate) return

    if (editingDayId) {
      const { error } = await supabase
        .from('trip_days')
        .update({ day_date: newDate, label: newLabel.trim() || null })
        .eq('id', editingDayId)
      if (error) {
        toast(error.code === '23505' ? T.dupDayDate : error.message, true)
        return
      }
      cancelEditDay()
      toast(T.tDayUpdated)
      return
    }

    const { data, error } = await supabase
      .from('trip_days')
      .insert({ trip_id: tripId, day_date: newDate, label: newLabel.trim() || null })
      .select('id')
      .single()
    if (error) {
      toast(error.code === '23505' ? T.dupDayDate : error.message, true)
      return
    }
    setNewLabel('')
    setDayFormOpen(false)
    setActiveDayId(data.id)
    toast(T.tDayAdded)
  }

  async function deleteDay(day) {
    const label = day.label || fmtDate(day.day_date)
    if (!window.confirm(T.confirmDelDay(label))) return
    const { error } = await supabase.from('trip_days').delete().eq('id', day.id)
    if (error) return toast(error.message, true)
    toast(T.tDayDeleted)
  }

  // ---- pin files ---------------------------------------------------------
  const filesByPin = useMemo(() => {
    const map = {}
    pinFiles.forEach((f) => (map[f.pin_id] = [...(map[f.pin_id] || []), f]))
    return map
  }, [pinFiles])

  async function attachFiles(pin, list) {
    setFilesBusy(true)
    let added = 0
    for (const { file, title } of list) {
      if (file.size > PIN_FILE_MAX) {
        toast(T.errFileTooBig(file.name), true)
        continue
      }
      const body = isImage(file.type) ? await compressImage(file, 2400, 0.86) : file
      const mime = body.type || file.type || 'application/octet-stream'
      const path = tripId + '/' + pin.id + '/' + crypto.randomUUID() + extOf(file.name)
      const up = await supabase.storage.from(PIN_BUCKET).upload(path, body, { contentType: mime, upsert: false })
      if (up.error) {
        toast(T.errFileUpload, true)
        continue
      }
      const { error } = await supabase.from('pin_files').insert({
        trip_id: tripId,
        pin_id: pin.id,
        path,
        name: file.name,
        title: (title || '').trim().slice(0, TITLE_MAX) || null,
        mime,
        size_bytes: body.size
      })
      if (error) {
        supabase.storage.from(PIN_BUCKET).remove([path]).catch(() => {})
        toast(/title/i.test(error.message) ? T.warnFileTitleOff : error.message, true)
        continue
      }
      added += 1
    }
    setFilesBusy(false)
    if (added) {
      toast(T.tFilesAdded(added))
      await load()
    }
  }

  async function renameFile(file, title) {
    const next = (title || '').trim().slice(0, TITLE_MAX) || null
    if (next === (file.title || null)) return true
    const { error } = await supabase.from('pin_files').update({ title: next }).eq('id', file.id)
    if (error) {
      toast(/title/i.test(error.message) ? T.warnFileTitleOff : error.message, true)
      return false
    }
    toast(T.tFileRenamed)
    await load()
    return true
  }

  async function deleteFile(file) {
    const { error } = await supabase.from('pin_files').delete().eq('id', file.id)
    if (error) return toast(error.message, true)
    supabase.storage.from(PIN_BUCKET).remove([file.path]).catch(() => {})
    toast(T.tFileDeleted)
    await load()
  }

  // a short-lived link: the file is shown in the page, nothing is downloaded to the device
  const getFileUrl = useCallback(async (file) => {
    const { data, error } = await supabase.storage.from(PIN_BUCKET).createSignedUrl(file.path, 3600)
    return error ? null : data.signedUrl
  }, [])

  function openFiles(pin, fileId = null) {
    setPinMenuFor(null)
    if (!filesReady) return toast(T.warnFilesOff, true)
    setFilesOpenId(fileId)
    setFilesPinId(pin.id)
  }

  // ---- pin actions --------------------------------------------------------
  async function deletePin(pin) {
    if (!window.confirm(T.confirmDelPin(pin.name))) return
    const files = filesByPin[pin.id] || []
    const { error } = await supabase.from('trip_pins').delete().eq('id', pin.id)
    if (error) return toast(error.message, true)
    if (files.length) supabase.storage.from(PIN_BUCKET).remove(files.map((f) => f.path)).catch(() => {})
    toast(T.tPinDeleted)
  }

  async function renamePin(pin) {
    const name = window.prompt(T.pinNamePrompt, pin.name)
    if (!name || !name.trim() || name.trim() === pin.name) return
    const { error } = await supabase.from('trip_pins').update({ name: name.trim() }).eq('id', pin.id)
    if (error) return toast(error.message, true)
    toast(T.tPinRenamed)
  }

  async function duplicatePin(pin) {
    await addPin(pin.day_id, pin.name, pin.lat, pin.lng, pin.note, pin.category, pin.is_tour)
  }

  async function setPinTour(pin, isTour) {
    const { error } = await supabase.from('trip_pins').update({ is_tour: isTour }).eq('id', pin.id)
    if (error) {
      // the column is added by schema.sql; say so instead of showing a raw database error
      toast(/is_tour|schema cache/i.test(error.message) ? T.warnTourOff : error.message, true)
      return
    }
    toast(isTour ? T.tTourMarked : T.tTourUnmarked)
  }

  async function setPinCategory(pin, category) {
    const { error } = await supabase.from('trip_pins').update({ category }).eq('id', pin.id)
    if (error) toast(error.message, true)
  }

  async function movePin(pin, dir) {
    const list = pinsByDay[pin.day_id] || []
    const idx = list.findIndex((p) => p.id === pin.id)
    const swapIdx = idx + dir
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return
    const other = list[swapIdx]
    const [a, b] = [
      { id: pin.id, sort_order: other.sort_order },
      { id: other.id, sort_order: pin.sort_order }
    ]
    const [r1, r2] = await Promise.all([
      supabase.from('trip_pins').update({ sort_order: a.sort_order }).eq('id', a.id),
      supabase.from('trip_pins').update({ sort_order: b.sort_order }).eq('id', b.id)
    ])
    if (r1.error || r2.error) toast((r1.error || r2.error).message, true)
  }

  function focusPin(pin) {
    const map = mapRef.current
    const marker = markerByPinRef.current.get(pin.id)
    if (!map || !marker) return
    map.panTo(marker.getPosition())
    if (map.getZoom() < 14) map.setZoom(14)
    google.maps.event.trigger(marker, 'click')
  }

  const activeDayPins = activeDayId ? pinsByDay[activeDayId] || [] : []

  if (!mapsConfigured) {
    return <div className="empty plan-setup">{T.mapsKeyMissing}</div>
  }
  if (ready && setupMissing) {
    return <div className="empty plan-setup">{T.planSetupMissing}</div>
  }

  return (
    <div className={ready ? 'itin' : 'itin is-loading'}>
      <div className="itin-days">
        <div className="day-row">
          <div className="day-strip" ref={stripRef} role="tablist" aria-label={T.tabPlan}>
            {days.map((d) => (
              <button
                key={d.id}
                type="button"
                role="tab"
                className={'day-chip' + (d.id === editingDayId ? ' is-editing' : '')}
                style={{ '--c': colorOfDay(d.id) }}
                aria-selected={d.id === activeDayId}
                onClick={() => setActiveDayId(d.id)}
              >
                <span className="dot" />
                <span className="day-chip-text">
                  <span className="date">{fmtDate(d.day_date)}</span>
                  {d.label && <span className="label">{d.label}</span>}
                </span>
                {(pinsByDay[d.id] || []).some((x) => x.is_tour) && (
                  <span className="tour-mark" title={T.tourTagTitle}>
                    <TourIcon />
                  </span>
                )}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn sm day-add"
            aria-expanded={dayFormOpen && !editingDayId}
            onClick={() => {
              setEditingDayId(null)
              setNewLabel('')
              setNewDate(todayISO())
              setDayFormOpen((o) => !o || !!editingDayId)
            }}
          >
            + {T.addDay}
          </button>
          {activeDayId && (
            <span className="pin-menu-wrap">
              <button
                type="button"
                className="btn sm ghost"
                title={T.pinMoreOptions}
                aria-label={T.pinMoreOptions}
                aria-haspopup="menu"
                aria-expanded={dayMenuFor === activeDayId}
                onClick={() => setDayMenuFor(dayMenuFor === activeDayId ? null : activeDayId)}
              >
                ⋯
              </button>
              {dayMenuFor === activeDayId && (
                <>
                  <div className="pop-backdrop" onClick={() => setDayMenuFor(null)} />
                  <div className="pin-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="pin-menu-item"
                      onClick={() => startEditDay(days.find((d) => d.id === activeDayId))}
                    >
                      {T.editDay}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="pin-menu-item danger"
                      onClick={() => {
                        setDayMenuFor(null)
                        deleteDay(days.find((d) => d.id === activeDayId))
                      }}
                    >
                      {T.delDay}
                    </button>
                  </div>
                </>
              )}
            </span>
          )}
        </div>

        {(dayFormOpen || days.length === 0) && (
          <form className="add-day" onSubmit={submitDayForm}>
            <input
              className="in"
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              aria-label={T.editDay}
              required
            />
            <input
              className="in"
              placeholder={T.dayLabelPh}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
            />
            <div className="add-day-btns">
              <button className="btn sm primary" type="submit">
                {editingDayId ? T.saveDayChanges : T.addDay}
              </button>
              {(dayFormOpen || editingDayId) && (
                <button type="button" className="btn sm ghost" onClick={cancelEditDay}>
                  {T.cancel}
                </button>
              )}
            </div>
          </form>
        )}
        <p className="plan-intro">{days.length === 0 ? T.noDays : T.planIntro}</p>
      </div>

      <div className="itin-layout">
        <div className="itin-map-wrap">
          <div className="itin-map" ref={mapElRef} />
          <div className="map-toolbar">
            <button
              type="button"
              className={'btn sm' + (addMode ? ' primary' : '')}
              onClick={() => setAddMode((v) => !v)}
            >
              {addMode ? T.cancelAddPin : T.addPinMode}
            </button>
            <label className="check">
              <input type="checkbox" checked={showAllDays} onChange={(e) => setShowAllDays(e.target.checked)} />
              {T.showAllDays}
            </label>
          </div>
          {addMode && <div className="map-hint">{T.clickToAddPin}</div>}
        </div>

        <div className="itin-side">
          <div className="search-box" ref={searchBoxRef} />

          {activeDayPins.some((x) => x.is_tour) && (
            <div className="tour-summary">
              <TourIcon />
              {T.tourCount(activeDayPins.filter((x) => x.is_tour).length)}
            </div>
          )}
          <div className="pin-list">
            {activeDayPins.length === 0 && <div className="note-empty">{T.noPinsForDay}</div>}
            {activeDayPins.map((p, i) => (
              <div className={'pin-row' + (p.is_tour ? ' is-tour' : '')} key={p.id} style={{ '--c': colorOfDay(p.day_id) }}>
                <span className="pin-num">{i + 1}</span>
                <span className="pin-cat-wrap">
                  <button
                    type="button"
                    className={'pin-cat-btn' + (p.category ? ' is-set' : '')}
                    title={categoryOf(p.category)?.label || T.pinCategory}
                    aria-haspopup="true"
                    aria-expanded={categoryPickerFor === p.id}
                    onClick={() => setCategoryPickerFor(categoryPickerFor === p.id ? null : p.id)}
                  >
                    {(() => {
                      const cat = categoryOf(p.category)
                      return cat ? <cat.Icon /> : '+'
                    })()}
                  </button>
                  {categoryPickerFor === p.id && (
                    <>
                      <div className="pop-backdrop" onClick={() => setCategoryPickerFor(null)} />
                      <div className="pin-menu pin-cat-pop" role="menu">
                        {PIN_CATEGORIES.map((c) => (
                          <button
                            key={c.key}
                            type="button"
                            role="menuitemradio"
                            aria-checked={p.category === c.key}
                            className={'pin-menu-item' + (p.category === c.key ? ' on' : '')}
                            onClick={() => {
                              setCategoryPickerFor(null)
                              setPinCategory(p, c.key)
                            }}
                          >
                            <c.Icon /> {c.label}
                          </button>
                        ))}
                        {p.category && (
                          <button
                            type="button"
                            role="menuitem"
                            className="pin-menu-item"
                            onClick={() => {
                              setCategoryPickerFor(null)
                              setPinCategory(p, null)
                            }}
                          >
                            {T.categoryNone}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </span>
                <div className="pin-body">
                  <button type="button" className="pin-main" onClick={() => focusPin(p)}>
                    <span className="pin-name">{p.name}</span>
                    {p.note && <span className="pin-note">{p.note}</span>}
                  </button>
                  {(p.is_tour || (filesByPin[p.id] || []).length > 0) && (
                    <div className="pin-tags">
                      {p.is_tour && (
                        <span className="tour-tag" title={T.tourTagTitle}>
                          <TourIcon />
                          {T.tourTag}
                        </span>
                      )}
                      {(filesByPin[p.id] || []).slice(0, FILE_CHIPS).map((f) => (
                        <button
                          type="button"
                          className="pin-files-chip"
                          key={f.id}
                          title={fileLabel(f)}
                          onClick={() => openFiles(p, f.id)}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M21 12.5 12.7 20.8a5.5 5.5 0 0 1-7.8-7.8l9-9a3.7 3.7 0 0 1 5.2 5.2l-9 9a1.8 1.8 0 0 1-2.6-2.6l8.2-8.2" />
                          </svg>
                          <span className="chip-name">{fileLabel(f)}</span>
                        </button>
                      ))}
                      {(filesByPin[p.id] || []).length > FILE_CHIPS && (
                        <button type="button" className="pin-files-chip more" onClick={() => openFiles(p)}>
                          {T.pinFileMore(filesByPin[p.id].length - FILE_CHIPS)}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="pin-act">
                  <button type="button" className="btn sm ghost" title={T.moveUp} disabled={i === 0} onClick={() => movePin(p, -1)}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn sm ghost"
                    title={T.moveDown}
                    disabled={i === activeDayPins.length - 1}
                    onClick={() => movePin(p, 1)}
                  >
                    ↓
                  </button>
                  <span className="pin-menu-wrap">
                    <button
                      type="button"
                      className="btn sm ghost"
                      title={T.pinMoreOptions}
                      aria-haspopup="true"
                      aria-expanded={pinMenuFor === p.id}
                      onClick={() => setPinMenuFor(pinMenuFor === p.id ? null : p.id)}
                    >
                      ⋮
                    </button>
                    {pinMenuFor === p.id && (
                      <>
                        <div className="pop-backdrop" onClick={() => setPinMenuFor(null)} />
                        <div className="pin-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            className="pin-menu-item"
                            onClick={() => {
                              setPinMenuFor(null)
                              renamePin(p)
                            }}
                          >
                            ✎ {T.renamePin}
                          </button>
                          <button
                            type="button"
                            role="menuitemcheckbox"
                            aria-checked={!!p.is_tour}
                            className="pin-menu-item"
                            onClick={() => {
                              setPinMenuFor(null)
                              setPinTour(p, !p.is_tour)
                            }}
                          >
                            {p.is_tour ? T.tourUnmark : T.tourMark}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className="pin-menu-item"
                            onClick={() => openFiles(p)}
                          >
                            {T.pinFilesMenu}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className="pin-menu-item"
                            onClick={() => {
                              setPinMenuFor(null)
                              duplicatePin(p)
                            }}
                          >
                            ⧉ {T.duplicatePin}
                          </button>
                          <a
                            role="menuitem"
                            className="pin-menu-item"
                            href={mapsNavUrl(p)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => setPinMenuFor(null)}
                          >
                            {T.navigatePin}
                          </a>
                          <button
                            type="button"
                            role="menuitem"
                            className="pin-menu-item danger"
                            onClick={() => {
                              setPinMenuFor(null)
                              deletePin(p)
                            }}
                          >
                            ✕ {T.deletePin}
                          </button>
                        </div>
                      </>
                    )}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {filesPinId && pins.find((x) => x.id === filesPinId) && (
        <PinFilesModal
          pin={pins.find((x) => x.id === filesPinId)}
          files={filesByPin[filesPinId] || []}
          busy={filesBusy}
          openId={filesOpenId}
          onAttach={(list) => attachFiles(pins.find((x) => x.id === filesPinId), list)}
          onRename={renameFile}
          onDelete={deleteFile}
          getUrl={getFileUrl}
          onClose={() => {
            setFilesPinId(null)
            setFilesOpenId(null)
          }}
        />
      )}
    </div>
  )
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
