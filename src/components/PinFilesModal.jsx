import { useEffect, useRef, useState } from 'react'
import { T } from '../i18n'
import { TITLE_MAX, canPreview, defaultTitle, fileLabel, fmtBytes, isImage, isPdf } from '../lib/pinFiles'
import Modal from './Modal.jsx'
import PdfPages from './PdfPages.jsx'

// phones: a PDF is drawn page by page at screen width instead of in a small embedded window
const NARROW = '(max-width: 640px)'
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(NARROW).matches)
  useEffect(() => {
    const mq = window.matchMedia(NARROW)
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return narrow
}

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
export default function PinFilesModal({ pin, files, busy, openId, onAttach, onRename, onDelete, getUrl, onClose }) {
  const [viewing, setViewing] = useState(() => files.find((f) => f.id === openId) || null) // file being previewed
  const [staged, setStaged] = useState(null) // [{ file, title }] chosen, waiting for names
  const [renaming, setRenaming] = useState(null) // { id, title }
  const [saving, setSaving] = useState(false)
  const [urls, setUrls] = useState({}) // file id -> signed url (thumbnails and viewer)
  const [loadFail, setLoadFail] = useState(false)
  const inputRef = useRef(null)
  const narrow = useNarrow()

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
    if (list.length) setStaged(list.map((file) => ({ file, title: defaultTitle(file.name) })))
  }

  async function submitStaged(e) {
    e.preventDefault()
    const list = staged
    setStaged(null)
    await onAttach(list)
  }

  async function submitRename(e) {
    e.preventDefault()
    const f = files.find((x) => x.id === renaming.id)
    setSaving(true)
    const ok = f ? await onRename(f, renaming.title) : true
    setSaving(false)
    if (ok) setRenaming(null)
  }

  const url = viewing ? urls[viewing.id] : null

  return (
    <Modal onClose={onClose} size={viewing ? 'view' : 'sm'}>
      <div className={'add-card files-card' + (viewing ? ' is-viewing' : '')}>
        <h3>{T.pinFilesTitle(pin.name)}</h3>

        {staged ? (
          <form className="file-stage-form" onSubmit={submitStaged}>
            <p className="files-hint">{T.pinFileNameHint}</p>
            {staged.map((it, i) => (
              <div className="who" key={i}>
                <label className="who-label" htmlFor={'ft-' + i}>
                  {T.pinFileNameLbl}
                </label>
                <input
                  id={'ft-' + i}
                  className="in"
                  maxLength={TITLE_MAX}
                  autoFocus={i === 0}
                  value={it.title}
                  onChange={(e) => {
                    const v = e.target.value
                    setStaged((cur) => cur.map((x, j) => (j === i ? { ...x, title: v } : x)))
                  }}
                />
                <div className="file-orig">{T.pinFileNameFor(it.file.name)}</div>
              </div>
            ))}
            <div className="add-actions">
              <button className="btn primary" type="submit" disabled={busy}>
                {T.pinAttach}
              </button>
              <button className="btn" type="button" onClick={() => setStaged(null)}>
                {T.cancel}
              </button>
            </div>
          </form>
        ) : viewing ? (
          <div className="file-view">
            <div className="file-view-bar">
              <button type="button" className="btn sm" onClick={() => setViewing(null)}>
                {T.pinFileBack}
              </button>
              <span className="file-view-name">{fileLabel(viewing)}</span>
              {url && (
                <a className="btn sm" href={url} target="_blank" rel="noopener noreferrer">
                  {T.pinFileOpenTab}
                </a>
              )}
            </div>
            <div className={'file-stage' + (isPdf(viewing.mime) && narrow ? ' is-pdf' : '')}>
              {loadFail ? (
                <div className="file-msg">{T.pinFileLoadFail}</div>
              ) : !url ? (
                <div className="file-msg">{T.pinFileLoading}</div>
              ) : isImage(viewing.mime) ? (
                <img src={url} alt={fileLabel(viewing)} />
              ) : isPdf(viewing.mime) && narrow ? (
                <PdfPages url={url} />
              ) : canPreview(viewing.mime) ? (
                <iframe src={url} title={fileLabel(viewing)} />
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
              {files.map((f) =>
                renaming && renaming.id === f.id ? (
                <li className="file-row editing" key={f.id}>
                  <form className="file-rename" onSubmit={submitRename}>
                    <label className="who-label" htmlFor="file-rename">
                      {T.pinFileNameLbl}
                    </label>
                    <input
                      id="file-rename"
                      className="in"
                      maxLength={TITLE_MAX}
                      autoFocus
                      value={renaming.title}
                      onChange={(e) => setRenaming({ ...renaming, title: e.target.value })}
                    />
                    <div className="file-orig">{T.pinFileNameFor(f.name)}</div>
                    <div className="add-actions">
                      <button className="btn primary sm" type="submit" disabled={saving}>
                        {T.pinFileSave}
                      </button>
                      <button className="btn sm" type="button" onClick={() => setRenaming(null)}>
                        {T.cancel}
                      </button>
                    </div>
                  </form>
                </li>
                ) : (
                <li className="file-row" key={f.id}>
                  <button type="button" className="file-main" onClick={() => open(f)} title={T.pinFileView}>
                    <span className="file-thumb">
                      {isImage(f.mime) && urls[f.id] ? <img src={urls[f.id]} alt="" /> : <FileGlyph mime={f.mime} />}
                    </span>
                    <span className="file-text">
                      <span className="file-name">{fileLabel(f)}</span>
                      <span className="file-sub">{[fmtBytes(f.size_bytes), fmtWhen(f.created_at)].filter(Boolean).join(', ')}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => setRenaming({ id: f.id, title: fileLabel(f) })}
                  >
                    {T.pinFileRename}
                  </button>
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => {
                      if (window.confirm(T.confirmDelFile(fileLabel(f)))) onDelete(f)
                    }}
                  >
                    {T.pinFileDelete}
                  </button>
                </li>
                )
              )}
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
