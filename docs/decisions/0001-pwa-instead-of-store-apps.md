# 0001: An installable web app instead of App Store / Play Store apps

- Status: Accepted (2026-11-23)

## Context
The goal is iOS, Android and the web at **$0**. Publishing to the App Store costs $99/yr and Google Play $25. Free iOS installs from Xcode stop working after 7 days and can't receive push notifications. Expo Go is a development tool, not something to use every day.

## Decision
Ship v1 as a single **installable web app (PWA)** that works on iOS, Android and desktop. No store apps and no APKs in v1.

## Consequences
- $0. One codebase. The website is the full app.
- iOS push notifications work for apps added to the home screen (iOS 16.4 or later). No home-screen widgets.
- The source logic lives in `packages/core`, so it can be reused if store apps are built later. Only the screens would be rewritten.
