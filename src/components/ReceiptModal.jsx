import { useEffect, useState } from 'react'
import { T } from '../i18n'
import Modal from './Modal.jsx'

// The photo of a scanned bill, kept with its expense. Shown in the page through a
// short-lived link; on a phone it fills the screen like the itinerary's file viewer.
export default function ReceiptModal({ expense, getUrl, onClose }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    getUrl(expense.receipt_path).then((u) => {
      if (!live) return
      if (u) setUrl(u)
      else setFailed(true)
    })
    return () => {
      live = false
    }
  }, [expense.receipt_path, getUrl])

  const title = T.receiptTitle(expense.description)
  return (
    <Modal onClose={onClose} size="view">
      <div className="add-card files-card is-viewing">
        <h3>{title}</h3>
        <div className="file-view">
          {url && (
            <div className="file-view-bar">
              <span className="file-view-name" />
              <a className="btn sm" href={url} target="_blank" rel="noopener noreferrer">
                {T.pinFileOpenTab}
              </a>
            </div>
          )}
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
