/**
 * Reads one file out of a zip archive, with Node's built-in decompression (no extra package).
 * Enough for the BIS dataset files, which hold a single CSV each.
 */
import { inflateRawSync } from "node:zlib";

const END = 0x06054b50; // end of the archive's table of contents
const ENTRY = 0x02014b50; // one line of that table
const LOCAL = 0x04034b50; // the header in front of the file itself

export function readZipEntry(zip: Buffer, wanted: (name: string) => boolean): Buffer {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== END) end--;
  if (end < 0) throw new Error("not a zip file");
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    if (zip.readUInt32LE(at) !== ENTRY) throw new Error("damaged zip file");
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLen = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLen);
    const local = zip.readUInt32LE(at + 42);
    if (wanted(name)) {
      if (zip.readUInt32LE(local) !== LOCAL) throw new Error("damaged zip file");
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const raw = zip.subarray(start, start + packed);
      if (method !== 0 && method !== 8) throw new Error(`unsupported zip compression (${method})`);
      const out = method === 0 ? raw : inflateRawSync(raw);
      if (out.length !== size) throw new Error("damaged zip file");
      return out;
    }
    at += 46 + nameLen + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error("file not found in the zip");
}
