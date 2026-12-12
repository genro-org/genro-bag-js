# `.tytxl`: Bag blocks as TYTX Lines

`.tytxl` writes a Bag as JSON Lines: one header line, one line for each node,
and one closing line. A reader can process the lines one at a time. The format
is the same in genro-bag, genro-bag-js and genro-bag-rs. The parity fixtures
in `tests/fixtures/tytxl/` are the contract for all three. genro-bag writes
them; this repository keeps a byte copy.

Every key of the format starts with `__`.

## Base: TYTX Lines

- genro-tytx gives `toTytxIter` / `fromTytxIter` (Python `to_tytx_iter` /
  `from_tytx_iter`), from version 0.16.4.
- A record is plain JSON on one line. A typed value is a `"value::CODE"`
  string. A line has no `::JS` marker.
- `.tytxl` is the name of a complete file. A single line is TYTX.

## Framing

- The text is UTF-8. Every line ends with LF, the last line too.
- A reader accepts LF, CRLF and a last line without LF.
- A reader ignores a line that holds only JSON whitespace (space, tab, CR, LF).
  An empty line is ignored too.
- A line holds one JSON value. A string never continues on the next line.
- Error line numbers count from line 1 of the document. Ignored lines are
  counted. At the end of the input, the line number is the number of the last
  line plus 1.

Split a text on LF only. A string value can hold U+2028, U+2029 and U+0085,
because the writer does not escape them. Do not use a split function that
also splits on these characters. For a byte stream, use `linesFromStream`.

### Canonical writing

- JSON has no spaces (separators `,` and `:`).
- Non-ASCII characters are written as UTF-8, with no `\u` escapes. JSON escapes
  only `"`, `\` and the control characters.
- Object keys are in insertion order.
- An integer is written as decimal digits. A float is the shortest text that
  reads back to the same value (JS `String(n)`, Python `repr`).
- Byte parity holds for every value that all languages represent in the same
  way. For the cases below, parity is the same decoded Bag. The fixtures put
  them in the "decode parity" group. All other fixtures are byte-parity
  fixtures.
  - Integral floats: Python `1.0`, JS `1`.
  - Negative zero: Python `-0.0`, JS `0`.
  - Integer-like object keys: JS puts them first.
  - Floats written with an exponent: Python `1e+16` and `1e-07`, JS
    `10000000000000000` and `1e-7`.
  - TYTX values that JS decodes to another type: a Decimal with trailing zeros
    (`12.50::N`), a datetime at midnight UTC (`::DHZ`, JS writes `::D`), the
    time `00:00:00.000::H` (JS writes `::DHZ`).
  - Signed resolver tokens: the token holds zlib data, and its bytes depend on
    the zlib library of the build.

## A Bag block

1. Header: `{"__cls":"<name>"}`, plus `"__meta":{…}` only when the caller
   gives metadata. `__meta` values are TYTX-typed.
   - `__cls` is always present, `"Bag"` too.
   - `__cls` names a class in the subtype dictionary of suffix `X`. A root
     whose class has another TYTX suffix cannot be written as a block: the
     writer throws `BagSerializationError`. A root class that is not in the
     dictionary also throws `BagSerializationError`.
2. Rows: `[parentPath, label, tag, value, attr]`, depth first, the parent
   before its children. This is the row of `toTytx`.
   - `parentPath` is an array of labels, `[]` at the root.
   - The value `"::<suffix>"` marks a branch. A branch whose class is not the
     inherited class has `__cls` in `attr`. The name is looked up in the
     dictionary of that suffix, as in `toTytx`.
3. Closing line: `{"__totalrows":N}`, where N is the number of rows. An empty
   Bag is the header and `{"__totalrows":0}`.

Example:

```
{"__cls":"Bag","__meta":{"role":"source"}}
[[],"name","field","Alice",{"role":"admin"}]
[[],"config",null,"::X",{}]
[["config"],"port",null,8080,{}]
{"__totalrows":3}
```

`toTytx` has no compact mode. Use compression (gzip) to make the text smaller.
`toTytx` keeps the msgpack transport.

## Bag API

| JS | Python | Result |
|---|---|---|
| `bag.toTytxl({meta, signKey, expiresIn})` | `bag.to_tytxl(meta=None, sign_key=None, expires_in=None)` | sync iterator of lines, each line ends with LF |
| `Bag.fromTytxl(lines, {signKey, startLine})` | `Bag.from_tytxl(lines, sign_key=None, start_line=1)` | reads ONE block, returns `[meta, bag]`; meta is `null` when absent |
| `Bag.readTytxlBlocks(lines, {count, signKey, startLine})` | `Bag.read_tytxl_blocks(lines, count=None, sign_key=None, start_line=1)` | iterator of `[meta, bag]` |
| `linesFromStream(readableStream)` | — | async iterator of the text lines of a UTF-8 byte stream |

- `lines` is an iterable of text lines, or an async iterable. Sync input gives
  a sync result. Async input gives a Promise (`fromTytxl`) or an async
  iterator (`readTytxlBlocks`). This is the rule of TYTX Lines.
- `fromTytxl` reads the lines up to and including `__totalrows`. It reads
  nothing more. Give an iterator to read the lines that follow.
- `readTytxlBlocks(lines, {count: N})` reads exactly N blocks and stops. The
  caller reads the lines that follow. `count: null` reads blocks until the end
  of the input. There, a line that is not a header is an error.
- `startLine` is the number of the first line of `lines` in the document.
  A reader that reads the first lines of a document itself (for example an
  envelope line) gives the number of the next line, so that error line
  numbers count from line 1 of the document.
- `signKey` goes to every block. Without `signKey`, a signed resolver token
  stays opaque: it becomes a `ServerSideResolver` with the token unchanged.
- `linesFromStream` decodes the bytes as UTF-8. A character split across two
  chunks is decoded whole. Each line keeps its LF. A CR before the LF stays in
  the line, and the readers ignore it.

```javascript
import { Bag, linesFromStream } from '@genrojs/bag';

