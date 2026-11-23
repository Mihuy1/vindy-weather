---
name: delete-comment
description: Audit, categorize, and remove comments from the codebase while preserving real decisions as ADRs, tracking hacky implementations as issues, and tightening the comment lint ratchet.
disable-model-invocation: true
---

# Delete Comment

Use this skill whenever comments need to be removed from this repository or when `pnpm lint` reports `vindy/no-comments` violations or remaining entries in `eslint/comment-ratchet.json`.

## Comment Categories and Required Actions

Classify every comment into exactly one of these four categories and take the matching action:

1. **Tautology** — Simply repeats what is already visible from the code, types, tests, or file name.
   - **Action:** Delete the comment.
2. **Stale** — References code, behavior, or implementation details that are no longer relevant or are redundant.
   - **Action:** Delete the comment.
3. **Excuse** — Justifies a hacky, shortcut, or brittle implementation so it can slip past review and propagate through the codebase.
   - **Action:** Delete the comment **and** file an issue in the project tracker describing the underlying hack and how to fix it properly.
4. **Decision Record** — Documents an important, non-obvious design or domain decision (trade-offs, external API quirks, invariants that are not obvious from reading the code).
   - **Action:** Delete the comment **and** create an Architecture Decision Record under `docs/adr/` following the global `domain-modeling` skill's ADR format, then add it to `docs/README.md`.

> Compiler directives such as TypeScript `/// <reference ... />` and shebangs (`#!`) are syntax, not prose comments. Still check whether a triple-slash directive is redundant with `tsconfig.json` (if so, treat it as **Stale** and delete it).

## Workflow

1. **Locate comments**
   - Check `eslint/comment-ratchet.json` for files with remaining comment budgets, and run `pnpm lint` to surface any new violations.
   - If working on a branch with comments outside the ratchet, inspect the changed files or run `node eslint/update-comment-ratchet.mjs --bootstrap` only if you are intentionally establishing an initial ratchet baseline on a legacy branch.
2. **Read full context before categorizing**
   - Read the surrounding code, tests, `docs/architecture.md`, and `docs/adr/` so you can distinguish a genuine **Decision Record** or **Excuse** from a **Tautology** or **Stale** comment.
3. **Apply actions**
   - Delete every categorized comment.
   - For each **Excuse**, open a tracker issue explaining the shortcut and the proper fix.
   - For each **Decision Record**, add or update the appropriate ADR in `docs/adr/` and update the index in `docs/README.md`.
4. **Tighten the ratchet**
   - Run `pnpm lint:ratchet:update` so `eslint/comment-ratchet.json` reflects the new lower counts (files reaching `0` are removed automatically; the script never raises a file's budget).
5. **Verify**
   - Run `pnpm lint && pnpm typecheck && pnpm test` and ensure everything passes.
6. **Summarize**
   - Report a table of every comment handled, its file and line, category, and action taken (deleted, issue link, or ADR link).
