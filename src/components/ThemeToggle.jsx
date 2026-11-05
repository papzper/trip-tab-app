import { T } from '../i18n'
import { useTheme } from '../theme'

const OPTIONS = [
  { key: 'light', icon: '☀', label: T.themeLight },
  { key: 'dark', icon: '☾', label: T.themeDark },
  { key: 'system', icon: '◐', label: T.themeAuto }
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
          onClick={() => choose(o.key)}
        >
          <span aria-hidden="true">{o.icon}</span>
          {o.label}
        </button>
      ))}
    </div>
  )
}
