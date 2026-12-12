// Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0
// Contract: the .tytxl parity fixtures of tests/fixtures/tytxl.
// Translation of genro-bag tests/spec/test_tytxl_fixtures.py. The README of
// the fixture folder describes each group. Every Bag library runs the same
// three groups on its own copy of the folder.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromTytxIter, toTytx } from '@genrojs/tytx';
import { Bag, BagResolver, BagSerializationError, encodeResolver } from '../src/index.js';
import { FIXTURE_DIR, FIXTURE_HASH, fixtureRegistrations, folderHash, textLines } from './tytxl-fixtures.js';

const CASES = JSON.parse(readFileSync(join(FIXTURE_DIR, 'cases.json'), 'utf8'));

const readText = name => readFileSync(join(FIXTURE_DIR, name)).toString('utf8');

/** A comparable form of a value: class and TYTX text of scalars, nested Bags expanded. */
function valueShape(value) {
    if (value instanceof Bag) return bagShape(value);
    if (value instanceof BagResolver) return ['resolver', encodeResolver(value)];
    if (Array.isArray(value)) return value.map(valueShape);
    if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, valueShape(item)]));
    }
    return [value === null ? 'null' : value.constructor.name, toTytx(value)];
}

/** Class, labels, tags, attributes, resolvers and values of a Bag, recursively. */
function bagShape(bag) {
    const nodes = [];
    for (const node of bag) {
        const resolver = node.resolver !== null ? encodeResolver(node.resolver) : null;
        nodes.push([node.label, node.nodeTag, valueShape({ ...node.attr }), resolver,
            resolver !== null ? null : valueShape(node.getValue(true))]);
    }
    return [bag.constructor.name, nodes];
}

/** [meta, bag] of each block of a case, read from its toTytx inputs. */
function expectedBlocks(caseItem) {
    return caseItem.blocks.map(block => {
        const bag = Bag.fromTytx(readText(block.input));
        const meta = Object.hasOwn(block, 'meta') ? fromTytxIter([block.meta]).next().value : null;
        return [meta, bag];
    });
}

const shapes = blocks => blocks.map(([meta, bag]) => [meta, bagShape(bag)]);

test('folder hash', () => {
    assert.equal(folderHash(), readFileSync(FIXTURE_HASH, 'ascii').trim());
});

describe('byte parity', () => {
    fixtureRegistrations();
    for (const caseItem of CASES.byte) {
        test(caseItem.name, () => {
            assert.ok(!caseItem.signed, 'byte cases are unsigned');
            const blocks = expectedBlocks(caseItem);
            const written = blocks.map(([meta, bag]) => [...bag.toTytxl({ meta })].join('')).join('');
            assert.deepEqual(Buffer.from(written, 'utf8'), readFileSync(join(FIXTURE_DIR, caseItem.expected)));
            const read = [...Bag.readTytxlBlocks(textLines(readText(caseItem.expected)))];
            assert.deepEqual(shapes(read), shapes(blocks));
        });
    }
});

describe('decode parity', () => {
    fixtureRegistrations();
    for (const caseItem of CASES.decode) {
        // A signed case is read without the key: the tokens stay unchanged
        // (ServerSideResolver), on both sides of the comparison.
        test(caseItem.name, () => {
            const blocks = expectedBlocks(caseItem);
            const read = [...Bag.readTytxlBlocks(textLines(readText(caseItem.expected)))];
            assert.deepEqual(shapes(read), shapes(blocks));
        });
    }
});

describe('errors', () => {
    fixtureRegistrations();
    for (const caseItem of CASES.errors) {
        test(caseItem.name, () => {
            const lines = textLines(readText(caseItem.input));
            assert.throws(() => {
                if (caseItem.reader === 'from_tytxl') Bag.fromTytxl(lines);
                else [...Bag.readTytxlBlocks(lines, { count: caseItem.count ?? null })];
            }, error => error instanceof BagSerializationError && error.message === caseItem.message);
        });
    }
});