const bag = new Bag({ name: 'Alice' });
const text = [...bag.toTytxl({ meta: { role: 'data' } })].join('');

const response = await fetch('/data.tytxl');
const [meta, data] = await Bag.fromTytxl(linesFromStream(response.body));
```

### Errors

A reader throws `BagSerializationError`. The message starts with the line
number. The same input gives the same message in every language.

| Error | Message |
|---|---|
| Line that is not one JSON value | `line N: invalid JSON` |
| Missing header, or header without `__cls` | `line N: missing block header: expected an object with "__cls"` |
| Unknown class in the header | `line N: unknown Bag class "Name"` |
| Row that is not an array of 5 items | `line N: row is not an array of 5 items` |
| Unknown parent | `line N: unknown parent ["a","b"]` |
| Header inside a block | `line N: header inside a block` |
| `__totalrows` different from the rows read | `line N: "__totalrows" is 3, rows read: 2` |
| End of input inside a block | `line N: truncated input: end of input before "__totalrows"` |
| End of input where a block must start | `line N: truncated input: end of input before a block header` |

The class name, the parent and the value of `__totalrows` are written as
canonical JSON. Errors from a row (an unknown branch class, `__cls` on a
scalar) keep the message of `toTytx`, after `line N:`. With `signKey`, a
missing, forged or expired signature throws `SignatureError`
(`SignatureExpired` for the expiry), with `line N:` before the message.

## Parity fixtures

- `tests/fixtures/tytxl/` is a byte copy of the genro-bag folder. Do not edit
  it here: change the files in genro-bag, then copy them again.
- `tests/tytxl-fixtures.test.js` compares the hash of the folder with
  `tests/fixtures/tytxl.sha256` and runs the three groups: byte parity, decode
  parity, errors.
- The README of the folder gives the input schema and the test steps.
