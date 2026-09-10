// A small radial burst, echoing Anthropic's spike wordmark glyph.
export default function Spike({ size = 16 }) {
  const rays = 12
  const lines = []
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 - Math.PI / 2
    const inner = 1.6
    const outer = i % 2 === 0 ? 8 : 5.6
    lines.push(
      <line
        key={i}
        x1={(10 + Math.cos(a) * inner).toFixed(2)}
        y1={(10 + Math.sin(a) * inner).toFixed(2)}
        x2={(10 + Math.cos(a) * outer).toFixed(2)}
        y2={(10 + Math.sin(a) * outer).toFixed(2)}
      />
    )
  }
  return (
    <svg
      className="spike"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {lines}
    </svg>
  )
}
