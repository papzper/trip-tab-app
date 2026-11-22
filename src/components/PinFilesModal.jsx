import { useEffect, useRef, useState } from 'react'
import { T } from '../i18n'
import { canPreview, fmtBytes, isImage, isPdf } from '../lib/pinFiles'
import Modal from './Modal.jsx'

function FileGlyph({ mime }) {
  return (
    <svg className="file-glyph" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      {isPdf(mime) && <path d="M8.5 15h7M8.5 18h4" />}
    </svg>
  )
}

function fmtWhen(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
}

// files: rows of pin_files for this place. getUrl(file) -> signed URL (or null).
export default function PinFilesModal({ pin, files, busy, onAttach, onDelete, getUrl, onClose }) {
  const [viewing, setViewing] = useState(null) // file being previewed
  const [urls, setUrls] = useState({}) // file id -> signed url (thumbnails and viewer)
  const [loadFail, setLoadFail] = useState(false)
  const inputRef = useRef(null)

  // signed links for the image thumbnails and for whatever is being viewed
  useEffect(() => {
    let cancelled = false
    files.forEach((f) => {
      if (urls[f.id] || !(isImage(f.mime) || (viewing && viewing.id === f.id))) return
      getUrl(f).then((u) => {
        if (cancelled) return
        if (u) setUrls((cur) => ({ ...cur, [f.id]: u }))
        else if (viewing && viewing.id === f.id) setLoadFail(true)
      })
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, viewing])

  // a file deleted elsewhere while it is open
  useEffect(() => {
    if (viewing && !files.some((f) => f.id === viewing.id)) setViewing(null)
  }, [files, viewing])

  function open(f) {
    setLoadFail(false)
    setViewing(f)
  }

  function pick(e) {
    const list = Array.from(e.target.files || [])
    e.target.value = ''
    if (list.length) onAttach(list)
  }

  const url = viewing ? urls[viewing.id] : null

  return (
    <Modal onClose={onClose} size={viewing ? 'lg' : 'sm'}>
      <div className="add-card files-card">
        <h3>{T.pinFilesTitle(pin.name)}</h3>

        {viewing ? (
          <div className="file-view">
            <div className="file-view-bar">
              <button type="button" className="btn sm" onClick={() => setViewing(null)}>
                {T.pinFileBack}
              </button>
              <span className="file-view-name">{viewing.name}</span>
              {url && (
                <a className="btn sm" href={url} target="_blank" rel="noopener noreferrer">
                  {T.pinFileOpenTab}
                </a>
              )}
            </div>
            <div className="file-stage">
              {loadFail ? (
                <div className="file-msg">{T.pinFileLoadFail}</div>
              ) : !url ? (
                <div className="file-msg">{T.pinFileLoading}</div>
              ) : isImage(viewing.mime) ? (
                <img src={url} alt={viewing.name} />
              ) : canPreview(viewing.mime) ? (
                <iframe src={url} title={viewing.name} />
              ) : (
                <div className="file-msg">{T.pinFileNoPreview}</div>
              )}
            </div>
          </div>
        ) : (
          <>
            <input ref={inputRef} type="file" multiple hidden onChange={pick} />
            <div className="files-top">
              <button type="button" className="btn primary" disabled={busy} onClick={() => inputRef.current?.click()}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.5 12.7 20.8a5.5 5.5 0 0 1-7.8-7.8l9-9a3.7 3.7 0 0 1 5.2 5.2l-9 9a1.8 1.8 0 0 1-2.6-2.6l8.2-8.2" />
                </svg>
                {busy ? T.pinAttaching : T.pinAttach}
              </button>
            </div>
            <p className="files-hint">{T.pinFilesHint}</p>

            <ul className="files-list">
              {files.length === 0 && <li className="files-empty">{T.pinFilesEmpty}</li>}
              {files.map((f) => (
                <li className="file-row" key={f.id}>
                  <button type="button" className="file-main" onClick={() => open(f)} title={T.pinFileView}>
                    <span className="file-thumb">
                      {isImage(f.mime) && urls[f.id] ? <img src={urls[f.id]} alt="" /> : <FileGlyph mime={f.mime} />}
                    </span>
                    <span className="file-text">
                      <span className="file-name">{f.name}</span>
                      <span className="file-sub">{[fmtBytes(f.size_bytes), fmtWhen(f.created_at)].filter(Boolean).join(', ')}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => {
                      if (window.confirm(T.confirmDelFile(f.name))) onDelete(f)
                    }}
                  >
                    {T.pinFileDelete}
                  </button>
                </li>
              ))}
            </ul>

            <div className="add-actions">
              <button type="button" className="btn" onClick={onClose}>
                {T.close}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
