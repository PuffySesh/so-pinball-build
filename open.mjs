// Opens sealed.bin with the SEAL_KEY secret (AES-256-GCM): node open.mjs <sealed file> <out file>
import { createDecipheriv } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [, , src, out] = process.argv;
const key = Buffer.from(process.env.SEAL_KEY || '', 'base64');
if (key.length !== 32) { console.error('SEAL_KEY is missing or is not a 32-byte key.'); process.exit(1); }
const s = readFileSync(src);
if (s.subarray(0, 4).toString() !== 'SEL1') { console.error(src + ' is not a sealed file.'); process.exit(1); }
const d = createDecipheriv('aes-256-gcm', key, s.subarray(4, 16));
d.setAuthTag(s.subarray(16, 32));
writeFileSync(out, Buffer.concat([d.update(s.subarray(32)), d.final()]));
