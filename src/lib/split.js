// Split totalCents equally across ids, giving the leftover 1-cent units to the
// first few ids so the shares always sum exactly to the total.
export function equalSplit(totalCents, ids) {
  const out = {}
  if (!ids.length) return out
  const base = Math.floor(totalCents / ids.length)
  const remainder = totalCents - base * ids.length
  ids.forEach((id, i) => {
    out[id] = base + (i < remainder ? 1 : 0)
  })
  return out
}
