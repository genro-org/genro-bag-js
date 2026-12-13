// Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { SignatureError, verifyBytes } from '@genrojs/toolbox';
import { toTytx } from '@genrojs/tytx';
import {
    Bag, BagResolver, BagSerializationError, RESOLVER_MARKER, ServerSideResolver,
    decodeResolver, encodeResolver, registerResolver, signResolvers,
} from '../src/index.js';

class NumberResolver extends BagResolver {
    load() { return this._kw.number; }
}
registerResolver(NumberResolver, {
    module: 'tests.fixtures',
    name: 'NumberResolver',
    encode: resolver => ({ kwargs: { number: resolver._kw.number } }),
    decode: ({ kwargs }) => new NumberResolver({ number: kwargs.number }),
});

// encode_resolver(NumberResolver(number=7), "secret") of genro_bag (Python),
// with cache_time 30 and read_only False in the class defaults.
const PYTHON_TOKEN = '::RSLV:eJxFjEsKwzAMRK8StC6l0EUhh-ii21KM4ihpqGyDZfdDyN0jhUB3mpmnN0MmSfym7ELqKxO0DRSSIsdh-paqKxyaP-QZRYy51tBRvu29MZhHW-4PvV-fPc3g0T_JlSmY-nzaZNi7FPmnxYAsZM_iOhy1iJVZc9z0mi_LsgJcTTb-..d8hTRNJfwD4zAzUkrM9CKi_8HbC3dpNEKbwIZthbnys';
const TOKEN = /::RSLV:([A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+)/g;

afterEach(() => ServerSideResolver.setTransport(null));

test('load sends the exact payload and the read-time kwargs through the transport', async () => {
    const calls = [];
    ServerSideResolver.setTransport(async (payload, kwargs) => {
        calls.push([payload, kwargs]);
        const answer = new Bag();
        answer.setItem('child', 1);
        return answer;
    });
    const bag = new Bag();
    bag.setItem('remote', decodeResolver(PYTHON_TOKEN));
    const value = await bag.getItem('remote');
    assert.equal(value.getItem('child'), 1);
    assert.deepEqual(calls, [[PYTHON_TOKEN, {}]]);
});

test('a ServerSideResolver without transport fails explicitly', () => {
    const bag = new Bag();
    bag.setItem('remote', decodeResolver(PYTHON_TOKEN));
    assert.throws(() => bag.getItem('remote'), BagSerializationError);
});

test('the cache policy comes from the description, signed or not', () => {
    const signed = decodeResolver(PYTHON_TOKEN);
    assert.ok(signed instanceof ServerSideResolver);
    assert.equal(signed.cacheTime, 30);
    assert.equal(signed.readOnly, false);
    const plain = decodeResolver('::RSLV:{"resolver_module": "server", "resolver_class": "Only", "args": [], "kwargs": {}}');
    assert.ok(plain instanceof ServerSideResolver);
    assert.equal(plain.cacheTime, 0);
    assert.equal(plain.readOnly, true);
});

test('a ServerSideResolver encodes back to its exact payload', () => {
    assert.equal(encodeResolver(decodeResolver(PYTHON_TOKEN)), PYTHON_TOKEN);
    assert.equal(encodeResolver(decodeResolver(PYTHON_TOKEN), 'other-key'), PYTHON_TOKEN);
});

test('a key verifies and decompresses a Python token', () => {
    const resolver = decodeResolver(PYTHON_TOKEN, 'secret');
    assert.ok(resolver instanceof NumberResolver);
    assert.equal(resolver.load(), 7);
});

test('a changed token, another key and an unsigned payload are refused', () => {
    const body = PYTHON_TOKEN.slice(RESOLVER_MARKER.length);
    const changed = RESOLVER_MARKER + 'A' + body.slice(1);
    assert.throws(() => decodeResolver(changed, 'secret'), SignatureError);
    assert.throws(() => decodeResolver(PYTHON_TOKEN, 'another'), SignatureError);
    const unsigned = encodeResolver(new NumberResolver({ number: 7 }));
    assert.throws(() => decodeResolver(unsigned, 'secret'), SignatureError);
});

test('a signed JS token is the compressed description, as in Python', () => {
    const token = encodeResolver(new NumberResolver({ number: 7 }), 'secret');
    const raw = inflateSync(verifyBytes(token.slice(RESOLVER_MARKER.length), 'secret'));
    assert.deepEqual(JSON.parse(raw.toString('utf8')), {
        resolver_module: 'tests.fixtures', resolver_class: 'NumberResolver', args: [],
        kwargs: { cache_time: 0, read_only: false, retry_policy: null, as_bag: null, number: 7 },
    });
    assert.equal(decodeResolver(token, 'secret').load(), 7);
});

test('signResolvers signs a Bag nested in a plain TYTX value', () => {
    const bag = new Bag();
    bag.setItem('n', new NumberResolver({ number: 7 }));
    const signed = signResolvers('secret', () => toTytx({ id: '1', value: bag }));
    const tokens = [...signed.matchAll(TOKEN)];
    assert.equal(tokens.length, 1);
    assert.equal(decodeResolver(RESOLVER_MARKER + tokens[0][1], 'secret').load(), 7);
    assert.equal([...toTytx({ id: '1', value: bag }).matchAll(TOKEN)].length, 0);
    assert.throws(() => signResolvers('', () => null), RangeError);
});

test('toTytx and fromTytx sign and verify with a key', () => {
    const bag = new Bag();
    bag.setItem('n', new NumberResolver({ number: 7 }));
    const wire = bag.toTytx('json', 'secret');
    assert.equal(Bag.fromTytx(wire, { signKey: 'secret' }).getItem('n'), 7);
    assert.throws(() => Bag.fromTytx(wire, { signKey: 'another' }), SignatureError);
    assert.throws(() => Bag.fromTytx(bag.toTytx(), { signKey: 'secret' }), SignatureError);
});

test('setTransport accepts only a function or null', () => {
    assert.throws(() => ServerSideResolver.setTransport('rpc'), TypeError);
});
