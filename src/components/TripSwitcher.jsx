import { useEffect, useState } from 'react'
import { T } from '../i18n'

// The trip's name doubles as the switcher: one button, a short menu of trips and
// "new trip". Replaces the row of trip chips that repeated the title.
export default function TripSwitcher({ trips, selectedId, userId, onSelect, onNew }) {
  const [open, setOpen] = useState(false)
  const current = trips.find((t) => t.id === selectedId)

  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <span className="trip-switch">
      <button
        type="button"
        className="trip-switch-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        title={T.selectTrip}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="trip-switch-name">{current ? current.name : T.selectTrip}</span>
        <svg className="trip-switch-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <>
          <div className="pop-backdrop" onClick={() => setOpen(false)} />
          <div className="pin-menu trip-menu" role="menu">
            <div className="pin-menu-label">{T.trips}</div>
            {trips.map((t) => (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={t.id === selectedId}
                className={'pin-menu-item' + (t.id === selectedId ? ' on' : '')}
                onClick={() => {
                  setOpen(false)
                  onSelect(t.id)
                }}
              >
                <span className="pin-menu-stack">
                  <span className="pin-menu-main">{t.name}</span>
                  <span className="pin-menu-sub">
                    {(t.owner_id === userId ? 'เจ้าของ' : 'เพื่อน') + ', ' + t.currency}
                  </span>
                </span>
              </button>
            ))}
            <div className="menu-sep" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="pin-menu-item"
              onClick={() => {
                setOpen(false)
                onNew()
              }}
            >
              + {T.newTripBtn}
            </button>
          </div>
        </>
      )}
    </span>
  )
}
