// Fills in TestFlight's "What to test" note for one build, from the build's own notes (www/build-info.js inside the sealed
// files: its name, version and notes). Added 21 Dec 2026 at the owner's word, so no one has to sign in to App Store Connect
// to write it by hand. Waits for Apple to finish processing the build (up to 40 minutes), then writes the en-US note.
//   node whats-new.mjs <mobile folder> <build number>
// Needs ASC_KEY_ID, ASC_ISSUER_ID and the key file at $RUNNER_TEMP/keys/AuthKey_<ASC_KEY_ID>.p8. Prints only the note.
import { createSign } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, build] = process.argv.slice(2);
const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, RUNNER_TEMP: tmp } = process.env;
if (!dir || !build || !kid || !iss) { console.error('usage: node whats-new.mjs <mobile folder> <build number> (with ASC_KEY_ID, ASC_ISSUER_ID)'); process.exit(2); }
const key = readFileSync(join(tmp || '.', 'keys', `AuthKey_${kid}.p8`), 'utf8');

const info = ['www/build-info.js', 'dist/build-info.js'].map((p) => join(dir, p)).find(existsSync);
if (!info) { console.error('No build-info.js in the sealed files.'); process.exit(1); }
const { BUILD } = await import(pathToFileURL(info).href);
const text = [`${BUILD.name} (${BUILD.version})`, ...(BUILD.notes || []).map((n) => `- ${n}`)].join('\n').slice(0, 4000);
const cfg = JSON.parse(readFileSync(join(dir, 'capacitor.config.json'), 'utf8'));

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const token = () => {
  const now = Math.floor(Date.now() / 1000), head = b64({ alg: 'ES256', kid, typ: 'JWT' }), body = b64({ iss, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' });
  const sig = createSign('SHA256').update(`${head}.${body}`).sign({ key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
};
const api = async (path, method = 'GET', data) => {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { method, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' }, body: data && JSON.stringify(data) });
  if (!r.ok) throw new Error(`${method} ${path.split('?')[0]}: ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.status === 204 ? null : r.json();
};

const app = (await api(`/v1/apps?filter[bundleId]=${encodeURIComponent(cfg.appId)}`)).data[0];
if (!app) throw new Error(`No app with bundle id ${cfg.appId}`);
let b = null;
for (let i = 0; i < 80 && !b; i++) {
  const list = (await api(`/v1/builds?filter[app]=${app.id}&filter[version]=${build}&limit=1`)).data;
  if (list[0] && list[0].attributes.processingState !== 'PROCESSING') b = list[0];
  else await new Promise((r) => setTimeout(r, 30000));
}
if (!b) throw new Error(`Build ${build} did not finish processing in 40 minutes; the note can be added later with the "TestFlight note" workflow.`);
const locs = (await api(`/v1/builds/${b.id}/betaBuildLocalizations`)).data, en = locs.find((l) => l.attributes.locale === 'en-US');
if (en) await api(`/v1/betaBuildLocalizations/${en.id}`, 'PATCH', { data: { type: 'betaBuildLocalizations', id: en.id, attributes: { whatsNew: text } } });
else await api('/v1/betaBuildLocalizations', 'POST', { data: { type: 'betaBuildLocalizations', attributes: { locale: 'en-US', whatsNew: text }, relationships: { build: { data: { type: 'builds', id: b.id } } } } });
console.log(`What to test, build ${build}:\n${text}`);
