import { T } from '../i18n'
import Spike from './Spike.jsx'
import ThemeToggle from './ThemeToggle.jsx'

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
function IconMap() {
  return (
    <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7z" />
      <path d="M9 4v13M15 7v13" />
    </svg>
  )
}

export default function TopBar({ tab, onTab, email, roleNote, onSignOut }) {
  return (
    <header className="topbar">
      <div className="topbar-in">
        <div className="brand">
          <Spike size={18} />
          <h1>{T.brand}</h1>
        </div>
        <nav className="topnav" aria-label={T.mainMenu}>
          <button className="topnav-i" aria-current={tab === 'expenses' ? 'page' : undefined} onClick={() => onTab('expenses')}>
            <IconReceipt />
            {T.tabExpenses}
          </button>
          <button className="topnav-i" aria-current={tab === 'plan' ? 'page' : undefined} onClick={() => onTab('plan')}>
            <IconMap />
            {T.tabPlan}
          </button>
        </nav>
        <div className="topbar-end">
          {roleNote && <span className="role-note">{roleNote}</span>}
          <ThemeToggle />
          <button className="btn ghost sm" onClick={onSignOut} title={email}>
            {T.signOut}
          </button>
        </div>
      </div>
    </header>
  )
}
