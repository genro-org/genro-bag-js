# Python/JavaScript alignment

Implemented against genro-bag Python 0.22.0. The runtime differences remain
intentional: callbacks may return values or Promises, Web Storage replaces
process environment variables, and there is no DataChangeCollector.

## Release dependency

Bag JS 0.4.0 uses the published TYTX `v0.15.0` Git tag over HTTPS. The lockfile
pins its commit; no sibling checkout is required. TYTX exposes the public
`getRegisteredType(suffix)` API and supports the Node 18 runtime declared by
this package. Install with `npm ci` for development. `UuidResolver` selects
Node crypto or browser Web Crypto through a conditional import; its API
remains synchronous on both runtimes.

## Registered Bag classes

```js
import { Bag } from '@genrojs/bag';
import { registerClass } from '@genrojs/tytx';

class SourceBag extends Bag {
    static tytxSuffix = 'SOURCE';
}
registerClass(SourceBag);
```

Python registers its counterpart with `__tytx_suffix__ = 'SOURCE'`. Each
runtime constructs its own class. Bag itself owns `X`; a registered subclass
must own a distinct suffix. Registration uses exact constructors.

`SourceBag.fromTytx(data)` reconstructs a SourceBag root and retains mixed
branch types. JSON and MessagePack support normal and compact Bag rows.
Bags also travel inside ordinary TYTX objects and arrays. Legacy subclasses
that inherit `X` retain the Python root-class factory behavior for `X` branches.

Unknown or missing parents throw `BagSerializationError` instead of moving
children to the root. An unknown empty marker without descendants can still
be indistinguishable from ordinary text. MessagePack scalar strings are not
indiscriminately decoded as structural markers.

## Tags and attribute queries

`update(otherBag)` copies `nodeTag` and `xmlTag` on inserted nodes. On collisions,
non-null incoming tags win; null tags retain the destination metadata. This
also applies to recursive merges. JSON and TYTX round-trips retain `nodeTag`.

`getItem('node?')` returns all attributes as an object. `node?a` returns one
attribute, and `node?a&b` returns an array in the requested order. Attribute
resolvers are resolved using their own parameters, without passing attributes
from the containing node. A query returns immediately if all values are
synchronous; otherwise it returns a Promise of the complete result. Rejected
resolver Promises reject the query. Static reads return resolver objects intact.

## Resolver descriptions

TYTX, JSON and XML carry Python's `::RSLV:` descriptions. JSON node objects
use `resolver`; XML uses `_resolver`. Resolver-valued attributes use the same
marker. Reading a format does not call `load()`. Resolver caches are not
serialized as independent data branches.

Register JS counterparts explicitly, with adapters for argument naming and
runtime differences. The module and name identify a wire type; they never
cause dynamic imports or code evaluation.

The description has the form of Python `BagResolver.serialize`. `kwargs`
holds every parameter of the resolver, defaults included: the class defaults
(`classKwargs`) in their order, then the extra constructor kwargs. The names
are the Python names: `cacheTime` is written as `cache_time`, `readOnly` as
`read_only`. To get the same bytes as Python, declare `classKwargs` with the
same keys in the same order as the Python `class_kwargs`. A value that the
`encode` adapter returns replaces the parameter at its place.
`tests/fixtures/resolver-payloads.json` holds payloads written by genro-bag.

```js
import { BagResolver, registerResolver } from '@genrojs/bag';

class NumberResolver extends BagResolver {
    load(options) { return options.number; }
}
registerResolver(NumberResolver, {
    module: 'myapp.resolvers',
    name: 'NumberResolver',
    encode: resolver => ({ kwargs: { number: resolver._kw.number } }),
    decode: ({ kwargs }) => new NumberResolver({ number: kwargs.number }),
});
```

Adapters must construct inert resolvers. `encode` returns JSON-compatible
`args` and `kwargs`; callbacks and non-JSON parameter objects cannot travel.
Unregistered JS resolver instances fail explicitly when serialized.

Unknown descriptions become `ServerSideResolver` instances. Their read-only
`payload` preserves the exact received marker, including whitespace and
signatures. Signed tokens become `ServerSideResolver` instances even if their
class has a JS counterpart: the browser has no signing key and does not
authenticate them. They travel unchanged back to the server, which verifies
signature and expiry.

A `ServerSideResolver` runs on the server. Its `load()` sends the exact payload
and the read-time kwargs to the function given to
`ServerSideResolver.setTransport(fn)`; `fn(payload, kwargs)` returns the value
or a Promise. The application sets it, for example to an RPC of the page.
Without a transport, `load()` throws `BagSerializationError`. The cache policy
(`cache_time`, `read_only`) is read from the description, as legacy GenroPy
reads `cacheTime`; it changes only the client cache.

