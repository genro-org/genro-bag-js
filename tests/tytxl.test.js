// Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0
// Contract: Bag.toTytxl, Bag.fromTytxl, Bag.readTytxlBlocks, linesFromStream.
// Translation of genro-bag tests/spec/test_tytxl.py. The format is in
// docs/tytxl.md; the parity cases shared with the other languages are in
// tytxl-fixtures.test.js.
//
// Scale
// 1. Writing         iterator of LF lines, header, __meta, __totalrows, root class
// 2. Canonical text  no spaces, UTF-8, float text
// 3. Reading         one block, nothing more read, count, end of input
// 4. Async input     Promise and async iterator, same rules
// 5. Signatures      signed round trip; missing, forged, expired; every block
// 6. Errors          line numbers beyond the fixture cases
// 7. toTytx          no compact mode; resolver payload JSON as Python writes it
// 8. linesFromStream UTF-8 bytes to lines (JS only)
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDecimal, getSubtypeDict, setSubtypeDict } from '@genrojs/tytx';
import { SignatureError, SignatureExpired } from '@genrojs/toolbox';
import {
    Bag, BagSerializationError, UuidResolver, linesFromStream, registerResolver,
} from '../src/index.js';
import { FIXTURE_DIR, FixtureSource, FixtureTyped, fixedClock, textLines } from './tytxl-fixtures.js';

const KEY = 'server-key';
const NOW = 1767225600;

// The wire identity and parameters of the Python UuidResolver, so that this
// library writes its description itself (genro-bag-js does not register it).
registerResolver(UuidResolver, {
    module: 'genro_bag.resolvers.uuid_resolver', name: 'UuidResolver',
    encode: () => ({ args: ['uuid4'], kwargs: { version: 'uuid4', cache_time: -1, read_only: false } }),
    decode: () => new UuidResolver(),
});

const sourceRegistered = () => {
    let before;
    beforeEach(() => {
        before = getSubtypeDict('X');
        setSubtypeDict('X', { ...before, FixtureSource });
    });
    afterEach(() => setSubtypeDict('X', before));
};

function sample() {
    const bag = new Bag();
    bag.setItem('a.b', createDecimal('1.5'));
    bag.setItem('c', 'text', { k: 1 });
    bag.getNode('c').nodeTag = 'field';
    return bag;
}

const textOf = (bag, options) => [...bag.toTytxl(options)].join('');

/** An iterator of lines that records how many lines were taken. */
class Lines {
    constructor(text) {
        this.lines = textLines(text);
        this.taken = 0;
    }

    [Symbol.iterator]() {
        return this;
    }

    next() {
        if (this.taken === this.lines.length) return { done: true, value: undefined };
        this.taken += 1;
        return { done: false, value: this.lines[this.taken - 1] };
    }
}

/** Async form of Lines. */
class AsyncLines {
    constructor(text) {
        this.lines = textLines(text);
        this.taken = 0;
    }

    [Symbol.asyncIterator]() {
        return this;
    }

    async next() {
        await null;
        if (this.taken === this.lines.length) return { done: true, value: undefined };
        this.taken += 1;
        return { done: false, value: this.lines[this.taken - 1] };
    }
}

const errorOf = (cls, message) => error => error instanceof cls && message.test(error.message);

// =============================================================================
// 1. Writing
// =============================================================================

