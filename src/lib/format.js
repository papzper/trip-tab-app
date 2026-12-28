export const LOCALE = 'th-TH'

export function money(cents, currency) {
  const value = (cents || 0) / 100
  try {
    return new Intl.NumberFormat(LOCALE, {
      style: 'currency',
      currency: currency || 'THB',
      currencyDisplay: 'narrowSymbol'
    }).format(value)
  } catch {
    return value.toFixed(2) + ' ' + (currency || '')
  }
}

export function fmtDate(iso) {
  if (!iso) return ''
  const d = new Date(iso + 'T00:00:00')
  if (Number.isNaN(d.getTime())) return iso
  try {
    return d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })
  } catch {
    return iso
  }
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

export function toCents(input) {
  return Math.round(parseFloat(String(input || '0').replace(',', '.')) * 100) || 0
}

// "28 ธ.ค. 13:24"
export function fmtDateTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
