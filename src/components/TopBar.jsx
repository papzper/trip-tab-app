import { useEffect, useRef, useState } from 'react'
import { T } from '../i18n'
import Spike from './Spike.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import { useSlide } from '../lib/useSlide'

// Line icons for the two destinations (the item-category emoji stay: they are the
// friends' own data, not interface icons).
function IconReceipt() {
  return (
    <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" />
      <path d="M8.5 8h7M8.5 12h7" />
    </svg>
  )
}
function IconPeople() {
  return (
    <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
      <path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.8c1.9.7 3 2.3 3 5.2" />
    </svg>
  )
}
function IconMap() {
  return (
    <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7z" />
      <path d="M9 4v13M15 7v13" />
    </svg>
  )
}

// Theme and sign-out live behind one account button so the bar stays quiet.
function AccountMenu({ email, roleNote, onSignOut }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const initial = (email || '?').trim().charAt(0).toUpperCase()
  return (
    <div className="acct" ref={ref}>
      <button
        type="button"
        className="acct-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={T.accountMenu}
        title={email}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="acct-initial" aria-hidden="true">
          {initial}
        </span>
        <svg className="acct-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="pin-menu acct-menu" role="menu">
          <div className="acct-head">
            <span className="acct-email">{email}</span>
            {roleNote && <span className="acct-role">{roleNote}</span>}
          </div>
          <div className="acct-theme">
            <span className="acct-label">{T.themeLabel}</span>
            <ThemeToggle />
          </div>
          <div className="menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="pin-menu-item"
            onClick={() => {
              setOpen(false)
              onSignOut()
            }}
          >
            {T.signOut}
          </button>
        </div>
      )}
    </div>
  )
}

export default function TopBar({ tab, onTab, email, roleNote, onSignOut }) {
  const navRef = useSlide('[aria-current="page"]', [tab])
  return (
    <header className="topbar">
      <div className="topbar-in">
        <div className="brand">
          <Spike size={18} />
          <h1>{T.brand}</h1>
        </div>
        <nav className="topnav slide" ref={navRef} aria-label={T.mainMenu}>
          <button className="topnav-i" aria-current={tab === 'expenses' ? 'page' : undefined} onClick={() => onTab('expenses')}>
            <IconReceipt />
            {T.tabExpenses}
          </button>
          <button className="topnav-i" aria-current={tab === 'plan' ? 'page' : undefined} onClick={() => onTab('plan')}>
            <IconMap />
            {T.tabPlan}
          </button>
          <button className="topnav-i" aria-current={tab === 'members' ? 'page' : undefined} onClick={() => onTab('members')}>
            <IconPeople />
            {T.tabMembers}
          </button>
        </nav>
        <div className="topbar-end">
          <AccountMenu email={email} roleNote={roleNote} onSignOut={onSignOut} />
        </div>
      </div>
    </header>
  )
}
