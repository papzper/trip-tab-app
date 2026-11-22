import { useEffect } from 'react'
import { T } from '../i18n'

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
    <div className="modal-backdrop" onClick={onClose}>
      <div className={size === 'sm' ? 'modal-panel modal-sm' : size === 'lg' ? 'modal-panel modal-lg' : 'modal-panel'} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close" title={T.cancel} onClick={onClose}>
          ✕
        </button>
        {children}
      </div>
    </div>
  )
}