describe('writing', () => {
    test('lines end with LF', () => {
        assert.deepEqual([...sample().toTytxl()], [
            '{"__cls":"Bag"}\n',
            '[[],"a",null,"::X",{}]\n',
            '[["a"],"b",null,"1.5::N",{}]\n',
            '[[],"c","field","text",{"k":1}]\n',
            '{"__totalrows":3}\n',
        ]);
    });

    test('iterator, not array', () => {
        const lines = sample().toTytxl();
        assert.equal(lines.next().value, '{"__cls":"Bag"}\n');
    });

    test('empty bag', () => {
        assert.equal(textOf(new Bag()), '{"__cls":"Bag"}\n{"__totalrows":0}\n');
    });

    test('meta only when given', () => {
        assert.ok(!textOf(new Bag()).includes('"__meta"'));
        assert.ok(textOf(new Bag(), { meta: {} }).startsWith('{"__cls":"Bag","__meta":{}}\n'));
    });

    test('meta values are typed', () => {
        const header = textOf(new Bag(), { meta: { n: createDecimal('2.5'), role: 'data' } }).split('\n')[0];
        assert.equal(header, '{"__cls":"Bag","__meta":{"n":"2.5::N","role":"data"}}');
    });

    describe('registered subclass', () => {
        sourceRegistered();
        test('subclass root', () => {
            assert.ok(textOf(new FixtureSource()).startsWith('{"__cls":"FixtureSource"}\n'));
        });
    });

    test('root of other suffix refused', () => {
        assert.throws(() => [...new FixtureTyped().toTytxl()],
            errorOf(BagSerializationError, /suffix 'FIXTYPED'/));
    });

    test('unregistered root refused', () => {
        assert.throws(() => [...new FixtureSource().toTytxl()],
            errorOf(BagSerializationError, /not in the TYTX subtype dictionary/));
    });
});

// =============================================================================
// 2. Canonical text
// =============================================================================

describe('canonical text', () => {
    test('no spaces and UTF-8', () => {
        const bag = new Bag();
        bag.setItem('città', 'a b', { x: [1, 2] });
        assert.equal(textOf(bag).split('\n')[1], '[[],"città",null,"a b",{"x":[1,2]}]');
    });

    test('float shortest text', () => {
        const bag = new Bag({ a: 0.1, b: 2.5 });
        assert.ok(textOf(bag).includes('"a",null,0.1,'));
        assert.ok(textOf(bag).includes('"b",null,2.5,'));
    });

    test('control characters escaped', () => {
        const bag = new Bag({ a: '\x01\n' });
        assert.ok(textOf(bag).includes('"\\u0001\\n"'));
    });
});

// =============================================================================
// 3. Reading
// =============================================================================

describe('reading', () => {
    test('round trip', () => {
        const [meta, bag] = Bag.fromTytxl(sample().toTytxl({ meta: { role: 'x' } }));
        assert.deepEqual(meta, { role: 'x' });
        assert.equal(bag.getItem('a.b').toString(), '1.5');
        assert.equal(bag.getNode('c').nodeTag, 'field');
        assert.equal(bag.getAttr('c', 'k'), 1);
    });

    test('meta null when absent', () => {
        const [meta, bag] = Bag.fromTytxl(new Bag().toTytxl());
        assert.equal(meta, null);
        assert.equal(bag.constructor, Bag);
        assert.equal(bag.length, 0);
    });

    describe('registered subclass', () => {
        sourceRegistered();
        test('class from header', () => {
            const [, bag] = Bag.fromTytxl(new FixtureSource({ a: 1 }).toTytxl());
            assert.equal(bag.constructor, FixtureSource);
        });
    });

    test('reads nothing after __totalrows', () => {
        const lines = new Lines(textOf(sample()) + 'not json\n');
        Bag.fromTytxl(lines);
        assert.equal(lines.taken, 5);
        assert.equal(lines.next().value, 'not json\n');
    });

    test('count stops after last block', () => {
        const lines = new Lines(textOf(sample()) + textOf(new Bag()) + 'rest\n');
        const blocks = [...Bag.readTytxlBlocks(lines, { count: 2 })];
        assert.equal(blocks.length, 2);
        assert.equal(lines.next().value, 'rest\n');
    });

    test('count zero reads nothing', () => {
        const lines = new Lines(textOf(new Bag()));
        assert.deepEqual([...Bag.readTytxlBlocks(lines, { count: 0 })], []);
        assert.equal(lines.taken, 0);
    });

    test('count null reads to end', () => {
        const text = textOf(sample(), { meta: { n: 1 } }) + '\n\n' + textOf(new Bag(), { meta: { n: 2 } }) + ' \n';
        const blocks = [...Bag.readTytxlBlocks(textLines(text))];
        assert.deepEqual(blocks.map(([meta]) => meta), [{ n: 1 }, { n: 2 }]);
    });

    test('count null on empty input', () => {
        assert.deepEqual([...Bag.readTytxlBlocks([])], []);
    });

    test('blocks are lazy', () => {
        const lines = new Lines(textOf(new Bag()) + textOf(new Bag()));
        const blocks = Bag.readTytxlBlocks(lines);
        blocks.next();
        assert.equal(lines.taken, 2);
    });

    test('line separators inside strings', () => {
        const bag = new Bag({ a: 'x y\u0085z' });
        const [, back] = Bag.fromTytxl(textLines(textOf(bag)));
        assert.equal(back.getItem('a'), 'x y\u0085z');
    });
});

