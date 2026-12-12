// Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0
// Class registrations of the .tytxl parity fixtures, and the folder hash.
// Translation of genro-bag tests/tytxl_fixtures.py. The fixtures in
// tests/fixtures/tytxl/ are a byte copy of the genro-bag folder: genro-bag
// writes them, this library only reads them (see the README there).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach } from 'node:test';
import { getSubtypeDict, registerType, setSubtypeDict } from '@genrojs/tytx';
import { Bag } from '../src/index.js';

export const FIXTURE_DIR = fileURLToPath(new URL('./fixtures/tytxl/', import.meta.url));
export const FIXTURE_HASH = fileURLToPath(new URL('./fixtures/tytxl.sha256', import.meta.url));

/** X subclass, registered as "FixtureSource". */
export class FixtureSource extends Bag {}

/** X subclass of FixtureSource, registered as "FixturePage". */
export class FixturePage extends FixtureSource {}

/** Bag type of its own TYTX suffix "FIXTYPED". */
export class FixtureTyped extends Bag {
    static tytxSuffix = 'FIXTYPED';
}

/** FIXTYPED subclass, registered as "FixtureTypedPage". */
export class FixtureTypedPage extends FixtureTyped {}

registerType(FixtureTyped, 'FIXTYPED',
    bag => bag._toTytxPayload(), payload => FixtureTyped._fromTytxPayload(payload));

/**
 * Register the fixture classes in the subtype dictionaries before each test
 * of the calling suite, then restore them. Maps to the Python context manager
 * fixture_registrations().
 */
export function fixtureRegistrations() {
    let beforeX;
    let beforeTyped;
    beforeEach(() => {
        beforeX = getSubtypeDict('X');
        beforeTyped = getSubtypeDict('FIXTYPED');
        setSubtypeDict('X', { ...beforeX, FixtureSource, FixturePage });
        setSubtypeDict('FIXTYPED', { ...beforeTyped, FixtureTyped, FixtureTypedPage });
    });
    afterEach(() => {
        setSubtypeDict('X', beforeX);
        setSubtypeDict('FIXTYPED', beforeTyped);
    });
}

/**
 * Run fn with Date.now() fixed at the Unix time now (seconds). Maps to the
 * Python context manager fixed_clock(now): the signing of @genrojs/toolbox
 * reads Date.now().
 */
export function fixedClock(now, fn) {
    const before = Date.now;
    Date.now = () => now * 1000;
    try {
        return fn();
    } finally {
        Date.now = before;
    }
}

/** The lines of a text split on LF only, LF kept. Maps to Python io.StringIO(text). */
export const textLines = text => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The SHA-256 of the fixture folder, in hex (algorithm in the folder README). */
export function folderHash() {
    const files = [];
    const walk = dir => {
        for (const name of readdirSync(dir)) {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) walk(path);
            else files.push(relative(FIXTURE_DIR, path).split(sep).join('/'));
        }
    };
    walk(FIXTURE_DIR);
    files.sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
    const digest = createHash('sha256');
    for (const name of files) {
        const data = readFileSync(join(FIXTURE_DIR, name));
        digest.update(Buffer.from(`${name}\n${data.length}\n`, 'utf8'));
        digest.update(data);
    }
    return digest.digest('hex');
}
