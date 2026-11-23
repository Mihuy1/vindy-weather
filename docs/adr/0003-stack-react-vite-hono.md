# React + Vite and Hono, not Expo

The app is React + Vite with vite-plugin-pwa, and the backend is Hono. Everything is TypeScript in pnpm workspaces, so the frontend and the backend share adapter code and API types (`hc<AppType>`). Expo was rejected despite the iOS/Android goal: v1 is a web app (see [0001](0001-pwa-instead-of-store-apps.md)), Expo's installable-web-app support is an afterthought, and its maps are painful on the web.

## Considered Options

- **Flutter:** weaker on the web, and it can't share code with a TypeScript backend.
- **Kotlin Multiplatform:** web support is immature.
- **SvelteKit:** good, but if store apps come later, React shares more with React Native.
