import { ShaDigest } from "./shaDigest";

function compress(h: Uint32Array, w: Uint32Array): void {
  for (let index = 16; index < 80; index++) {
    const value = w[index - 3] ^ w[index - 8] ^ w[index - 14] ^ w[index - 16];
    w[index] = (value << 1) | (value >>> 31);
  }
  let [a, b, c, d, e] = h;
  for (let index = 0; index < 80; index++) {
    let f: number, k: number;
    if (index < 20) {
      f = (b & c) | (~b & d);
      k = 0x5a827999;
    } else if (index < 40) {
      f = b ^ c ^ d;
      k = 0x6ed9eba1;
    } else if (index < 60) {
      f = (b & c) | (b & d) | (c & d);
      k = 0x8f1bbcdc;
    } else {
      f = b ^ c ^ d;
      k = 0xca62c1d6;
    }
    const next = (((a << 5) | (a >>> 27)) + f + e + k + w[index]) >>> 0;
    e = d;
    d = c;
    c = (b << 30) | (b >>> 2);
    b = a;
    a = next;
  }
  h[0] += a;
  h[1] += b;
  h[2] += c;
  h[3] += d;
  h[4] += e;
}

export function createSha1(): ShaDigest {
  return new ShaDigest([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0], 80, compress);
}

/** SHA-1 of `data`, for version 5 UUIDs (a name hash, not a security measure). */
export function sha1(data: Uint8Array): Uint8Array {
  const digest = createSha1();
  digest.update(data);
  return new Uint8Array(digest.finish());
}
