---
name: to-tickets
description: Break a spec issue, plan, or conversation into tracer-bullet vertical-slice GitHub tickets with blocking edges, each sized to fit in a single fresh context window.
disable-model-invocation: true
---

# To Tickets

Break a spec, plan, or conversation into **tickets**: tracer-bullet vertical slices, each declaring the tickets that **block** it.

## Process

### 1. Gather context

Work from whatever is already in the conversation. If the user passes a reference (an issue number, URL, or file path), fetch and read its full body and comments.

Before drafting, check:

- `GLOSSARY.md` — use the project's exact vocabulary and avoid every word on its _Avoid_ lists.
- `docs/architecture.md` and relevant `docs/adr/` files — respect existing architectural decisions and testing seams.
- The current state of the codebase in the area being touched, noting any prefactoring that would make the slices cleaner.

### 2. Draft tracer-bullet vertical slices

Break the work into **vertical slices** ("tracer bullets"):

- **Vertical, not horizontal:** Each ticket cuts a narrow, complete path through every layer it touches (API/UI → core/adapter → tests). Never create horizontal-only tickets like "add types" or "write parser with no caller".
- **Independently verifiable:** A completed slice is demoable or verifiable on its own. Ticket 1 is the thinnest end-to-end path that lands green and proves the riskiest technical or API assumption early.
- **Sized for one fresh context window:** Each slice is sized so a fresh agent session can implement it cleanly with TDD without context bloat.
- **Keep docs and fixtures with their ticket:** Each ticket updates the docs/ADRs for the decisions _it_ introduces and adds only the test fixtures _its_ tests need. Avoid trailing "docs only" or "tests only" tickets.
- **Explicit blocking edges (a DAG, not a flat list):** Only declare blockers that genuinely gate a ticket. Anything whose blockers are done sits on the **frontier** and can start immediately.
- **Prefactoring first:** If existing code needs a small structural prep step to make slices clean.

**Exception — wide refactors:** If a mechanical change (renaming a field, retyping a shared symbol) fans across the whole codebase so no vertical slice can land green, use **expand–contract** instead:

1. **Expand:** Add the new form beside the old so CI stays green.
2. **Migrate:** Move call sites over in small batches (per package/area), each batch its own ticket blocked by Expand.
3. **Contract:** Remove the old form once no callers remain, blocked by every Migrate ticket.

### 3. Quiz the user

Present the proposed breakdown as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first
- **What it delivers**: the end-to-end behaviour this ticket makes work

Ask the user:

- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct: does each ticket only depend on tickets that genuinely gate it?
- Should any tickets be merged or split further?

Iterate until the user approves the breakdown. Do **not** create issues before approval.

### 4. Publish to GitHub Issues

Publish the approved tickets in dependency order (blockers first) so later tickets can reference real issue numbers:

1. Create each ticket as a GitHub issue with the `ready-for-agent` label.
2. If the source was an existing spec issue:
   - Link each ticket as a **sub-issue** of the parent spec (via GitHub's sub-issues API if available) and include `Part of #<parent>` under `## Parent`.
   - Do **not** close or modify the parent spec issue.
3. Record blocking edges using GitHub's native blocked-by relationship where available; otherwise include the `## Blocked by` section in the body.

Use this issue template:

```markdown
## Parent

A reference to the parent issue on GitHub (if the source was an existing issue, otherwise omit this section).

## What to build

The end-to-end behaviour this ticket makes work, from the user's perspective, not layer-by-layer implementation.

## Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2

## Blocked by

- A reference to each blocking ticket, or "None (can start immediately)". Omit this section when blockers were set as native edges.
```

Avoid listing specific file paths or code snippets unless a decision-rich type shape, schema, or state machine is clearer than prose; file paths go stale as earlier PRs land.

### 5. Report the frontier

At the end, list the tickets currently on the **frontier** (no open blockers) so they can be picked up immediately — either in parallel by subagents or one PR at a time.
