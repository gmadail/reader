// Lê e escreve ficheiros zip (um EPUB é um zip), sem bibliotecas.
const td = new TextDecoder();

export async function openZip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not-zip');
  const size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  const dir = await blob.slice(start, start + size).arrayBuffer(), v = new DataView(dir);
  const files = new Map();
  for (let p = 0; p + 46 <= dir.byteLength && v.getUint32(p, true) === 0x02014b50;) {
    const n = v.getUint16(p + 28, true), x = v.getUint16(p + 30, true), c = v.getUint16(p + 32, true);
    files.set(td.decode(new Uint8Array(dir, p + 46, n)), {
      method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true),
    });
    p += 46 + n + x + c;
  }
  const read = async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const h = new DataView(await blob.slice(f.at, f.at + 30).arrayBuffer());
    const from = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    const raw = blob.slice(from, from + f.size);
    if (f.method === 0) return raw;
    if (f.method !== 8) throw new Error('zip-method');
    return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
  };
  return { names: [...files.keys()], has: (n) => files.has(n), read, text: async (n) => (await read(n))?.text() ?? null };
}

const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };

// entries: [[nome, Blob]], guardados sem compressão (os EPUB já vêm comprimidos)
export async function makeZip(entries) {
  const parts = [], dir = [];
  let at = 0;
  for (const [name, blob] of entries) {
    const n = new TextEncoder().encode(name), sum = crc(new Uint8Array(await blob.arrayBuffer()));
    const head = (sig, extra) => {
      const v = new DataView(new ArrayBuffer(extra ? 46 : 30));
      let p = 0; const w16 = (x) => { v.setUint16(p, x, true); p += 2; }, w32 = (x) => { v.setUint32(p, x, true); p += 4; };
      w32(sig); if (extra) w16(20); w16(20); w16(0x800); w16(0); w16(0); w16(33);
      w32(sum); w32(blob.size); w32(blob.size); w16(n.length); w16(0);
      if (extra) { w16(0); w16(0); w16(0); w32(0); w32(at); }
      return v.buffer;
    };
    parts.push(head(0x04034b50), n, blob);
    dir.push(head(0x02014b50, true), n);
    at += 30 + n.length + blob.size;
  }
  const d = new Blob(dir), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, d.size, true); end.setUint32(16, at, true);
  return new Blob([...parts, d, end.buffer], { type: 'application/zip' });
}
