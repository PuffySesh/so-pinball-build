// Prints where the App Store versions of the app stand (read only). Added 21 Dec 2026 so review status can be checked
// without signing in to App Store Connect.   node store-status.mjs <bundle id>
// Needs ASC_KEY_ID, ASC_ISSUER_ID and the key file at $RUNNER_TEMP/keys/AuthKey_<ASC_KEY_ID>.p8.
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const bundle = process.argv[2] || 'app.sunderedoaths.pinball';
const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, RUNNER_TEMP: tmp } = process.env;
const key = readFileSync(join(tmp || '.', 'keys', `AuthKey_${kid}.p8`), 'utf8');
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const token = () => {
  const now = Math.floor(Date.now() / 1000), head = b64({ alg: 'ES256', kid, typ: 'JWT' }), body = b64({ iss, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' });
  return `${head}.${body}.${createSign('SHA256').update(`${head}.${body}`).sign({ key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
};
const api = async (p) => { const r = await fetch(`https://api.appstoreconnect.apple.com${p}`, { headers: { Authorization: `Bearer ${token()}` } }); if (!r.ok) throw new Error(`${p.split('?')[0]}: ${r.status}`); return r.json(); };
const app = (await api(`/v1/apps?filter[bundleId]=${bundle}`)).data[0];
const vs = await api(`/v1/apps/${app.id}/appStoreVersions?limit=5&include=build`);
const builds = Object.fromEntries((vs.included || []).filter((x) => x.type === 'builds').map((b) => [b.id, b.attributes.version]));
for (const v of vs.data) {
  const a = v.attributes, b = v.relationships?.build?.data?.id;
  console.log(`${a.versionString}  build ${builds[b] || '-'}  ${a.appStoreState}${a.appVersionState ? ' / ' + a.appVersionState : ''}  created ${a.createdDate?.slice(0, 10)}`);
}
const subs = await api(`/v1/apps/${app.id}/reviewSubmissions?limit=5`).catch(() => null);
for (const s of subs?.data || []) console.log(`review submission ${s.attributes.state}  submitted ${s.attributes.submittedDate?.slice(0, 16) || '-'}`);

// TestFlight: the last three builds, and whether the internal testers get every build by themselves (added 31 Dec 2026)
const tf = await api(`/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=3&include=buildBetaDetail,preReleaseVersion`);
const inc = (t, id) => (tf.included || []).find((x) => x.type === t && x.id === id)?.attributes || {};
for (const b of tf.data) {
  const d = inc('buildBetaDetails', b.relationships.buildBetaDetail?.data?.id), v = inc('preReleaseVersions', b.relationships.preReleaseVersion?.data?.id);
  console.log(`testflight build ${b.attributes.version} (${v.version})  ${b.attributes.processingState}  internal ${d.internalBuildState}  external ${d.externalBuildState}  uploaded ${b.attributes.uploadedDate?.slice(0, 16)}`);
}
const gs = (await api(`/v1/apps/${app.id}/betaGroups?limit=10`)).data.map((g) => g.attributes);
console.log(`testflight groups: ${gs.map((g) => `${g.isInternalGroup ? 'internal' : 'external'}${g.hasAccessToAllBuilds ? ', gets every build' : ''}`).join(' | ') || 'none'}`);
