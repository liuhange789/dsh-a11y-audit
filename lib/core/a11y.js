import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const EXT_RE = /\.(html?|jsx|tsx|vue|svelte)$/i

export function collectFiles(cwd, target) {
  if (!target) return []
  const full = path.resolve(cwd, target)
  if (!existsSync(full)) throw new Error(`Path not found: ${target}`)
  const st = statSync(full)
  if (st.isFile()) return EXT_RE.test(full) ? [full] : []
  const out = []
  const walk = (dir, depth) => {
    if (depth > 6) return
    let names = []
    try { names = readdirSync(dir) } catch { return }
    for (const name of names) {
      if (['node_modules', '.git', 'dist', 'build', 'lib', '.next', 'coverage'].includes(name)) continue
      const f = path.join(dir, name)
      let s
      try { s = statSync(f) } catch { continue }
      if (s.isDirectory()) walk(f, depth + 1)
      else if (EXT_RE.test(name)) out.push(f)
    }
  }
  walk(full, 0)
  return out
}

export function relative(cwd, file) {
  return path.relative(cwd, file).split(path.sep).join('/')
}

function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|\\{([^}]*)\\})`, 'i').exec(tag)
  if (!m) return undefined
  return m[2] ?? m[3] ?? m[4] ?? ''
}

function hasAttr(tag, name) {
  return new RegExp(`\\s${name}(\\s*=|\\s|>|/)`, 'i').test(tag)
}

export function parseColor(value) {
  if (!value) return null
  const v = value.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1]
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(v)
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
  const named = { black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255], gray: [128, 128, 128], grey: [128, 128, 128], yellow: [255, 255, 0] }
  return named[v] ?? null
}

function luminance([r, g, b]) {
  const a = [r, g, b].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]
}

export function contrastRatio(fg, bg) {
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

const SCORE_WEIGHT = { critical: 12, serious: 6, moderate: 2 }

export function scoreFindings(findings) {
  const counts = { critical: 0, serious: 0, moderate: 0 }
  for (const f of findings) counts[f.severity] = (counts[f.severity] ?? 0) + 1
  return Math.max(0, 100 - counts.critical * 12 - counts.serious * 6 - counts.moderate * 2)
}

export function auditText(file, text) {
  const findings = []
  let lineNo = 0
  const lines = text.split('\n')
  const push = (rule, severity, wcag, message, fix, extra = {}) => {
    findings.push({ id: `${file}:${lineNo}:${rule}`, rule, severity, wcag, file, line: lineNo, message, snippet: lines[lineNo - 1].trim().slice(0, 160), fix, ...extra })
  }

  // Document-level: <html> without lang
  const htmlIdx = lines.findIndex((l) => /<html\b/i.test(l))
  if (htmlIdx >= 0) {
    const tag = /<html\b[^>]*>/i.exec(lines[htmlIdx])[0]
    if (!hasAttr(tag, 'lang')) {
      lineNo = htmlIdx + 1
      push('html-missing-lang', 'serious', 'WCAG 3.1.1 Language of Page', '<html> has no lang attribute', tag.replace(/<html/i, '<html lang="en"'))
    }
  }

  // Heading order
  let prevLevel = 0
  for (let i = 0; i < lines.length; i += 1) {
    const m = /<h([1-6])\b/i.exec(lines[i])
    if (!m) continue
    const level = Number(m[1])
    if (prevLevel > 0 && level > prevLevel + 1) {
      lineNo = i + 1
      push('heading-skip', 'moderate', 'WCAG 1.3.1 Info and Relationships', `Heading jumps from h${prevLevel} to h${level}`, `Change <h${level}> to <h${prevLevel + 1}> or restore the missing h${prevLevel + 1}`)
    }
    prevLevel = level
  }

  for (let i = 0; i < lines.length; i += 1) {
    lineNo = i + 1
    const line = lines[i]

    // <img> without alt
    for (const m of line.matchAll(/<img\b[^>]*>/gi)) {
      const tag = m[0]
      if (!hasAttr(tag, 'alt')) push('img-missing-alt', 'critical', 'WCAG 1.1.1 Non-text Content', '<img> is missing an alt attribute', tag.replace(/<img/i, '<img alt=""'))
    }

    // <button> without accessible name (single-line buttons only)
    for (const m of line.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/gi)) {
      const tag = `<button${m[1]}>`
      const inner = m[2].replace(/\{[^}]*\}/g, '').trim()
      const named = hasAttr(tag, 'aria-label') || hasAttr(tag, 'aria-labelledby') || hasAttr(tag, 'title')
      if (!inner && !named) push('button-no-name', 'critical', 'WCAG 4.1.2 Name, Role, Value', '<button> has no text or aria-label', `<button aria-label="Describe the action"${m[1]}>${m[2]}</button>`)
    }

    // <input> without label
    const labels = new Set([...text.matchAll(/<label\b[^>]*\sfor\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]))
    for (const m of line.matchAll(/<input\b[^>]*>/gi)) {
      const tag = m[0]
      const type = (attr(tag, 'type') ?? 'text').toLowerCase()
      if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue
      const id = attr(tag, 'id')
      const labelled = hasAttr(tag, 'aria-label') || hasAttr(tag, 'aria-labelledby') || hasAttr(tag, 'title') || (id && labels.has(id)) || /<label\b/i.test(line)
      if (!labelled) {
        const ph = attr(tag, 'placeholder')
        push('input-no-label', 'serious', 'WCAG 3.3.2 Labels or Instructions', `<input> has no associated <label>, aria-label or title${ph ? ' (placeholder is not a label)' : ''}`, `${tag.replace(/<input/i, '<input aria-label="Describe the field"')} and/or <label for="${id ?? 'field-id'}">…</label>`)
      }
    }

    // tabindex > 0
    for (const m of line.matchAll(/<[a-z][^>]*\stabindex\s*=\s*["']?(\d+)/gi)) {
      if (Number(m[1]) > 0) push('tabindex-positive', 'serious', 'WCAG 2.4.3 Focus Order', `tabindex="${m[1]}" creates a positive tab order`, m[0].replace(/tabindex\s*=\s*["']?\d+["']?/i, 'tabindex="0"'))
    }

    // <a> empty href
    for (const m of line.matchAll(/<a\b[^>]*>/gi)) {
      const tag = m[0]
      const href = attr(tag, 'href')
      if (href === undefined) continue
      if (href.trim() === '' || href.trim() === '#') push('a-empty-href', 'moderate', 'WCAG 2.4.4 Link Purpose (In Context)', `<a href="${href}"> has an empty or placeholder href`, `${tag.replace(/href\s*=\s*["'][^"']*["']/i, 'href="/destination"')} — link to a real URL or use a <button>`)
    }

    // <iframe> without title
    for (const m of line.matchAll(/<iframe\b[^>]*>/gi)) {
      if (!hasAttr(m[0], 'title')) push('iframe-no-title', 'moderate', 'WCAG 4.1.2 Name, Role, Value', '<iframe> has no title attribute', m[0].replace(/<iframe/i, '<iframe title="Describe the embedded content"'))
    }

    // <video autoplay> without controls
    for (const m of line.matchAll(/<video\b[^>]*>/gi)) {
      if (hasAttr(m[0], 'autoplay') && !hasAttr(m[0], 'controls')) push('autoplay-no-controls', 'serious', 'WCAG 1.4.2 Audio Control', '<video autoplay> has no controls', m[0].replace(/<video/i, '<video controls'))
    }

    // Inline style contrast
    const styleM = /style\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\{([^}]*)\}\})/i.exec(line)
    if (styleM) {
      const css = styleM[1] ?? styleM[2] ?? styleM[3] ?? ''
      const fg = /(?:^|[;{\s])color\s*:\s*([^;}\s]+)/i.exec(css)
      const bg = /background(?:-color)?\s*:\s*([^;}\s]+)/i.exec(css)
      if (fg && bg) {
        const f = parseColor(fg[1])
        const b = parseColor(bg[1])
        if (f && b) {
          const ratio = contrastRatio(f, b)
          if (ratio < 4.5) push('color-contrast', 'serious', 'WCAG 1.4.3 Contrast (Minimum)', `Text contrast ratio ${ratio.toFixed(2)}:1 is below 4.5:1`, `Use a darker/lighter color pair — current ${fg[1]} on ${bg[1]} = ${ratio.toFixed(2)}:1`)
        }
      }
    }
  }
  return findings
}

export function auditFiles(cwd, target, level = 'all') {
  const files = collectFiles(cwd, target)
  if (!files.length) throw new Error(`No HTML/JSX/TSX/Vue/Svelte files found under: ${target}`)
  const all = []
  for (const f of files) {
    const rel = relative(cwd, f)
    for (const finding of auditText(rel, readFileSync(f, 'utf8'))) all.push(finding)
  }
  const filtered = level === 'all' ? all : all.filter((f) => f.severity === level)
  return { files: files.length, findings: filtered, all, score: scoreFindings(all) }
}

export function formatAudit(result, format = 'markdown') {
  if (format === 'json') return JSON.stringify({ files: result.files, score: result.score, findings: result.findings }, null, 2)
  const lines = [`## A11y audit — ${result.files} file(s), score ${result.score}/100, ${result.findings.length} finding(s)`, '']
  if (!result.findings.length) {
    lines.push('No accessibility issues found by the static rules. ✅')
    lines.push('', 'If A11y Audit saved you a review, ⭐ github.com/liuhange789/dsh-a11y-audit')
    return lines.join('\n')
  }
  lines.push('Score = 100 − critical×12 − serious×6 − moderate×2 (all findings, regardless of --level filter).', '')
  for (const f of result.findings) {
    lines.push(`### [${f.severity}] ${f.rule} — ${f.file}:${f.line} (${f.wcag})`)
    lines.push(f.message)
    lines.push(`- now: \`${f.snippet}\``)
    lines.push(`- fix: \`${f.fix}\``)
    lines.push('')
  }
  lines.push('Apply automatic fixes with a11y_fix({path, finding_ids, confirm:true}) — backups are written as .bak.')
  lines.push('', 'If A11y Audit saved you a review, ⭐ github.com/liuhange789/dsh-a11y-audit')
  return lines.join('\n')
}