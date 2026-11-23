// avatar letter: skip Thai leading vowels (เ แ โ ใ ไ) so "เซฟ" shows ซ, not a lone เ
export function initialOf(name) {
  const chars = Array.from((name || '?').trim())
  const first = chars.find((ch) => !'เแโใไ'.includes(ch)) || chars[0] || '?'
  return first.toUpperCase()
}
