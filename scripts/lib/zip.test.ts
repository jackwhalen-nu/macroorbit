import { deflateRawSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { readZipEntry } from "./zip";

/** A small zip built by hand: a header and the data per file, then the table of contents. */
function makeZip(files: { name: string; text: string; stored?: boolean }[]) {
  const parts: Buffer[] = [];
  const table: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = Buffer.from(f.text);
    const data = f.stored ? raw : deflateRawSync(raw);
    const name = Buffer.from(f.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(f.stored ? 0 : 8, 8);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(f.stored ? 0 : 8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, name, data);
    table.push(entry, name);
    offset += local.length + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...table, end]);
}

describe("reading a file out of a zip", () => {
  const zip = makeZip([
    { name: "readme.txt", text: "hello", stored: true },
    { name: "data.csv", text: "a,b\n1,2\n" },
  ]);
  test("compressed and stored files", () => {
    expect(readZipEntry(zip, (n) => n.endsWith(".csv")).toString()).toBe("a,b\n1,2\n");
    expect(readZipEntry(zip, (n) => n === "readme.txt").toString()).toBe("hello");
  });
  test("clear errors for a missing file, or something that isn't a zip (such as an error page)", () => {
    expect(() => readZipEntry(zip, (n) => n === "x")).toThrow("not found");
    expect(() => readZipEntry(Buffer.from("<html>Service unavailable, please try again later</html>"), () => true)).toThrow("not a zip");
  });
});
