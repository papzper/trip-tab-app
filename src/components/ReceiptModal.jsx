import { useEffect, useRef, useState } from 'react'
import { T } from '../i18n'
import Modal from './Modal.jsx'

// The photo of a bill, kept with its expense. Shown in the page through a short-lived
// link; on a phone it fills the screen like the itinerary's file viewer.
// canManage (the payer or the trip owner): change the photo or remove it.
export default function ReceiptModal({ expense, getUrl, canManage, onReplace, onRemove, onClose }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const pickRef = useRef(null)

  useEffect(() => {
    let live = true
    setUrl(null)
    setFailed(false)
    getUrl(expense.receipt_path).then((u) => {
      if (!live) return
      if (u) setUrl(u)
      else setFailed(true)
    })
    return () => {
      live = false
    }
  }, [expense.receipt_path, getUrl])

  async function picked(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    await onReplace(file)
    setBusy(false)
  }

  async function remove() {
    if (!window.confirm(T.confirmReceiptRemove)) return
    setBusy(true)
    await onRemove()
    setBusy(false)
  }

  const title = T.receiptTitle(expense.description)
  return (
    <Modal onClose={onClose} size="view">
      <div className="add-card files-card is-viewing">
        <h3>{title}</h3>
        <div className="file-view">
          <div className="file-view-bar">
            {canManage && (
              <>
                <input ref={pickRef} type="file" accept="image/*" hidden onChange={picked} />
                <button type="button" className="btn sm" disabled={busy} onClick={() => pickRef.current?.click()}>
                  {busy ? T.receiptSaving : T.receiptReplace}
                </button>
                <button type="button" className="btn sm ghost" disabled={busy} onClick={remove}>
                  {T.receiptRemove}
                </button>
              </>
            )}
            <span className="file-view-name" />
            {url && (
              <a className="btn sm" href={url} target="_blank" rel="noopener noreferrer">
                {T.pinFileOpenTab}
              </a>
            )}
          </div>
          <div className="file-stage">
            {failed ? (
              <div className="file-msg">{T.receiptLoadFail}</div>
            ) : !url ? (
              <div className="file-msg">{T.pinFileLoading}</div>
            ) : (
              <img src={url} alt={title} onError={() => setFailed(true)} />
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