## Signed resolver tokens

As in genro-bag, a key signs the resolver description: `encodeResolver(resolver,
key, expiresIn)` compresses the JSON with zlib and signs it with
`@genrojs/toolbox` `sign()`. `decodeResolver(value, key)` verifies, decompresses
and rebuilds a registered class; an unregistered class raises
`BagSerializationError`. `bag.toTytx('json', false, key)` and
`Bag.fromTytx(text, {signKey: key})` sign and verify every resolver of the Bag.
`signResolvers(key, fn, expiresIn)` signs every Bag written through the TYTX
registry while `fn` runs, for example a Bag in the value of an RPC answer. It
maps to the Python `with sign_resolvers(key):` block; `fn` must be synchronous.

The existing XML API emits fragments; wrap them in `<GenRoBag>...</GenRoBag>`
for a round-trip with Python (which recognizes that wrapper). JS `fromXml`
reads the children of the document element.

## Web Storage conversion

```js
new StorageResolver({
    key: 'preferences.zoom', storageType: 'local', dtype: 'L', defaultValue: '100',
});
```

The existing `storageType: 'local' | 'session'` selects the backend. `dtype`
optionally converts the string or non-null default through TYTX. With no dtype,
values retain the original behavior; null defaults remain null. Invalid numeric
strings throw instead of returning a partially parsed number. No separate
LocalStorageResolver, SessionStorageResolver or EnvResolver is introduced.

## Verification

- `npm test`: existing JS tests and new alignment contracts.
- `node --test js/test/test_registry.js js/test/test_registry_lookup.js` in TYTX.
- `python -m pytest tests/cross-lang`: requires Python 3.11+, pytest, msgpack,
  and the current Python genro-bag, genro-tytx and genro-toolbox packages.
  The alignment bridge checks mixed branch identities inside JS and Python,
  resolver counterparts, and signed payloads verified on return to Python.

## Legacy JavaScript digest calls

The signature remains `digest(what, condition, asColumns)`. For compatibility
with legacy JavaScript callers, a boolean second argument is interpreted as
`asColumns`, with no filter, and emits a `console.warn` deprecation notice.
Migrate `digest(what, true)` to `digest(what, null, true)` (and likewise for
`false`). Callable filters retain their existing behavior and do not warn.
The `columns()` helper already uses the explicit three-argument form.

## JavaScript items contract

`Bag.items()` returns an ordered array of `{key, value}` objects, matching
legacy JavaScript Bag. Values are resolved through `getValue()` and nested
Bags retain their identity. This differs from Python's key/value pairs.

## JavaScript update contract

`update(source, mode, reason, ignoreNone=false)` retains the legacy JavaScript
positional contract. With `mode='static'`, incoming resolvers are preserved and
not executed, including newly inserted nodes. Otherwise their results are
copied; an incoming resolved result replaces a destination resolver. Nested
Bags merge recursively unless the incoming `__replace` marker requests
replacement. The marker is consumed and `reason` is propagated to events.
Null values overwrite existing values by default. The previous standalone
`ignoreNone` extension is now explicitly the fourth argument, not the mode.
This JS signature intentionally differs from Python's `resolved` flag.

Unlike the historical implementation, insertion does not drop static resolvers.
This repairs the lazy-copy contract instead of retaining that historical bug.

## Constructor null attributes

`BagNode` accepts `removeNullAttributes` as its eighth constructor argument,
matching Python's `_remove_null_attributes` position and default (`true`).
Default construction removes null attributes; passing `false` preserves them.
Zero, false and empty strings are preserved in either mode. `Bag.setItem`
forwards its existing null-removal option when constructing a new node as well
as when updating one. This is an optional argument and a propagation bug fix,
not a new default policy. See `constructor-null-attributes.test.js`.


## Passive resolvers and application scheduling

Bag does not own a scheduler in either language. Resolver `interval` and
`reactive` options and subscription `timer` / `interval` options raise TypeError.
`reset()` only invalidates the cache, with no refresh argument. Attachment,
attribute changes and TTL expiry do not start background loads. Node attributes
override resolver defaults on the next read, for declared parameters only;
explicit call parameters have the highest priority and make a one-off read that
is never cached. Applications schedule polling and publish results with
`setItem` when observers need a mutation event. See the
[migration note](migration-ingestion.md#no-internal-scheduling).
