import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv } from "./csv-parser.mjs";

test("parses BOM, escaped quotes, commas, and embedded newlines", () => {
  assert.deepEqual(parseCsv(Buffer.from('\uFEFFname,note\r\n"Doe, Jane","said ""hi""\nthere"\r\n\r\n')), [
    { name: "Doe, Jane", note: 'said "hi"\nthere' },
  ]);
});

test("rejects malformed and ragged CSV", () => {
  assert.throws(() => parseCsv(Buffer.from('name,note\n"unfinished,x')), /Unclosed quoted/);
  assert.throws(() => parseCsv(Buffer.from("name,note\nJane")), /expected 2/);
});
