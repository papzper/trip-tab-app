// Colours assigned to friends. Chosen to stay legible as small dots and soft
// tints on both the light and dark surfaces.
export const PALETTE = [
  '#E07A5F', // clay
  '#3D9A8B', // teal
  '#6E8AE0', // periwinkle
  '#C9A227', // ochre
  '#B5689E', // orchid
  '#5FA8D3', // sky
  '#7FA650', // moss
  '#D98A4B', // amber
  '#8C7BD8', // lavender
  '#4CB09A', // jade
  '#D46A7E', // rose
  '#6FB1C7' // aqua
]

// Auto colour for a friend when the owner hasn't picked one: by position in the
// friend list, so each friend in a trip gets a distinct colour.
export function autoColorMap(friends) {
  const map = {}
  friends.forEach((m, i) => {
    map[m.id] = PALETTE[i % PALETTE.length]
  })
  return map
}

// Readable text colour to sit on a solid PALETTE fill (a paid capsule).
const ON_PALETTE = {
  '#E07A5F': '#ffffff',
  '#3D9A8B': '#ffffff',
  '#6E8AE0': '#ffffff',
  '#C9A227': '#1c1a17',
  '#B5689E': '#ffffff',
  '#5FA8D3': '#1c1a17',
  '#7FA650': '#1c1a17',
  '#D98A4B': '#1c1a17',
  '#8C7BD8': '#ffffff',
  '#4CB09A': '#ffffff',
  '#D46A7E': '#ffffff',
  '#6FB1C7': '#1c1a17'
}
export function onColor(hex) {
  return ON_PALETTE[hex] || '#ffffff'
}

// Emoji shown on each item. Stored on expenses.icon as the emoji itself.
export const DEFAULT_ICON = '🧾'
export const ITEM_ICONS = [
  '🧾', '🍽️', '☕', '🍺', '🛒', '🏨', '🏠', '🛏️',
  '🚕', '🚗', '⛽', '🅿️', '🚌', '🚆', '✈️', '⛴️',
  '🎟️', '🎢', '🏝️', '🏛️', '🛍️', '🎁', '💊', '🧴',
  '📶', '💵', '🍩', '🥤'
]
