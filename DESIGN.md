# Design: ทริปแท็บ (Trip Tab)

The locked system. Every Hallmark run reads this first and pages share it. Change it on purpose; the file is the rule.

## System
- Genre: modern-minimal
- Shape of the first page: app screen (top bar, two destinations: expenses, itinerary)
- Theme: Dose (dealt 3/3), light "white" ground and a "night" ground switched by `[data-theme]` on `<html>`
- Axes: light/grotesk-sans/chromatic-green · posture: committed

## Tokens
`src/tokens.css` is the source of truth (Dose tokens and the shared scale). `src/styles.css` maps the app's own
names (`--bg`, `--surface`, `--ink`, `--accent`, `--line` …) onto those tokens and restates them for the night ground.
```css
:root {
  --color-paper: oklch(97.6% 0.011 88);  --color-paper-2: oklch(96.5% 0.02 160);  --color-paper-3: oklch(93% 0.036 160);
  --color-ink: oklch(21% 0.025 170);  --color-muted: oklch(49% 0.024 165);  --color-rule: oklch(86.5% 0.022 140);
  --color-accent: oklch(50% 0.13 160);  --color-accent-ink: oklch(99% 0.006 160);  --color-focus: oklch(45% 0.14 160);
  --font-display: "Schibsted Grotesk", "Prompt", "Noto Sans Thai";  --font-body: "Instrument Sans", "Noto Sans Thai";
  --font-fig: "DM Mono";  /* figures only: money and counts, tabular */
  --radius: 14px;  --radius-btn: 10px;  --shadow-card: soft, green-tinted;
}
```
Thai text falls back to Prompt (heads) and Noto Sans Thai (body): none of the three Latin faces carries Thai.
Spacing is the scaffold's `--space-*` scale; no raw padding, margin or gap outside it.

## Controls
- Primary: accent green fill, accent-ink text, 10px radius, 40px+ tall. One per region.
- Secondary: surface fill, 1px rule border, same radius and height. Ghost: text only.
- Selection (top-bar destination, selected trip, tabs): accent fill or accent underline. Nothing else is green.
- Interface icons are drawn line SVGs. The only emoji are the friends' own item icons, which are their data.

## Screens
- Shell: a sticky top bar (brand, two destinations, theme, sign out), then a trip strip and the page.
- Signature: the balance ledger. One row per friend: name and standing, progress, amount; it opens onto the items
  behind the number, and pressing an item opens the payment dialog. A ledger, not a grid of cards.
- Every region that loads data keeps its empty state; errors surface as toasts.

## Motion
- Character: calm. State changes only (`--dur-micro`); the chevron turns, nothing orchestrates.
  Under reduced motion everything ends at once.

## Exports
`src/tokens.css` in this project. Tailwind, DTCG or shadcn blocks are added here on request, per `export-formats.md`.
