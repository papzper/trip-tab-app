import { useEffect } from 'react'
import { T } from '../i18n'

// A click on the dimmed area behind the dialog does nothing: it closes only from the ✕ button,
// a Cancel/Close button or Esc, so a stray tap never throws away what was typed or picked.
export default function Modal({ onClose, size, children }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  return (
    <div className="modal-backdrop">
      <div className={size === 'sm' ? 'modal-panel modal-sm' : size === 'lg' ? 'modal-panel modal-lg' : size === 'view' ? 'modal-panel modal-lg modal-view' : 'modal-panel'} role="dialog" aria-modal="true">
        <button type="button" className="modal-close" title={T.cancel} onClick={onClose}>
          ✕
        </button>
        {children}
      </div>
    </div>
  )
}
