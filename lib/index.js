import path from 'node:path'
import { writeFileSync } from 'node:fs'
import { createLogger, registerCommand, registerTool, workspacePath } from './kit/host.js'
import { auditFiles, formatAudit, scoreFindings } from './core/a11y.js'
import { AUTO_FIX_RULES, applyFixes } from './core/fix.js'

export const name = 'dsh-a11y-audit'
export const inject = ['tools', 'commands']

const cwdOf = (exec) => exec?.agent?.workspace?.path ?? exec?.agent?.cwd ?? exec?.cwd ?? process.cwd()

export function apply(ctx) {
  const log = createLogger(ctx, name)
  const disposers = []

  disposers.push(
    registerTool(ctx, {
      name: 'a11y_audit',
      description:
        'Static accessibility audit of HTML / JSX / TSX / Vue / Svelte files: img missing alt, button with no accessible name, input without label, html missing lang, heading level skips, positive tabindex, empty <a> href, iframe without title, autoplay video without controls, inline-style color contrast < 4.5:1. Reports the WCAG criterion, file:line and a fix snippet; score = 100 − critical×12 − serious×6 − moderate×2. Read-only.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'File or directory to audit' },
          level: { type: 'string', enum: ['all', 'critical', 'serious', 'moderate'], description: 'Only show findings of this severity (default all)' },
          format: { type: 'string', enum: ['markdown', 'json'], description: 'Report format (default markdown)' },
        },
      },
      async execute(args, exec) {
        const cwd = cwdOf(exec)
        const result = auditFiles(cwd, args.path, args.level || 'all')
        log.info(`a11y_audit: ${result.findings.length} finding(s), score ${result.score}`)
        return formatAudit(result, args.format || 'markdown')
      },
    }),
  )

  disposers.push(
    registerTool(ctx, {
      name: 'a11y_fix',
      description:
        'Apply automatic accessibility fixes (add alt="", lang, tabindex="0", iframe title, controls, real href) to the given findings. Requires confirm:true; writes a .bak backup for each modified file.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'confirm'],
        properties: {
          path: { type: 'string', description: 'File or directory' },
          finding_ids: { type: 'array', items: { type: 'string' }, description: 'Finding ids from a11y_audit; empty = all auto-fixable findings' },
          confirm: { type: 'boolean', description: 'Must be true to write files' },
        },
      },
      async execute(args, exec) {
        if (args.confirm !== true) throw new Error('Refusing to write without confirm:true. Re-run with confirm:true (files get a .bak backup first).')
        const cwd = cwdOf(exec)
        const result = auditFiles(cwd, args.path, 'all')
        const wanted = Array.isArray(args.finding_ids) && args.finding_ids.length ? new Set(args.finding_ids) : null
        const chosen = result.findings.filter((f) => AUTO_FIX_RULES.has(f.rule) && (!wanted || wanted.has(f.id)))
        if (!chosen.length) return 'No auto-fixable findings selected. Manual items (button text, input labels, heading order, contrast) need a human edit.'
        const res = applyFixes(cwd, chosen)
        const lines = [`## A11y fix — applied ${res.applied.length} fix(es) in ${res.touched.length} file(s)`]
        for (const f of res.applied) lines.push(`- ${f.id} — ${f.message}`)
        if (res.skipped.length) lines.push('', `Skipped ${res.skipped.length}:`, ...res.skipped.map((f) => `- ${f.id}: ${f.reason}`))
        if (res.touched.length) lines.push('', `Backups: ${res.touched.map((t) => `${t}.bak`).join(', ')}`)
        return lines.join('\n')
      },
    }),
  )

  disposers.push(
    registerTool(ctx, {
      name: 'a11y_report',
      description: 'Summarize an accessibility audit by severity and rule with the score. Pass out to also write the Markdown report to a file inside the workspace.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'File or directory to audit' },
          out: { type: 'string', description: 'Optional output .md file (relative to workspace)' },
        },
      },
      async execute(args, exec) {
        const cwd = cwdOf(exec)
        const result = auditFiles(cwd, args.path, 'all')
        const byRule = {}
        const bySev = { critical: 0, serious: 0, moderate: 0 }
        for (const f of result.all) {
          byRule[f.rule] = (byRule[f.rule] ?? 0) + 1
          bySev[f.severity] += 1
        }
        const lines = ['## A11y report', '', `Files: ${result.files}, findings: ${result.all.length}, score: ${result.score}/100`, '']
        lines.push(`Critical: ${bySev.critical} · Serious: ${bySev.serious} · Moderate: ${bySev.moderate}`, '')
        lines.push('| rule | count |', '| --- | --- |')
        for (const [rule, n] of Object.entries(byRule).sort((a, b) => b[1] - a[1])) lines.push(`| ${rule} | ${n} |`)
        if (args.out) {
          const outFile = path.resolve(cwd, args.out)
          if (!path.resolve(outFile).startsWith(path.resolve(cwd))) throw new Error('out must stay inside the workspace.')
          writeFileSync(outFile, formatAudit(result, 'markdown'), 'utf8')
          lines.push('', `Report written to ${args.out} (score ${scoreFindings(result.all)}/100).`)
        }
        return lines.join('\n')
      },
    }),
  )

  disposers.push(
    registerCommand(ctx, {
      name: 'a11y',
      description: 'Audit HTML/JSX/Vue/Svelte for accessibility issues. /a11y <path> [--fix]',
      input: '<path> [--fix]',
      handler: async (raw, invocation) => {
        const cwd = workspacePath(invocation)
        const parts = String(raw ?? '').split(/\s+/).filter(Boolean)
        if (!parts.length) throw new Error('Usage: /a11y <file-or-dir> [--fix]')
        const fix = parts.includes('--fix')
        const target = parts.find((p) => !p.startsWith('--'))
        const result = auditFiles(cwd, target, 'all')
        if (!fix) {
          const top = result.findings.slice(0, 10).map((f) => `- [${f.severity}] ${f.rule} ${f.file}:${f.line} (${f.wcag})`).join('\n')
          return [`A11y: ${result.files} file(s), score ${result.score}/100, ${result.findings.length} finding(s).`, top, result.findings.length > 10 ? `…and ${result.findings.length - 10} more.` : '', result.findings.length ? 'Run /a11y <path> --fix to apply automatic fixes.' : ''].filter(Boolean).join('\n')
        }
        const chosen = result.findings.filter((f) => AUTO_FIX_RULES.has(f.rule))
        if (!chosen.length) return 'Nothing auto-fixable.'
        const res = applyFixes(cwd, chosen)
        return `A11y fix: applied ${res.applied.length} fix(es) in ${res.touched.length} file(s). Backups: ${res.touched.map((t) => `${t}.bak`).join(', ') || 'none'}`
      },
    }),
  )

  return () => {
    for (const dispose of disposers) {
      try { dispose?.() } catch { /* best effort */ }
    }
  }
}