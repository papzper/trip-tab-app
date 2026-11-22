export const PIN_BUCKET = 'pin-files'
export const PIN_FILE_MAX = 10 * 1024 * 1024 // 10 MB, matches the bucket limit

export function isImage(mime) {
  return !!mime && mime.startsWith('image/')
}
export function isPdf(mime) {
  return mime === 'application/pdf'
}
export function isText(mime) {
  return !!mime && mime.startsWith('text/')
}
// what the web page can show inline, without the person downloading anything
export function canPreview(mime) {
  return isImage(mime) || isPdf(mime) || isText(mime)
}

export function fmtBytes(n) {
  if (!n && n !== 0) return ''
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB'
  return (n / (1024 * 1024)).toFixed(1) + ' MB'
}

export function extOf(name) {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name || '')
  return m ? '.' + m[1].toLowerCase() : ''
}
