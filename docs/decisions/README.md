# Architecture Decision Records

This directory records significant architectural decisions for Zephyr Weather.

## Convention

- **Filename**: `NNNN-short-title.md` (e.g. `0001-track-ios-pods-in-git.md`), zero-padded sequential numbers.
- **Status**: one of `proposed`, `accepted`, `superseded`, `deprecated`.
- **Required sections**: Context, Decision, Consequences, Alternatives Considered.
- Use [`0000-template.md`](0000-template.md) for new records.

## Records

| # | Title | Status |
| --- | --- | --- |
| [0001](0001-government-only-radar.md) | Radar and satellite imagery comes only from government sources | accepted |
| [0002](0002-national-first-provider-policy.md) | National weather service first, global models augment | accepted |
| [0003](0003-track-ios-pods.md) | `ios/Pods` is committed | accepted |
