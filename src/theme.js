import { useCallback, useEffect, useState } from 'react'

const KEY = 'tripTab.theme'
const query = () => window.matchMedia('(prefers-color-scheme: dark)')

// 'light' | 'dark' | 'system' (no stored value)
export function getThemePref() {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

export function applyTheme(pref) {
  const dark = pref === 'dark' || (pref === 'system' && query().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#080808' : '#f2f2f2')
}

export function useTheme() {
  const [pref, setPref] = useState(getThemePref)

  useEffect(() => {
    applyTheme(pref)
    if (pref !== 'system') return
    const m = query()
    const onChange = () => applyTheme('system')
    m.addEventListener('change', onChange)
    return () => m.removeEventListener('change', onChange)
  }, [pref])

  const choose = useCallback((next) => {
    try {
      if (next === 'system') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, next)
    } catch {
      /* private mode etc. -- the choice just won't persist */
    }
    setPref(next)
  }, [])

  return [pref, choose]
}
