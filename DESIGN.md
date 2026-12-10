# 顺带私教 (`@oxmumu3/dsh-incidental-learn`) Design Contract (`DESIGN.md`)

> Single source of truth for `src-client/styles.js` & `src-client/index.js`. Read before modifying workbench cards, notebooks, or inline chat cards.

## 1. Visual Identity & Mode
- **Surface Mode**: `Operate` (Calm notebook workbench + muted inline learning cards inside DSH host — zero self-praise or textbook jargon).
- **Color Budget**: Inline cards (`--ilp-card-ink`, `--ilp-card-muted`) stay intentionally calmer than main AI prose via `color-mix(in oklab, ...)` over `--dsw-alias-*` Light/Dark host variables.

## 2. Locked Tokens (`No Raw Hex Outside src-client/styles.js`)
- **Token Source**: `src-client/styles.js` (`ILP_CSS`).
- **Core Variables**: `--ilp-bg` (`--dsw-alias-bg-base`), `--ilp-panel`, `--ilp-sub`, `--ilp-ink`, `--ilp-ink2`, `--ilp-ink3`, `--ilp-card-ink`, `--ilp-card-muted`, `--ilp-line`, `--ilp-hover`, `--ilp-pri`, `--ilp-on-pri`, `--ilp-run`, `--ilp-wait`, `--ilp-ok`.
- **Rule**: Never hardcode `#RGB`/`#RRGGBB` inside `src-client/index.js`; always use `--ilp-*` tokens, `:where(...)` zero-specificity resets, and `[hidden] { display: none !important }`.

## 3. Typography & CJK Floor
- **CJK Floor**: Clean system sans (`PingFang SC`) with `line-height >= 1.55`, `tabular-nums` on mastery counters, zero `uppercase` on CJK labels (`S1`), and `--ilp-mono` strictly reserved for technical identifiers/snippets (`S4`).

## 4. Existing Component Inventory (`Reuse First — Do Not Reinvent`)
| Surface / Role | Existing Component / Function | Source File | Allowed Extension |
| :--- | :--- | :--- | :--- |
| **Root Containers** | `.ilp-wb`, `.ilp-fence`, `.ilp-drawer`, `.ilp-dialog`, `.ilp-pill`, `.ilp-tool` | `src-client/styles.js` | Native `<dialog closedby="any">` |
| **Workbench & Store** | `createClientLedgerBridge`, `createCoachSessionStore` | `src-client/index.js` | State/action subscription |
| **Notebook & Mastery** | `makeMasteryMeter`, notebook & subgrid rows (`.ilp-story-grid`) | `src-client/index.js`, `styles.js` | Single concise badge/progress bar |

## 5. Do / Don't & Guardrails
- **Do**: Keep `color-scheme: light dark`, `container-type: inline-size` with `@container` rules *after* base grids, and `@media (forced-colors: active)`.
- **Don't**: Never leak `零搬运` / `Fail-Closed` / internal schema terms in user copy (`S2`); never stack >2 card borders (`S5`) or decorative emoji (`S6`).

```json design-guard
{
  "version": 1,
  "project": "dsh-incidental-learn",
  "tokenFiles": ["src-client/styles.js"],
  "forbidRawHex": {
    "enabled": true,
    "severity": "Medium",
    "excludeFiles": ["client.js", "output/**", "test/**", "icon.svg"],
    "allowPatterns": ["transparent", "currentColor"]
  },
  "forbidPatterns": [
    {
      "id": "IL-GUARD-01",
      "smell": "S2",
      "severity": "High",
      "pattern": "零搬运|外置门控|Fail-Closed",
      "flags": "g",
      "message": "Internal engineering phrase leaked into incidental-learn UI copy"
    },
    {
      "id": "IL-GUARD-02",
      "smell": "S1",
      "severity": "High",
      "pattern": "text-transform:\\s*uppercase",
      "flags": "i",
      "message": "Avoid uppercase CSS transforms on CJK UI labels"
    }
  ]
}
```