// =============================================================================
// 4. Async input
// =============================================================================

describe('async input', () => {
    test('fromTytxl gives a Promise', async () => {
        const lines = new AsyncLines(textOf(sample(), { meta: { role: 'x' } }) + 'rest\n');
        const result = Bag.fromTytxl(lines);
        assert.ok(result instanceof Promise);
        const [meta, bag] = await result;
        assert.deepEqual(meta, { role: 'x' });
        assert.equal(bag.getItem('a.b').toString(), '1.5');
        assert.equal((await lines.next()).value, 'rest\n');
    });

    test('readTytxlBlocks gives an async iterator', async () => {
        const lines = new AsyncLines(textOf(sample()) + '\n' + textOf(new Bag(), { meta: { n: 2 } }));
        const blocks = [];
        for await (const block of Bag.readTytxlBlocks(lines)) blocks.push(block);
        assert.deepEqual(blocks.map(([meta]) => meta), [null, { n: 2 }]);
    });

    test('readTytxlBlocks async with count', async () => {
        const lines = new AsyncLines(textOf(new Bag()) + textOf(new Bag()) + 'rest\n');
        const blocks = [];
        for await (const block of Bag.readTytxlBlocks(lines, { count: 2 })) blocks.push(block);
        assert.equal(blocks.length, 2);
        assert.equal((await lines.next()).value, 'rest\n');
    });

    test('async errors have line numbers', async () => {
        const lines = new AsyncLines('{"__cls":"Bag"}\n\n[[],"a",null,1]\n');
        await assert.rejects(Bag.fromTytxl(lines),
            errorOf(BagSerializationError, /^line 3: row is not an array of 5 items$/));
    });

    test('async truncated', async () => {
        const lines = new AsyncLines('{"__cls":"Bag"}\n');
        await assert.rejects(Bag.fromTytxl(lines), errorOf(BagSerializationError, /^line 2: truncated input/));
    });
});

// =============================================================================
// 5. Signatures
// =============================================================================

function resolverBag() {
    const bag = new Bag();
    bag.setItem('id', new UuidResolver());
    bag.setItem('doc', 'text', { author: new UuidResolver() });
    return bag;
}

