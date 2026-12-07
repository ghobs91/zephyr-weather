# 0003. `ios/Pods` is committed

- **Status:** accepted
- **Date:** 2026-12-07

## Context

This project is a React Native 0.86 / Expo SDK 57 app whose `ios/Podfile` is
deliberately non-standard: static frameworks, an iOS 16.4 deployment floor, extra
header search paths for Expo interop, and a hand-written `#ifndef` patch for
`fmt/base.h`. That patch is not expressible as a Podfile declaration, so
`pod install` is not a pure function of `Podfile.lock` in this repo — a
regenerated `Pods/` tree on a machine with a different CocoaPods/Expo state can
differ from the one the shipped build was produced with.

Xcode Cloud builds from a clean clone via `ios/ci_scripts/ci_post_clone.sh`, and
an EAS/Fastlane build on a developer machine must produce the same native graph
as CI, otherwise archive-time failures are machine-dependent.

## Decision

Track `ios/Pods/` in git and commit `pod install` output whenever pods change.
`ios/Pods` is intentionally **not** in `.gitignore`; `pod install` churn in
`git status` is expected and is part of the change.

## Consequences

- CI, EAS and local builds share one known-good dependency graph, including the
  `fmt` header patch.
- Large diffs on `pod install` and occasional merge conflicts in generated
  files; generated files must be reviewed for unintended Podfile-driven drift.
- `git status` is noisy after any `pod install` — this is by design, not a
  mistake to "clean up".
- Any change to `Podfile`, `Podfile.lock` or the pod versions is a reviewable
  diff rather than an invisible upward drift.

## Alternatives Considered

- **Gitignore `Pods/` and rely on `pod install`** — the standard practice, and it
  would work if the Podfile expressed everything. Given the in-tree `fmt` patch
  and Xcode Cloud's clean-clone constraints, it makes the build depend on
  transient CocoaPods state.
- **Vendor the patch as a maintenance fork or a patch-package step** — a cleaner
  long-term fix, but it requires a podspec re-architecture; out of scope here and
  not what the current release ships.
