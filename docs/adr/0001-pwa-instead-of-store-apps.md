# An installable web app instead of App Store / Play Store apps

v1 ships as one installable web app (PWA) for iOS, Android and desktop, with no store apps, because the project has to cost $0. The App Store costs $99/yr and Google Play $25. Free iOS installs from Xcode stop working after 7 days and can't receive push notifications.

## Considered Options

- **Expo Go / free Xcode installs:** development tools, not something to use every day.
- **Android install files (APKs):** cover only Android, and mean a second codebase.

## Consequences

- No home-screen widgets.
- iOS push notifications only work once the app is added to the home screen (iOS 16.4 or later).
- The source logic in `packages/core` can be reused if store apps are built later.