describe('signatures', () => {
    test('signed round trip', () => {
        const text = textOf(resolverBag(), { signKey: KEY, expiresIn: 60 });
        const [, bag] = Bag.fromTytxl(textLines(text), { signKey: KEY });
        assert.ok(bag.getNode('id').resolver instanceof UuidResolver);
        assert.ok(bag.getAttr('doc', 'author') instanceof UuidResolver);
    });

    test('signed payload is not plain JSON', () => {
        assert.ok(!textOf(resolverBag(), { signKey: KEY }).includes('resolver_module'));
    });

    test('missing signature', () => {
        assert.throws(() => Bag.fromTytxl(textLines(textOf(resolverBag())), { signKey: KEY }),
            errorOf(SignatureError, /^line 2: /));
    });

    test('missing signature in attribute', () => {
        const bag = new Bag();
        bag.setItem('doc', 'text', { author: new UuidResolver() });
        assert.throws(() => Bag.fromTytxl(textLines(textOf(bag)), { signKey: KEY }),
            errorOf(SignatureError, /^line 2: /));
    });

    test('forged signature', () => {
        const text = textOf(resolverBag(), { signKey: 'other-key' });
        assert.throws(() => Bag.fromTytxl(textLines(text), { signKey: KEY }),
            errorOf(SignatureError, /^line 2: Signature does not match/));
    });

    test('expired signature', () => {
        const text = fixedClock(NOW, () => textOf(resolverBag(), { signKey: KEY, expiresIn: 60 }));
        assert.throws(() => fixedClock(NOW + 61, () => Bag.fromTytxl(textLines(text), { signKey: KEY })),
            errorOf(SignatureExpired, /^line 2: /));
    });

    test('valid before expiry', () => {
        const text = fixedClock(NOW, () => textOf(resolverBag(), { signKey: KEY, expiresIn: 60 }));
        const [, bag] = fixedClock(NOW + 59, () => Bag.fromTytxl(textLines(text), { signKey: KEY }));
        assert.ok(bag.getNode('id').resolver instanceof UuidResolver);
    });

    test('key reaches every block', () => {
        const text = textOf(resolverBag(), { signKey: KEY }) + textOf(resolverBag(), { signKey: 'other' });
        const blocks = Bag.readTytxlBlocks(textLines(text), { signKey: KEY });
        blocks.next();
        assert.throws(() => blocks.next(), errorOf(SignatureError, /^line 6: /));
    });

    test('without a key, signed tokens stay opaque', () => {
        const text = textOf(resolverBag(), { signKey: KEY });
        const [, bag] = Bag.fromTytxl(textLines(text));
        assert.equal(bag.getNode('id').resolver.constructor.name, 'ServerSideResolver');
    });
});

// =============================================================================
// 6. Errors
// =============================================================================

describe('errors', () => {
    test('unknown branch class', () => {
        const text = '{"__cls":"Bag"}\n[[],"a",null,"::X",{"__cls":"Nope"}]\n{"__totalrows":1}\n';
        assert.throws(() => Bag.fromTytxl(textLines(text)),
            errorOf(BagSerializationError, /^line 2: Unknown Bag class 'Nope'/));
    });

    test('__cls on a scalar', () => {
        const text = '{"__cls":"Bag"}\n[[],"a",null,1,{"__cls":"Bag"}]\n{"__totalrows":1}\n';
        assert.throws(() => Bag.fromTytxl(textLines(text)), errorOf(BagSerializationError, /^line 2: node/));
    });

    test('child of a leaf is unknown parent', () => {
        const text = '{"__cls":"Bag"}\n[[],"a",null,1,{}]\n[["a"],"b",null,1,{}]\n{"__totalrows":2}\n';
        assert.throws(() => Bag.fromTytxl(textLines(text)),
            errorOf(BagSerializationError, /^line 3: unknown parent \["a"\]$/));
    });

    test('__totalrows true is not one', () => {
        const text = '{"__cls":"Bag"}\n[[],"a",null,1,{}]\n{"__totalrows":true}\n';
        assert.throws(() => Bag.fromTytxl(textLines(text)),
            errorOf(BagSerializationError, /^line 3: "__totalrows" is true, rows read: 1$/));
    });

    test('invalid nested Bag payload', () => {
        const text = '{"__cls":"Bag"}\n[[],"a",null,{"x":"{\\"bad\\":1}::X"},{}]\n{"__totalrows":1}\n';
        assert.throws(() => Bag.fromTytxl(textLines(text)),
            errorOf(BagSerializationError, /^line 2: Invalid TYTX Bag: expected rows$/));
    });

    test('startLine', () => {
        const lines = new Lines('{"__envelope":{}}\n{"__cls":"Bag"}\n[[],"a",null,1]\n');
        lines.next();
        assert.throws(() => Bag.fromTytxl(lines, { startLine: 2 }),
            errorOf(BagSerializationError, /^line 3: row is not an array/));
    });

    test('startLine at end of input', () => {
        assert.throws(() => [...Bag.readTytxlBlocks(['\n', '\n'], { count: 1, startLine: 3 })],
            errorOf(BagSerializationError, /^line 5: truncated input/));
    });

    test('startLine async', async () => {
        const lines = new AsyncLines('{"__cls":"Bag"}\n{"__totalrows":1}\n');
        await assert.rejects(Bag.fromTytxl(lines, { startLine: 10 }),
            errorOf(BagSerializationError, /^line 11: "__totalrows" is 1/));
    });

    test('startLine async blocks', async () => {
        const lines = new AsyncLines('{"__cls":"Bag"}\n{"__totalrows":0}\nx\n');
        await assert.rejects(async () => {
            for await (const block of Bag.readTytxlBlocks(lines, { startLine: 7 })) assert.ok(block);
        }, errorOf(BagSerializationError, /^line 9: invalid JSON$/));
    });

    test('header class must be text', () => {
        assert.throws(() => Bag.fromTytxl(['{"__cls":1}\n', '{"__totalrows":0}\n']),
            errorOf(BagSerializationError, /^line 1: unknown Bag class 1$/));
    });
});

