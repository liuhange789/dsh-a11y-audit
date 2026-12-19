# dsh-a11y-audit

**Catch accessibility bugs before your users (or an auditor) do.**

Point A11y Audit at an HTML, JSX, TSX, Vue or Svelte file or folder. It runs a focused set of high-signal static rules, tells you which **WCAG** criterion each finding violates, shows `file:line` with a fix snippet, scores the page, and can apply the mechanical fixes with a `.bak` backup.

- **No config, no API key.** Pure static analysis, offline.
- **Actionable output.** Every finding: severity, WCAG number, line, current code, suggested code.
- **Safe writes.** `a11y_fix` requires `confirm:true` and backs up every modified file.

## Install

```bash
dsh plugin --profile web add dsh-a11y-audit
```

## Rules

| Rule | Severity | WCAG | Auto-fix |
| --- | --- | --- | --- |
| `img-missing-alt` | Critical | 1.1.1 Non-text Content | ✅ adds `alt=""` |
| `button-no-name` | Critical | 4.1.2 Name, Role, Value | manual |
| `html-missing-lang` | Serious | 3.1.1 Language of Page | ✅ adds `lang="en"` |
| `input-no-label` | Serious | 3.3.2 Labels or Instructions | manual |
| `tabindex-positive` | Serious | 2.4.3 Focus Order | ✅ → `tabindex="0"` |
| `autoplay-no-controls` | Serious | 1.4.2 Audio Control | ✅ adds `controls` |
| `color-contrast` | Serious | 1.4.3 Contrast (Minimum) | manual |
| `heading-skip` | Moderate | 1.3.1 Info and Relationships | manual |
| `a-empty-href` | Moderate | 2.4.4 Link Purpose | ✅ placeholder href |
| `iframe-no-title` | Moderate | 4.1.2 Name, Role, Value | ✅ adds `title` |

**Score** = 100 − Critical×12 − Serious×6 − Moderate×2 (floored at 0).

## Tools

| Tool | Input | Output |
| --- | --- | --- |
| `a11y_audit` | `path`, `level?`, `format?` | Markdown or JSON report with score, WCAG, file:line, fix snippets |
| `a11y_fix` | `path`, `finding_ids?[]`, `confirm` | Applies auto-fixes with `.bak` backups |
| `a11y_report` | `path`, `out?` | Summary by severity and rule; optionally writes the Markdown report |

## Commands

```
/a11y src/pages
/a11y src/pages/index.html --fix
```

## Safety

- Never writes without `confirm:true`; every touched file gets a `.bak`.
- `out` for `a11y_report` must stay inside the workspace.
- Zero dependencies, no network, no telemetry.

If A11y Audit saved you a review, ⭐ [github.com/liuhange789/dsh-a11y-audit](https://github.com/liuhange789/dsh-a11y-audit)

MIT © liuhange