# dsh-a11y-audit 无障碍体检

**在用户（或审计方）发现之前，先把无障碍问题抓出来。**

把 HTML、JSX、TSX、Vue 或 Svelte 文件/目录交给它：跑一组高信号的静态规则，每条发现都写明违反的 **WCAG** 条款、`file:line` 和修复片段，给出页面评分，机械可改的自动修，改前 `.bak` 备份。

- **零配置、零 API Key。** 纯静态分析，离线可用。
- **结论可执行。** 每条：严重级别、WCAG 编号、行号、当前代码、建议代码。
- **写入安全。** `a11y_fix` 必须 `confirm:true`，每个被改文件先备份。

## 安装

```bash
dsh plugin --profile web add dsh-a11y-audit
```

## 规则

| 规则 | 级别 | WCAG | 自动修 |
| --- | --- | --- | --- |
| `img-missing-alt` | Critical | 1.1.1 非文本内容 | ✅ 补 `alt=""` |
| `button-no-name` | Critical | 4.1.2 名称、角色、值 | 手动 |
| `html-missing-lang` | Serious | 3.1.1 页面语言 | ✅ 补 `lang="en"` |
| `input-no-label` | Serious | 3.3.2 标签或说明 | 手动 |
| `tabindex-positive` | Serious | 2.4.3 焦点顺序 | ✅ 改 `tabindex="0"` |
| `autoplay-no-controls` | Serious | 1.4.2 音频控制 | ✅ 补 `controls` |
| `color-contrast` | Serious | 1.4.3 对比度（最低） | 手动 |
| `heading-skip` | Moderate | 1.3.1 信息和关系 | 手动 |
| `a-empty-href` | Moderate | 2.4.4 链接目的 | ✅ 占位 href |
| `iframe-no-title` | Moderate | 4.1.2 名称、角色、值 | ✅ 补 `title` |

**分数** = 100 − Critical×12 − Serious×6 − Moderate×2（最低 0）。

## 工具

| 工具 | 输入 | 输出 |
| --- | --- | --- |
| `a11y_audit` | `path`、`level?`、`format?` | Markdown 或 JSON 报告：评分、WCAG、file:line、修复片段 |
| `a11y_fix` | `path`、`finding_ids?[]`、`confirm` | 自动修复并写 `.bak` 备份 |
| `a11y_report` | `path`、`out?` | 按级别和规则汇总，可写出 Markdown 报告 |

## 命令

```
/a11y src/pages
/a11y src/pages/index.html --fix
```

## 安全说明

- 没有 `confirm:true` 绝不写文件；每个被改文件先备份 `.bak`。
- `a11y_report` 的 `out` 必须位于工作区内。
- 零依赖、不联网、无遥测。

如果它帮你省了一次评审，⭐ [github.com/liuhange789/dsh-a11y-audit](https://github.com/liuhange789/dsh-a11y-audit)

MIT © liuhange