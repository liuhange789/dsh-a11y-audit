import { copyFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'

export const AUTO_FIX_RULES = new Set(['img-missing-alt', 'html-missing-lang', 'tabindex-positive', 'a-empty-href', 'iframe-no-title', 'autoplay-no-controls'])

export function fixLine(line, rule) {
  const before = line
  let out = line
  if (rule === 'img-missing-alt') out = out.replace(/<img\b(?![^>]*\balt\s*=)/i, '<img alt=""')
  else if (rule === 'html-missing-lang') out = out.replace(/<html\b(?![^>]*\blang\s*=)/i, '<html lang="en"')
  else if (rule === 'tabindex-positive') {
    out = out.replace(/(\stabindex\s*=\s*["']?)(\d+)/i, (all, pre, n) => (Number(n) > 0 ? `${pre}0` : all))
  } else if (rule === 'a-empty-href') out = out.replace(/(\shref\s*=\s*)(["'])(\s*#?\s*)\2/i, '$1"/destination"')
  else if (rule === 'iframe-no-title') out = out.replace(/<iframe\b(?![^>]*\btitle\s*=)/i, '<iframe title="Embedded content"')
  else if (rule === 'autoplay-no-controls') out = out.replace(/<video\b(?![^>]*\bcontrols\b)/i, '<video controls')
  return { line: out, changed: out !== before }
}

export function applyFixes(cwd, findings) {
  const byFile = new Map()
  for (const f of findings) {
    if (!AUTO_FIX_RULES.has(f.rule)) continue
    if (!byFile.has(f.file)) byFile.set(f.file, [])
    byFile.get(f.file).push(f)
  }
  const applied = []
  const skipped = []
  const touched = []
  for (const [rel, list] of byFile) {
    const abs = path.join(cwd, rel)
    if (!existsSync(abs)) { skipped.push(...list.map((f) => ({ ...f, reason: 'file missing' }))); continue }
    const original = readFileSync(abs, 'utf8')
    const lines = original.split('\n')
    const seen = new Set()
    let any = false
    for (const f of list) {
      const key = `${f.file}:${f.line}:${f.rule}`
      if (seen.has(key)) continue
      seen.add(key)
      const idx = f.line - 1
      if (idx < 0 || idx >= lines.length) { skipped.push({ ...f, reason: 'line out of range' }); continue }
      const res = fixLine(lines[idx], f.rule)
      if (res.changed) { lines[idx] = res.line; applied.push(f); any = true }
      else skipped.push({ ...f, reason: 'already fixed or pattern changed' })
    }
    if (any) {
      copyFileSync(abs, `${abs}.bak`)
      writeFileSync(abs, lines.join('\n'), 'utf8')
      touched.push(rel)
    }
  }
  return { applied, skipped, touched }
}