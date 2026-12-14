# Agents

- The docs in [docs/](docs/README.md) are the source of truth. Use the terms in [GLOSSARY.md](GLOSSARY.md).
- Read the [test rules](docs/architecture.md#test-rules) before writing or changing a test. A test must catch a realistic bug in behaviour users or the API contract depend on; anything else doesn't get written.
- After implementation work and before the final review, run the [test reviewer](.claude/agents/test-reviewer.md) on your branch (base `main` unless told otherwise).
- Run `pnpm test`, `pnpm lint` and `pnpm typecheck` before handing work back.
