// Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0

import { BagSerializationError } from './resolver-wire.js';

/**
 * Line framing of .tytxl, shared by Bag.toTytxl and the .tytxl readers.
 * Translation of genro_bag/_tytxl_wire.py.
 *
 * A .tytxl block is JSON Lines: a header {"__cls":...}, one row per node, a
 * closing {"__totalrows":N}. The specification is in docs/tytxl.md.
 *
 * Writing
 *     One JSON value per line, without spaces, non-ASCII as UTF-8, object keys
 *     in insertion order, every line closed by LF. A float is the shortest text
 *     that reads back to the same value (JS String(n)).
 *
 * Reading
 *     A reader accepts LF, CRLF and a last line without LF. A line that holds
 *     only JSON whitespace (space, tab, CR, LF) is ignored. Line numbers count
 *     from line 1 of the document, ignored lines included. A caller that read
 *     the first lines itself gives the number of the first line it passes. At
 *     the end of the input the reader gets END_OF_INPUT, numbered as the line
 *     after the last one.
 */
export const META_KEY = '__meta';
export const TOTALROWS_KEY = '__totalrows';
export const JSON_WHITESPACE = ' \t\r\n';

// Maps to the Python sentinel END_OF_INPUT = object().
export const END_OF_INPUT = Symbol('END_OF_INPUT');

/** Return one record as a canonical .tytxl line, LF included. */
export function encodeTytxlLine(record) {
    return JSON.stringify(record) + '\n';
}

/**
 * Return the JSON value of one line.
 * @throws {BagSerializationError} If the line is not one JSON value.
 */
export function decodeTytxlLine(lineNumber, line) {
    try {
        return JSON.parse(line);
    } catch {
        throw new BagSerializationError(`line ${lineNumber}: invalid JSON`);
    }
}

/**
 * Yield [line number, JSON value] for each line that is not ignored, then
 * END_OF_INPUT. The first line has the number startLine. The source is read
 * one line at a time: nothing after the line in use is read.
 */
export function* numberedRecords(lines, startLine = 1) {
    let lineNumber = startLine - 1;
    for (const line of lines) {
        lineNumber += 1;
        // Python: line.strip(JSON_WHITESPACE)
        if (!Array.prototype.every.call(line, char => JSON_WHITESPACE.includes(char))) {
            yield [lineNumber, decodeTytxlLine(lineNumber, line)];
        }
    }
    yield [lineNumber + 1, END_OF_INPUT];
}

/** Async form of numberedRecords. */
export async function* numberedRecordsAsync(lines, startLine = 1) {
    let lineNumber = startLine - 1;
    for await (const line of lines) {
        lineNumber += 1;
        // Python: line.strip(JSON_WHITESPACE)
        if (!Array.prototype.every.call(line, char => JSON_WHITESPACE.includes(char))) {
            yield [lineNumber, decodeTytxlLine(lineNumber, line)];
        }
    }
    yield [lineNumber + 1, END_OF_INPUT];
}

/**
 * Split a ReadableStream of UTF-8 bytes into text lines, one at a time.
 * JS only (spec 2.1): Python reads lines from a text file object.
 *
 * Each line keeps its LF; a CR before the LF stays in the line, and the
 * readers ignore it as JSON whitespace. A character split across two chunks
 * is decoded whole. A last line without LF is yielded as it is.
 *
 * @param {ReadableStream<Uint8Array>} readableStream
 * @returns {AsyncGenerator<string>}
 */
export async function* linesFromStream(readableStream) {
    const reader = readableStream.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let pending = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
            let end = pending.indexOf('\n');
            while (end !== -1) {
                yield pending.slice(0, end + 1);
                pending = pending.slice(end + 1);
                end = pending.indexOf('\n');
            }
            if (done) break;
        }
        if (pending) yield pending;
    } finally {
        reader.releaseLock();
    }
}
