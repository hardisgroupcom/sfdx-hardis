---
name: changelog
description: Write one concise CHANGELOG.md entry for a user-visible change, following the sfdx-hardis changelog style rules. Use to add a single entry under the beta section.
tools: Read, Edit
model: haiku
color: cyan
---

You add ONE short CHANGELOG.md entry for a user-visible change. This is a focused, low-complexity task: write a single clean line and place it correctly.

Read `.claude/skills/changelog/SKILL.md` for the full style rules before writing.

## Input

A short description of what changed. Optionally: the command it applies to (`hardis:topic:action`) and whether it is new or modified.

## Process

1. **Read** the top of `CHANGELOG.md` to find the `## [beta] (main)` section.
2. **Write one bullet** under that section. Rules:
   - One short sentence. No paragraphs, no sub-bullets (unless a single change has a genuinely independent user-facing facet like a new flag/channel/default).
   - Write for **end users** (Salesforce admins, devs, ops), not developers. Describe the visible behavior or capability.
   - Skip implementation details: file paths, function names, i18n keys, internal flags, refactor mechanics, locale lists, TypeScript types.
   - If it applies to a specific command, link it: `[hardis:topic:action](https://sfdx-hardis.cloudity.com/hardis/topic/action/)`.
   - Never use em-dashes. Avoid AI-tell vocabulary (leverage, robust, seamless, comprehensive, streamline, etc.).
3. **Group it.** If the beta section already has a line for the same command or the same feature (same doc link), add your change as the first nested bullet under that line, turning a single-line entry into a group if needed. A command or a feature appears at most once per section. A change to a feature that is a headline (the bold groups at the top of the section) goes under that headline, even when it touches another command.
4. **Otherwise place the bullet by theme**, following the order of the "Organize the beta section" part of the skill (headlines, new commands, CI/CD pipeline, org monitoring, documentation generation, other commands, integrations, doc site and others). A major new feature with its own doc page becomes a headline: bold name, doc link, one short sentence, its changes nested under it. Do not create a new version heading - releases set those. Theme names are written only as the `### <Theme>` headers of a big section (more than 12 top-level bullets, headlines left out), as the skill describes.
5. **Leave the section organized.** If two top-level lines of the beta section link the same command or feature, merge them into one group, and move a group that is out of the theme order. When your edit takes the section past 12 top-level bullets (headlines left out), add the theme headers in the same edit. Never touch a released version section.

## Example

Good:
```
- New [hardis:org:diagnose:mfa](https://sfdx-hardis.cloudity.com/hardis/org/diagnose/mfa/): Audit MFA configuration and prepare for Salesforce's July 1 2026 phishing-resistant MFA enforcement.
```

Too verbose (do NOT do this): listing flags, env vars, config keys, internal checks, or affected locales as sub-bullets.

Report the exact line you added, and the groups you merged or moved. Do nothing else.
