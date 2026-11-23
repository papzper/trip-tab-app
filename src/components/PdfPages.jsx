import { useEffect, useRef, useState } from 'react'
import { T } from '../i18n'

// Phones show an embedded PDF as a small first-page window that has to be dragged around.
// This draws every page at the width of the screen instead, one under the other, so a
// whole page is visible at once and the only movement is scrolling down.
export default function PdfPages({ url }) {
  const boxRef = useRef(null)
  const [state, setState] = useState('loading') // loading | ready | failed
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const measure = () => setWidth(Math.floor(el.clientWidth))
    measure()
    let t
    const ro = new ResizeObserver(() => {
      clearTimeout(t)
      t = setTimeout(measure, 150)
    })
    ro.observe(el)
    return () => {
      clearTimeout(t)
      ro.disconnect()
    }
  }, [])

  useEffect(() => {
    const box = boxRef.current
    if (!box || !width) return
    let cancelled = false
    let doc = null
    let tasks = []
    ;(async () => {
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs')
        const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
        pdfjs.GlobalWorkerOptions.workerSrc = worker
        doc = await pdfjs.getDocument({ url }).promise
        if (cancelled) return
        box.replaceChildren()
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n)
          if (cancelled) return
          const base = page.getViewport({ scale: 1 })
          const scale = width / base.width
          const vp = page.getViewport({ scale: scale * dpr })
          const canvas = document.createElement('canvas')
          canvas.width = Math.floor(vp.width)
          canvas.height = Math.floor(vp.height)
          canvas.style.width = width + 'px'
          canvas.style.height = Math.floor(base.height * scale) + 'px'
          canvas.className = 'pdf-page'
          box.appendChild(canvas)
          const task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, background: 'rgb(255,255,255)' })
          tasks.push(task)
          await task.promise
          if (n === 1) setState('ready')
        }
      } catch (e) {
        if (!cancelled && e?.name !== 'RenderingCancelledException') setState('failed')
      }
    })()
    return () => {
      cancelled = true
      tasks.forEach((t) => t.cancel())
      if (doc) doc.destroy()
    }
  }, [url, width])

  return (
    <div className="pdf-pages-wrap">
      {state === 'loading' && <div className="file-msg pdf-state">{T.pinFileLoading}</div>}
      {state === 'failed' && <div className="file-msg pdf-state">{T.pinFileLoadFail}</div>}
      <div className="pdf-pages" ref={boxRef} />
    </div>
  )
}
