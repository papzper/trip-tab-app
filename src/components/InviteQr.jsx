import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { T } from '../i18n'
import Modal from './Modal.jsx'

// The trip-wide invite link as a QR code, for friends sitting at the same table.
// Scanning it opens the same link: they sign in and wait for the owner to let them in.
export default function InviteQr({ tripName, getUrl, onCopy, onClose }) {
  const [url, setUrl] = useState(null)
  const [img, setImg] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    getUrl().then(async (u) => {
      if (!live) return
      if (!u) return setFailed(true)
      setUrl(u)
      try {
        // dark on white whatever the theme: phone cameras read that best
        const data = await QRCode.toDataURL(u, { width: 560, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#1d1d1b', light: '#ffffff' } })
        if (live) setImg(data)
      } catch {
        if (live) setFailed(true)
      }
    })
    return () => {
      live = false
    }
    // once per opening: the link doesn't change while the dialog is up
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Modal onClose={onClose} size="sm">
      <div className="add-card qr-card">
        <h3>{T.qrTitle}</h3>
        <p className="qr-trip">{tripName}</p>
        <div className="qr-box">
          {img ? <img src={img} alt={T.qrAlt} width="280" height="280" /> : <span className="qr-msg">{failed ? T.qrFail : T.loading}</span>}
        </div>
        <p className="qr-hint">{T.qrHint}</p>
        {url && (
          <div className="add-actions">
            <button type="button" className="btn" onClick={onCopy}>
              {T.copyTripInvite}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
