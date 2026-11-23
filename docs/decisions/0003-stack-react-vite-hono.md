# 0003: Stack: React + Vite (PWA), Hono, TypeScript, pnpm workspaces

- Status: Accepted (2026-11-23)

## Decision
- **Frontend:** React + Vite + TypeScript + vite-plugin-pwa.
- **Backend:** Hono with zod validation. The frontend uses Hono's typed client (`hc<AppType>`), so the API types are shared end to end.
- **Shared code:** `packages/core`, plain TypeScript source adapters with no runtime-specific APIs.
- **Tooling:** pnpm workspaces and Vitest. GitHub Actions runs CI (private repo for now).
- **Radar (after v1):** MapLibre GL JS.

## Alternatives considered
- **Expo / React Native for web:** installable-web-app support is an afterthought and maps are painful. Only worth it once store apps are planned.
- **Flutter:** weaker on the web and can't share code with a TypeScript backend.
- **Kotlin Multiplatform:** web support is immature.
- **SvelteKit:** nice, but if store apps come later, React shares more with React Native.
- **A plain Worker `fetch` handler or itty-router:** no typed client.
- **Turborepo or Nx:** not worth it for three packages.
