// Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0
// Contract: encodeResolver writes the payload of genro-bag (Python): every
// parameter of the resolver, defaults included, with the Python names, in the
// order of BagResolver.serialize. tests/fixtures/resolver-payloads.json is
// written by tests/cross-lang/resolver_payloads.py; test_resolver_payloads.py
// checks that genro-bag still writes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BagResolver, UuidResolver, decodeResolver, encodeResolver, registerResolver } from '../src/index.js';

const { cases } = JSON.parse(readFileSync(new URL('./fixtures/resolver-payloads.json', import.meta.url), 'utf8'));

/** Defined as CheckResolver in tests/cross-lang/resolver_payloads.py. */
class CheckResolver extends BagResolver {
    static classKwargs = { depth: 1, cacheTime: 0, readOnly: true };
    load() { return this._kw.depth; }
}

// The adapters return nothing: the payload comes from BagResolver.serialize.
registerResolver(UuidResolver, {
    module: 'genro_bag.resolvers.uuid_resolver', name: 'UuidResolver',
    encode: () => ({}), decode: () => new UuidResolver(),
});
registerResolver(CheckResolver, {
    module: 'resolver_payloads', name: 'CheckResolver',
    encode: () => ({}), decode: ({ kwargs }) => new CheckResolver({ depth: kwargs.depth }),
});

const CLASSES = { UuidResolver, CheckResolver };
const camelCase = name => name.replace(/_([a-z])/g, (_, char) => char.toUpperCase());

for (const caseItem of cases) {
    test(`payload equals genro-bag: ${caseItem.name}`, () => {
        const kwargs = Object.fromEntries(Object.entries(caseItem.kwargs)
            .map(([name, value]) => [camelCase(name), value]));
        const resolver = new CLASSES[caseItem.resolver_class](kwargs);
        assert.equal(encodeResolver(resolver), caseItem.payload);
    });
}

test('an adapter value replaces the parameter at its place', () => {
    class Renamed extends BagResolver {
        static classKwargs = { depth: 1, cacheTime: 0, readOnly: true };
    }
    registerResolver(Renamed, {
        module: 'resolver_payloads', name: 'Renamed',
        encode: () => ({ args: ['a'], kwargs: { depth: 5 } }), decode: () => new Renamed(),
    });
    assert.equal(encodeResolver(new Renamed()),
        '::RSLV:{"resolver_module":"resolver_payloads","resolver_class":"Renamed","args":["a"],'
        + '"kwargs":{"depth":5,"cache_time":0,"read_only":true}}');
});

test('a server resolver keeps the cache policy of the payload', () => {
    const payload = cases.find(caseItem => caseItem.name === 'check-overrides').payload
        .replace('"resolver_class":"CheckResolver"', '"resolver_class":"NotRegistered"');
    const resolver = decodeResolver(payload);
    assert.equal(resolver.constructor.name, 'ServerSideResolver');
    assert.equal(resolver.cacheTime, 60);
    assert.equal(resolver.readOnly, false);
});
