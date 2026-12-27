# Design tools

The order of use and the rules are in [`AGENTS.md`](../AGENTS.md#ui-design-tools). This page records what is installed, where it came from, and the one-time setup.

## Installed skills

Each skill is committed twice with identical contents: `.agents/skills/` (Codex, Cursor) and `.claude/skills/` (Claude Code, Cursor). Cursor reads both folders and may list a skill twice.

| Skill | Source | Commit | License |
|---|---|---|---|
| `hallmark` | [nutlope/hallmark](https://github.com/nutlope/hallmark), `skills/hallmark` | `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` | MIT |
| `unslop` | [heydamir/unslop](https://github.com/heydamir/unslop), `skills/unslop` | `86c7e48a902b3ebab404a79489efdf16ae068773` | CC BY 4.0 |
| `hairline-create`, `hairline-adopt` | [lucasmarkes/hairline](https://github.com/lucasmarkes/hairline), `skills/` | `034f4bf9902c6adcf3cf39d82f85e6010cb4e094` | MIT |

The files are copied unmodified from those commits. The upstream `LICENSE` was added to the `unslop` and Hairline folders, because those projects keep it at the repository root.

**Credit:** unslop was created by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), [heydamir/unslop](https://github.com/heydamir/unslop), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep this credit in any copy or adaptation.

To update a skill, review the upstream changes, replace both copies, and change the commit above.

## 21st.dev

The server address is committed in `.cursor/mcp.json`, `.mcp.json` (Claude Code) and `.codex/config.toml`. There is no key in the repository. Each person signs in once in the browser:

- **Cursor:** turn on `21st` in the MCP settings and choose to sign in.
- **Claude Code:** open the project, approve the `21st` server, then run `/mcp` and authenticate.
- **Codex:** trust the project, then run `codex mcp login 21st` from the repository folder.

The free plan has a daily limit on copying component code. Components have no single license, so check each one before committing it.

## Things to know

- Do not run Hallmark's `install.mjs` or `install-hook.mjs`: they write to user-level agent folders and are not needed here.
- Hallmark's browser checks need Chrome and `puppeteer-core`. Without them it runs its static checks only.
- Hairline's `look.mjs` downloads `playwright-core` into a user cache folder the first time it runs.
- Hallmark ships its own tests and sample pages. When a test runner, linter or Tailwind is added, exclude `.agents/` and `.claude/` from what it scans.
