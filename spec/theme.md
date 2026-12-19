# Theme — Graphite + Amber (dark only)

Shared color tokens for web (CSS variables) and Android (Compose `ColorScheme` + custom tokens).
Preview: https://claude.ai/artifact/DQHeVE1JRc3XjofKrSBkg4 (palette 1).

## Tokens

| Token | Hex | Use |
|---|---|---|
| `bg` | `#0F1115` | App background |
| `surface` | `#171A21` | Panels, cards, nav |
| `raised` | `#222631` | Selected row (vim cursor), hovered row, timed entries |
| `border` | `#2C313C` | Dividers, habit cells for days still to come (dimmed) |
| `borderStrong` | `#5A6170` | Empty habit cells for past days (3.0:1 on `bg`: missed must be visible) |
| `text` | `#E6E8EE` | Primary text |
| `muted` | `#9AA1AE` | Secondary text, times, labels, done tasks, ticked checkboxes, open progress bars |
| `accent` | `#F5A524` | Focus and "now" only — see below |
| `accentSoft` | `#F5A5242E` | Next/current event background |
| `done` | `#4ADE80` | Habit logs (dots, cells), target met, finished goal bars, swipe-to-done |
| `doneSoft` | `#4ADE802E` | Habit chip logged today, swipe-to-done background |
| `danger` | `#F87171` | Overdue, delete, sync error |
| `dangerSoft` | `#F8717124` | Overdue tag background |

### Amber means "focus" or "now" — nothing else

- Focus: vim cursor, active tab, mode pill, focused field, the primary button of a sheet.
- Now: today's date, the now line, the current/next entry, the Now / Next card on Today.
- Live feedback while dragging or drawing.

Not amber: ticked checkboxes (`muted`), habit logs and met targets (`done`), tags, streaks,
progress bars, text buttons and links (`text` / `muted`).

All text tokens pass 4.5:1 contrast on `bg`, `surface` and `raised`.
Overdue and done are also marked with words or icons, never with color alone.

## Android: true-black option

Setting `trueBlack` (device-local, default **on** for OLED phones): replaces only the backgrounds.

| Token | Default | True black |
|---|---|---|
| `bg` | `#0F1115` | `#000000` |
| `surface` | `#171A21` | `#0B0B0D` |
| `raised` | `#222631` | `#1A1C22` |

Text, accent and status colors stay the same.

## Type

| Role | Web | Android |
|---|---|---|
| UI text | Inter | Inter (bundled) |
| Times, status line, `:` command line | JetBrains Mono | JetBrains Mono (bundled) |

Fonts are self-hosted on web (no Google Fonts request at runtime) so first paint doesn't wait on the network.
