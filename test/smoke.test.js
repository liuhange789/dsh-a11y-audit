import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply, name, inject } from '../src/index.js'
import { auditFiles, auditText, contrastRatio, parseColor, scoreFindings } from '../src/core/a11y.js'

function mockCtx() {
  const tools = new Map()
  const commands = new Map()
  return {
    tools, commands,
    ctx: {
      log() {},
      tools: { register: (d) => { tools.set(d.name, d); return () => tools.delete(d.name) } },
      commands: { register: (d) => { commands.set(d.name, d); return () => commands.delete(d.name) } },
    },
  }
}

const PAGE = `<html>
<body>
<h2>Title</h2>
<h4>Skipped level</h4>
<img src="a.png">
<button></button>
<input type="text" placeholder="Name">
<a href="">click</a>
<a href="#">top</a>
<iframe src="x.html"></iframe>
<video autoplay src="v.mp4"></video>
<div tabindex="2">x</div>
<div style="color:#777;background:#888">low contrast</div>
</body>
</html>
`

test('plugin contract: 3 tools + 1 command', () => {
  const { ctx, tools, commands } = mockCtx()
  const dispose = apply(ctx)
  assert.equal(name, 'dsh-a11y-audit')
  assert.deepEqual([...inject].sort(), ['commands', 'tools'])
  assert.deepEqual([...tools.keys()].sort(), ['a11y_audit', 'a11y_fix', 'a11y_report'])
  assert.deepEqual([...commands.keys()], ['a11y'])
  dispose()
  assert.equal(tools.size, 0)
})

test('auditText: finds every rule class with WCAG reference and fix snippet', () => {
  const findings = auditText('index.html', PAGE)
  const rules = findings.map((f) => f.rule).sort()
  for (const expected of ['a-empty-href', 'autoplay-no-controls', 'button-no-name', 'color-contrast', 'heading-skip', 'html-missing-lang', 'iframe-no-title', 'img-missing-alt', 'input-no-label', 'tabindex-positive']) {
    assert.ok(rules.includes(expected), `missing rule ${expected}; got ${rules.join(', ')}`)
  }
  assert.equal(rules.filter((r) => r === 'a-empty-href').length, 2)
  for (const f of findings) {
    assert.match(f.wcag, /^WCAG \d\.\d\.\d /)
    assert.ok(f.line >= 1)
    assert.ok(f.fix && f.fix.length > 0)
    assert.equal(f.id, `index.html:${f.line}:${f.rule}`)
  }
  const img = findings.find((f) => f.rule === 'img-missing-alt')
  assert.equal(img.severity, 'critical')
  assert.match(img.fix, /<img alt=""/)
  assert.equal(img.line, 5)
})

test('score: 100 − Critical×12 − Serious×6 − Moderate×2', () => {
  const findings = auditText('index.html', PAGE)
  const count = (s) => findings.filter((f) => f.severity === s).length
  assert.equal(count('critical'), 2)
  assert.equal(count('serious'), 5)
  assert.equal(count('moderate'), 4)
  assert.equal(scoreFindings(findings), 100 - 2 * 12 - 5 * 6 - 4 * 2)
  assert.equal(scoreFindings([]), 100)
})

test('contrast math: black on white is 21:1, #777 on #888 is below 4.5', () => {
  assert.equal(Math.round(contrastRatio(parseColor('#000'), parseColor('#fff'))), 21)
  assert.ok(contrastRatio(parseColor('#777'), parseColor('#888')) < 4.5)
  assert.equal(parseColor('rgb(0, 0, 0)').join(','), '0,0,0')
})

test('a11y_fix: refuses without confirm, then applies auto-fixes with .bak backup', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-a11y-audit-'))
  try {
    await writeFile(path.join(dir, 'index.html'), PAGE)
    const { ctx, tools, commands } = mockCtx()
    apply(ctx)
    const exec = { agent: { cwd: dir } }
    const audit = await tools.get('a11y_audit').execute({ path: 'index.html' }, exec)
    assert.match(audit, /score/)
    assert.match(audit, /WCAG 1\.1\.1/)

    await assert.rejects(() => tools.get('a11y_fix').execute({ path: 'index.html', confirm: false }, exec), /confirm/)
    const fixed = await tools.get('a11y_fix').execute({ path: 'index.html', confirm: true }, exec)
    assert.match(fixed, /applied \d+ fix/)
    const after = await readFile(path.join(dir, 'index.html'), 'utf8')
    assert.match(after, /<img alt="" src="a\.png">/)
    assert.match(after, /<html lang="en">/)
    assert.match(after, /tabindex="0"/)
    assert.match(after, /<iframe title="Embedded content"/)
    assert.ok(existsSync(path.join(dir, 'index.html.bak')))
    assert.equal(await readFile(path.join(dir, 'index.html.bak'), 'utf8'), PAGE)

    const result = auditFiles(dir, 'index.html', 'all')
    assert.ok(result.findings.every((f) => !['img-missing-alt', 'html-missing-lang', 'tabindex-positive', 'iframe-no-title', 'autoplay-no-controls'].includes(f.rule)))

    const report = await tools.get('a11y_report').execute({ path: 'index.html', out: 'report.md' }, exec)
    assert.match(report, /A11y report/)
    assert.ok(existsSync(path.join(dir, 'report.md')))

    const cmd = await commands.get('a11y').handler({ rawInput: 'index.html', agent: { cwd: dir } })
    assert.equal(cmd.kind, 'success')
    assert.match(cmd.text, /score/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})