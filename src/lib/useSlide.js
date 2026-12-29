import { useLayoutEffect, useRef } from 'react'

// One highlight that slides to whichever child is selected, instead of each
// button lighting up on its own. The container gets the class "slide" and its
// ::before is the highlight; this hook measures the selected child and writes
// its box into --slide-x/y/w/h.
// The slide itself is FLIP: the highlight jumps to its new box at once, is
// transformed back to where it was, then only the transform animates to none.
// So no layout runs per frame, and at rest it is never stretched. The first
// placement and any resize just snap.
export function useSlide(selector, deps) {
  const ref = useRef(null)
  const last = useRef(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const place = (animate) => {
      const on = box.querySelector(selector)
      if (!on) {
        box.style.setProperty('--slide-o', '0')
        last.current = null
        return
      }
      const to = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight }
      const from = last.current
      const moved = from && (from.x !== to.x || from.y !== to.y || from.w !== to.w || from.h !== to.h)
      // a resize that changed nothing (the observer's first call) must not cut a slide short
      if (!animate && from && !moved) return
      last.current = to
      box.classList.remove('is-moving')
      box.style.setProperty('--slide-x', to.x + 'px')
      box.style.setProperty('--slide-y', to.y + 'px')
      box.style.setProperty('--slide-w', to.w + 'px')
      box.style.setProperty('--slide-h', to.h + 'px')
      box.style.setProperty('--slide-o', '1')
      if (!animate || !moved || !to.w || !to.h || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        box.style.setProperty('--slide-t', 'none')
        return
      }
      box.style.setProperty('--slide-t', `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.w / to.w}, ${from.h / to.h})`)
      void box.offsetWidth // commit the starting pose before turning the transition on
      box.classList.add('is-moving')
      box.style.setProperty('--slide-t', 'none')
    }
    place(true)
    // labels change width when the Thai font arrives, a count changes, or the screen turns
    const ro = new ResizeObserver(() => place(false))
    ro.observe(box)
    for (const c of box.children) ro.observe(c)
    document.fonts?.ready.then(() => place(false))
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return ref
}
