# MangaIndex DESIGN.md (Apple style, dark)

Based on the Apple card from awesome-design-md: "雾面铝灰底色，唯一交互色蓝，紧字距大标题配超大留白". MangaIndex is dark-first, so we use Apple's dark-mode values. Tokens live in `lib/ui.tsx` (`C`, `R`, `T`). Never hard-code colors in screens.

## Color
| Token | Value | Use |
|---|---|---|
| `C.bg` | `#000` | Page background |
| `C.card` | `#1c1c1e` | Cards, chips, inputs, secondary buttons |
| `C.line` | `#2c2c2e` | Hairlines, outlined buttons |
| `C.text` | `#f2f2f7` | Body text |
| `C.dim` | `#8e8e93` | Secondary text, inactive icons |
| `C.accent` | `#2997ff` | THE ONLY interactive color: links, selected state, tab tint, progress |
| `C.accentBg` | `#0071e3` | Filled primary buttons, badges (white text) |

- One interactive color. No pink/purple/gradient accents. Semantic exceptions only: error red `#ff453a`, like heart `#ff375f`, server load green/orange.
- Reader themes (BookReader) keep their own paper colors; reader accent is `#0a84ff`.

## Shape
- Buttons, chips, tags, filters, segmented controls, FAB: full pill (`R.pill` = 999).
- Cards/list rows: 12–18. Covers: 8–10.
- No heavy shadows, no glow. Depth comes from `C.card` on `C.bg`.

## Type
- System font (SF Pro on iOS).
- Large page titles: 34 / 700 / letterSpacing −0.6 (`T.large`).
- Body 17, secondary 13–15. Tight tracking on big titles only.

## Layout
- 16 px page gutter, generous vertical space, one primary action per screen.
- Primary action = filled `accentBg` pill; secondary = `card` pill; tertiary = `accent` text link.

## Prompt for AI (Codex etc.)
"参考 DESIGN.md：深色 Apple 风，黑底 #000 + 深灰卡片 #1c1c1e，唯一交互色蓝 #2997ff（实心按钮 #0071e3），按钮和标签全胶囊圆角，不加重阴影和渐变，大标题 34 粗体紧字距。只用 lib/ui.tsx 里的 C/R/T 常量。"
