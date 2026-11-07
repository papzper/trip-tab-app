// A share can be paid in instalments. `share.payments` (rows from share_payments)
// is the source of truth; if the table isn't there yet (schema.sql not re-run)
// we fall back to the old all-or-nothing paid_at flag.
export function paidOf(share) {
  if (Array.isArray(share.payments)) {
    return share.payments.reduce((sum, p) => sum + (p.amount_cents || 0), 0)
  }
  return share.paid_at ? share.amount_cents : 0
}

export function remainingOf(share) {
  return Math.max(0, share.amount_cents - paidOf(share))
}

// 0 = nothing paid yet, 1 = fully paid
export function paidRatio(share) {
  if (!share.amount_cents) return 0
  return Math.min(1, paidOf(share) / share.amount_cents)
}

// Spread one transfer over several shares, oldest first. targets = [{ share }]
// already sorted oldest-first. Returns [{ share_id, amount_cents }] and any leftover.
export function allocate(targets, amountCents) {
  let left = amountCents
  const out = []
  for (const t of targets) {
    if (left <= 0) break
    const rem = remainingOf(t.share)
    if (rem <= 0) continue
    const take = Math.min(rem, left)
    out.push({ share_id: t.share.id, amount_cents: take })
    left -= take
  }
  return { allocations: out, leftover: left }
}

// Phone photos are several MB; slips only need to stay legible. Downscale to a
// max side and re-encode as JPEG. Falls back to the original file on any problem.
export async function compressImage(file, maxSide = 1600, quality = 0.82) {
  try {
    if (!file.type.startsWith('image/')) return file
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    return blob && blob.size < file.size ? blob : file
  } catch {
    return file
  }
}
