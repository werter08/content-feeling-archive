// Minimal ZIP reader (stored + deflate) built on the browser's DecompressionStream.
// Enough for app backups such as ReadEra .bak; no dependency, runs on the device.

const EOCD = 0x06054b50;
const CEN = 0x02014b50;
const LOC = 0x04034b50;

async function inflate(data, limit) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new Error('ZIP entry too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * Reads the entries whose names pass `want` -> Map(name -> Uint8Array).
 * Limits guard against broken or hostile archives.
 */
export async function readZip(buffer, { want = () => true, maxFiles = 256, maxTotal = 128 << 20 } = {}) {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const bad = () => new Error('Not a valid ZIP file');
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw bad();
  const count = dv.getUint16(eocd + 10, true);
  if (count > maxFiles) throw new Error('ZIP has too many files');
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  let total = 0;
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > u8.length || dv.getUint32(p, true) !== CEN) throw bad();
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const loff = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!want(name) || name.endsWith('/')) continue;
    if (flags & 1) throw new Error('Encrypted ZIP is not supported');
    if (loff + 30 > u8.length || dv.getUint32(loff, true) !== LOC) throw bad();
    const start = loff + 30 + dv.getUint16(loff + 26, true) + dv.getUint16(loff + 28, true);
    if (start + csize > u8.length) throw bad();
    const data = u8.subarray(start, start + csize);
    let bytes;
    if (method === 0) bytes = data;
    else if (method === 8) bytes = await inflate(data, maxTotal - total);
    else continue; // unsupported compression: skip the entry
    total += bytes.length;
    if (total > maxTotal) throw new Error('ZIP content too large');
    out.set(name, bytes);
  }
  return out;
}
