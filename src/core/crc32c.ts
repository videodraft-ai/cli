/**
 * CRC32C (Castagnoli), the checksum Google Cloud Storage keeps for every object. Drive pulls
 * check a download against it when no SHA-256 or MD5 is known. Table-driven, eight bytes per
 * step (slice-by-8), no dependencies.
 */

// The Castagnoli polynomial 0x1EDC6F41, bit-reversed: CRC32C works on reflected bits.
const POLY = 0x82f63b78;

let TABLES: Uint32Array[] | null = null;

function tables(): Uint32Array[] {
  if (TABLES) return TABLES;
  const t: Uint32Array[] = [];
  for (let k = 0; k < 8; k++) t.push(new Uint32Array(256));
  const t0 = t[0]!;
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ POLY : c >>> 1;
    t0[n] = c;
  }
  // t[k][n] is byte n followed by k zero bytes, so one step can fold in eight bytes.
  for (let n = 0; n < 256; n++) {
    let c = t0[n]!;
    for (let k = 1; k < 8; k++) {
      c = t0[c & 0xff]! ^ (c >>> 8);
      t[k]![n] = c;
    }
  }
  TABLES = t;
  return t;
}

/**
 * The CRC32C of `data`, unsigned. Pass the previous result to carry on over the next chunk:
 * crc32c(b, crc32c(a)) is the CRC32C of a followed by b.
 */
export function crc32c(data: Uint8Array, previous = 0): number {
  const [t0, t1, t2, t3, t4, t5, t6, t7] = tables() as [
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
  ];
  const n = data.length;
  let c = ~previous;
  let i = 0;
  for (; i + 8 <= n; i += 8) {
    const a =
      c ^
      (data[i]! |
        (data[i + 1]! << 8) |
        (data[i + 2]! << 16) |
        (data[i + 3]! << 24));
    const b =
      data[i + 4]! |
      (data[i + 5]! << 8) |
      (data[i + 6]! << 16) |
      (data[i + 7]! << 24);
    c =
      t7[a & 0xff]! ^
      t6[(a >>> 8) & 0xff]! ^
      t5[(a >>> 16) & 0xff]! ^
      t4[a >>> 24]! ^
      t3[b & 0xff]! ^
      t2[(b >>> 8) & 0xff]! ^
      t1[(b >>> 16) & 0xff]! ^
      t0[b >>> 24]!;
  }
  for (; i < n; i++) c = t0[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

/** Google's form of a CRC32C: base64 of its four bytes, big-endian ("AAAAAA==" for no bytes). */
export function crc32cBase64(crc: number): string {
  return Buffer.from([
    crc >>> 24,
    (crc >>> 16) & 0xff,
    (crc >>> 8) & 0xff,
    crc & 0xff,
  ]).toString("base64");
}