// =============================================================================
// 7. toTytx
// =============================================================================

describe('toTytx', () => {
    test('no compact parameter: the second argument is signKey', () => {
        const bag = new Bag();
        bag.setItem('id', new UuidResolver());
        assert.ok(!bag.toTytx('json', KEY).includes('resolver_module'));
    });

    test('compact payload not read', () => {
        const wire = '{"rows":[[null,"a",null,"::X",{}],[0,"b",null,1,{}]],"paths":{"0":"a"}}::X';
        assert.throws(() => Bag.fromTytx(wire), errorOf(BagSerializationError, /Invalid TYTX parent path/));
    });

    test('resolver payload without spaces', () => {
        const bag = new Bag();
        bag.setItem('id', new UuidResolver());
        const wire = bag.toTytx();
        assert.ok(wire.includes('\\"args\\":[\\"uuid4\\"]'));
        assert.ok(!wire.includes(', ') && !wire.includes(': '));
    });

    test('resolver payload equals the Python bytes', () => {
        // byte/resolvers.tytxl is written by genro-bag: the description JSON
        // that this library writes must be the same text.
        assert.equal(textOf(resolverBag()), readFileSync(join(FIXTURE_DIR, 'byte/resolvers.tytxl'), 'utf8'));
    });

    test('msgpack still round trips', () => {
        const back = Bag.fromTytx(sample().toTytx('msgpack'), 'msgpack');
        assert.equal(back.getItem('a.b').toString(), '1.5');
    });
});

// =============================================================================
// 8. linesFromStream
// =============================================================================

const streamOf = chunks => new ReadableStream({
    start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
    },
});

async function collect(iterable) {
    const items = [];
    for await (const item of iterable) items.push(item);
    return items;
}

describe('linesFromStream', () => {
    test('a character split across chunks', async () => {
        const bytes = new TextEncoder().encode('{"a":"città"}\n');
        const cut = bytes.indexOf(0xc3) + 1;
        const lines = await collect(linesFromStream(streamOf([bytes.slice(0, cut), bytes.slice(cut)])));
        assert.deepEqual(lines, ['{"a":"città"}\n']);
    });

    test('CRLF split across chunks, last line without LF', async () => {
        const encoder = new TextEncoder();
        const lines = await collect(linesFromStream(streamOf([
            encoder.encode('a\r'), encoder.encode('\nb'), encoder.encode('c\n\nd')])));
        assert.deepEqual(lines, ['a\r\n', 'bc\n', '\n', 'd']);
    });

    test('empty stream', async () => {
        assert.deepEqual(await collect(linesFromStream(streamOf([]))), []);
    });

    test('feeds the async readers', async () => {
        const text = textOf(sample(), { meta: { n: 1 } }).replaceAll('\n', '\r\n') + textOf(new Bag());
        const bytes = new TextEncoder().encode(text);
        const chunks = [];
        for (let start = 0; start < bytes.length; start += 7) chunks.push(bytes.slice(start, start + 7));
        const blocks = await collect(Bag.readTytxlBlocks(linesFromStream(streamOf(chunks))));
        assert.deepEqual(blocks.map(([meta]) => meta), [{ n: 1 }, null]);
        assert.equal(blocks[0][1].getAttr('c', 'k'), 1);
    });
});
