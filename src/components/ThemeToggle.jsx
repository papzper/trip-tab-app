import { T } from '../i18n'
import { useTheme } from '../theme'

const ICONS = {
  light: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  dark: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  system: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4v16" />
    </>
  )
}
const OPTIONS = [
  { key: 'light', label: T.themeLight },
  { key: 'dark', label: T.themeDark },
  { key: 'system', label: T.themeAuto }
]

export default function ThemeToggle() {
  const [pref, choose] = useTheme()
  return (
    <div className="theme-toggle" role="radiogroup" aria-label={T.themeLabel}>
      {OPTIONS.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={pref === o.key}
          className="theme-opt"
          aria-label={o.label}
          onClick={() => choose(o.key)}
        >
          <svg className="theme-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {ICONS[o.key]}
          </svg>
          <span className="theme-lab">{o.label}</span>
        </button>
      ))}
    </div>
  )
}
