# Changelog

## 0.15.0 — 2026-12-22

- `Bag._nodeFlattener` accepts an optional synchronous `condition` predicate
  (#23). A rejected node and its descendants are skipped before encoding.
  Without a predicate, traversal and the wire format stay unchanged.

## 0.14.0 — 2026-12-13

- Breaking: `toTytx` has no compact mode. `toTytx(transport, compact,
  signKey, expiresIn)` is now `toTytx(transport, signKey, expiresIn)`. See
  BREAKING_CHANGES.md.
- Breaking: `encodeResolver` writes every parameter of the resolver in
  `kwargs`, defaults included, with the Python names. The payload has the same
  bytes as genro-bag 0.32.0.
- The `.tytxl` format: a Bag as JSON lines (`docs/tytxl.md`). New exports:
  `toTytxl`, `fromTytxl`, `readTytxlBlocks`, `linesFromStream`.
- Requires `@genrojs/tytx` 0.16.5.

## 0.13.0 — 2026-12-11

- Breaking: `OpaqueResolver` is renamed `ServerSideResolver`, with no alias.
  `load()` sends the payload through the function given to
  `ServerSideResolver.setTransport(fn)`. See BREAKING_CHANGES.md.
- `encodeResolver(resolver, key, expiresIn)` compresses the description with
  zlib and signs it. `decodeResolver(value, key)` verifies and inflates it.
  The token format is the same as in genro-bag 0.31.0 (Python).
- `signResolvers(key, fn, expiresIn)` signs every resolver that `toTytx`
  encodes inside `fn`.
- New exports: `RESOLVER_MARKER`, `ServerSideResolver`, `signResolvers`.
- Requires `@genrojs/toolbox` 0.21.0. New dependency: `fflate`.

## 0.12.0 — 2026-11-01

- Resolver inputs are the declared parameters: undeclared node attributes no
  longer reach `load()` or reload the resolver (#74).
- `UrlResolver` reads `url`, `method`, `qs`, `body`, `timeout` and `transport`
  as declared parameters; before, `load()` read them from `_kw`, where they
  were never stored, so the URL was undefined.
- Read-time kwargs are a one-off read and no longer write the cache (#75).

## 0.11.1 — 2026-10-27

- Preserve the deletion reason in popNode, pop and delItem notifications.
  The reason no longer occupies the pathlist argument or corrupts nested paths.
  Regression coverage checks root and nested deletion events.

## 0.11.0 — 2026-10-14

- Align passive resolver behavior with Python: reject removed scheduling options, keep reset lazy, and let node attributes override resolver defaults. See the migration note.

- Constructor and `fillFrom` accept only dictionaries, arrays and null; default
  recursive conversion preserves typed leaves and rejects container cycles.
- Literal string labels and per-list padded `r_` labels replace path inference
  and older numbering. Preparation errors leave existing data unchanged.
- `fromTytx` handles ordinary JSON, generic typed data and explicitly marked Bags.
  `toTytx` marks Bag roots; `fromJson` is a deprecated alias, without node heuristics.
- MessagePack carries the registered Bag type; row parent paths are label arrays.
- Date/Decimal ingestion and Python/JS round trips have regression coverage.

Read [migration-ingestion.md](docs/migration-ingestion.md) for downstream actions.


## 0.10.3 — 2026-10-04

### Added

- Hand-written type declarations in `src/index.d.ts`, referenced from
  `src/index.js` with `@ts-self-types` and published to JSR and npm
  (`types` in `package.json`). No runtime change.

## 0.10.2 — 2026-10-03

### Fixed

- `toXml()` writes `Date` values as ISO 8601 text in UTC instead of
  `Date.toString()`, which depended on the local time zone
  ([#10](https://github.com/genro-org/genro-bag-js/issues/10)). A value at UTC
  midnight is written as a date (`1990-05-02`), a value on 1970-01-01 as a time
  (`09:30:00Z`), any other value as a datetime (`2026-10-03T09:30:00Z`).

## 0.10.1 — 2026-10-01

### Changed

- Published on npm as `@genrojs/bag`, alongside JSR `@genro/bag`.
- TYTX is imported as `@genrojs/tytx` (`^0.16.1`); `jsr.json` maps it to
  `jsr:@genro/tytx`. The `genro-tytx` alias of `@jsr/genro__tytx` and the
  `.npmrc` registry line are gone.
- Repository URLs point to `genro-org/genro-bag-js`.
- Releases publish to npm and JSR from the version tag (`publish.yml`).

## 0.10.0 — 2026-09-28

### Added

- Update and insert events carry a boolean `fired`
  ([#7](https://github.com/genro-org/genro-bag-js/issues/7)). A fired write
  (`setItem(path, value, ..., fired=true)`) produces its event with
  `fired: true`; every other write produces `fired: false`. Parent Bags receive
  the same value, like `reason`. The reset to `null` after a fired write stays
  silent. Intermediate nodes created by the write carry `fired: false`.
  `BagNode.setValue` takes `fired` as its seventh argument. Delete events are
  unchanged. Same field as the legacy GenroPy Bag (`'fired': _fired`).
