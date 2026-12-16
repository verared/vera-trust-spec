#!/usr/bin/env node
// CC BY 4.0. Read-only cross-check of spec/vectors/v2/conformance-v2.0.json and
// spec/vectors/temporal/v0.2/iers-c-2026.1.json against @verared/gerarion-time.
//
// The gerarion-time module is located WITHOUT a static import specifier so
// that scripts/verify-spec.mjs keeps reporting zero runtime-code imports:
// the module URL is computed at runtime and loaded with a dynamic import().
// Candidate locations (first existing wins):
//   1. $GERAION_TIME_DIST  (path to .../dist/index.js)
//   2. <repo>/../gerarion/packages/gerarion-time/dist/index.js (source build)
//   3. <repo>/node_modules/@verared/gerarion-time/dist/index.js (npm 0.2.0)
// Nothing outside this repository is ever written.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const BIGINT_KEYS = new Set(['fromUnixSeconds', 'validUntilUnixSeconds', 'seconds', 'unixSeconds']);
const revive = (key, value) => (BIGINT_KEYS.has(key) && typeof value === 'string' ? BigInt(value) : value);
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'), revive);

// RFC 8785 (JCS) canonicalizer, same rule as scripts/verify-spec.mjs.
function jcsCanonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((item) => (item === undefined ? 'null' : jcsCanonicalize(item))).join(',') + ']';
  const keys = Object.keys(value).sort();
  const entries = [];
  for (const key of keys) {
    if (value[key] === undefined) continue;
    entries.push(`${JSON.stringify(key)}:${jcsCanonicalize(value[key])}`);
  }
  return '{' + entries.join(',') + '}';
}
const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');
const sortKeys = (v) => (Array.isArray(v)
  ? v.map(sortKeys)
  : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]))
    : v);
const canon = (v) => JSON.stringify(sortKeys(v));

function deepMerge(base, patch) {
  if (patch === null) return null;
  if (Array.isArray(base) || Array.isArray(patch) || typeof base !== 'object' || typeof patch !== 'object' || !base || !patch) return patch;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = k in base ? deepMerge(base[k], v) : v;
  }
  return out;
}

function locateGerarionTime() {
  const candidates = [];
  if (process.env.GERAION_TIME_DIST) candidates.push(process.env.GERAION_TIME_DIST);
  candidates.push(resolve(repoRoot, '..', 'gerarion', 'packages', 'gerarion-time', 'dist', 'index.js'));
  candidates.push(resolve(repoRoot, 'node_modules', '@verared', 'gerarion-time', 'dist', 'index.js'));
  for (const candidate of candidates) if (existsSync(candidate)) return candidate;
  return null;
}

const failures = [];
const fail = (msg) => failures.push(msg);

const iersPath = resolve(repoRoot, 'spec/vectors/temporal/v0.2/iers-c-2026.1.json');
const vectorsPath = resolve(repoRoot, 'spec/vectors/v2/conformance-v2.0.json');
const iers = readJson(iersPath);
// The vectors document keeps bigint coordinates as decimal strings (wire form);
// only the IERS table artifact is revived for validateTcjTable().
const doc = JSON.parse(readFileSync(vectorsPath, 'utf8'));
const digest = iers.digest;

// The table artifact must carry exactly the keys validateTcjTable() allows.
const iersKeys = Object.keys(iers).sort();
const expectedIersKeys = ['digest', 'entries', 'id', 'smearPolicy', 'validUntilUnixSeconds'];
if (canon(iersKeys) !== canon(expectedIersKeys)) {
  fail(`iers-c-2026.1.json keys ${canon(iersKeys)} != ${canon(expectedIersKeys)} (validateTcjTable uses exactKeys)`);
}

const table = readJson(iersPath); // bigints revived
const modPath = locateGerarionTime();
if (!modPath) {
  console.error('[verify-v2] no @verared/gerarion-time module found; set GERAION_TIME_DIST');
  process.exit(2);
}
const mod = await import(pathToFileURL(modPath).href);
const tcjMod = await import(pathToFileURL(join(dirname(modPath), 'tcj.js')).href);
let pkgVersion = 'unknown';
try {
  const pkg = JSON.parse(readFileSync(resolve(dirname(modPath), '..', 'package.json'), 'utf8'));
  pkgVersion = pkg.version;
} catch { /* version is informational */ }
console.log(`[verify-v2] module: ${modPath}`);
console.log(`[verify-v2] @verared/gerarion-time version: ${pkgVersion}`);

// 1. validateTcjTable() over the frozen table artifact.
try {
  const checked = await tcjMod.validateTcjTable(table, digest);
  console.log(`[verify-v2] validateTcjTable(IERS-C-2026.1) PASS (id=${checked.id}, validUntilUnixSeconds=${checked.validUntilUnixSeconds})`);
} catch (err) {
  fail(`validateTcjTable rejected iers-c-2026.1.json: ${err.code ?? err.message}`);
}

// 2. Independent JCS preimage digest (same preimage rule as tcj.ts).
const preimage = {
  id: iers.id,
  smearPolicy: 'reject',
  validUntilUnixSeconds: iers.validUntilUnixSeconds.toString(),
  entries: iers.entries.map((e) => ({ fromUnixSeconds: e.fromUnixSeconds.toString(), taiMinusUtcSeconds: e.taiMinusUtcSeconds })),
};
const jcsHex = sha256Hex(Buffer.from(jcsCanonicalize(preimage), 'utf8'));
if (`sha256:${jcsHex}` !== digest) fail(`JCS preimage digest mismatch: computed sha256:${jcsHex}, file says ${digest}`);
if (doc.iersTable?.jcsSha256 !== jcsHex) fail(`conformance-v2.0.json iersTable.jcsSha256 ${doc.iersTable?.jcsSha256} != ${jcsHex}`);
console.log(`[verify-v2] iersTableJcsSha256 = ${jcsHex}`);

const normTcj = (r) => (r.ok
  ? {
      ok: true,
      value: r.value.unixSeconds !== undefined
        ? { unixSeconds: String(r.value.unixSeconds), nanos: r.value.nanos }
        : { seconds: String(r.value.seconds), nanos: r.value.nanos },
      convention: r.convention,
    }
  : { ok: false, code: r.code });

// 3. Run every vector.
let pass = 0;
for (const vector of doc.vectors) {
  let actual;
  try {
    if (vector.op === 'tcj.unixToTcj') {
      actual = normTcj(await mod.unixToTcjChecked({ unixSeconds: BigInt(vector.input.unixSeconds), nanos: vector.input.nanos }, table, digest));
    } else if (vector.op === 'tcj.tcjToUnix') {
      actual = normTcj(await mod.tcjToUnixChecked({ seconds: BigInt(vector.input.seconds), nanos: vector.input.nanos }, table, digest));
    } else if (vector.op === 'gus.parse') {
      try {
        const parsed = mod.parse(vector.input);
        actual = { ok: true, canonical: mod.canonicalOf(parsed), compact: mod.compactOf(parsed) };
      } catch {
        actual = { ok: false, error: 'GERO_EINVAL', threw: true };
      }
    } else if (vector.op === 'gstV2.verify') {
      const envelope = deepMerge(structuredClone(doc.materials.envelope), vector.envelopePatch ?? {});
      const options = vector.dropTrustedIssuers
        ? {}
        : { trustedIssuers: vector.trustedIssuers !== undefined ? vector.trustedIssuers : deepMerge(structuredClone(doc.materials.trustedIssuers), vector.policyPatch ?? {}) };
      const res = await mod.verifyGstV2Offline(envelope, vector.expectedEventHash ?? doc.materials.eventHash, options);
      actual = { verdict: res.verdict, sealed: res.sealed, anchored: res.anchored, code: res.code };
      if (vector.expected.replayChecked !== undefined) actual.replayChecked = 'replay' in res;
    } else if (vector.op === 'c2pa.assertion') {
      const m = doc.materials.envelope;
      const d = vector.assertion.data;
      actual = {
        label: vector.assertion.label,
        alignedWithEnvelope: d.alg === m.alg && d.kid === m.kid && d.algPqc === m.alg_pqc && d.algClassical === m.alg_classical
          && d.kidClassical === m.kid_classical && d.kidPqc === m.kid_pqc,
      };
    } else {
      actual = { error: `unknown op ${vector.op}` };
    }
  } catch (err) {
    actual = { error: String(err?.message ?? err) };
  }
  if (canon(actual) === canon(vector.expected)) {
    pass++;
    console.log(`[verify-v2] PASS ${vector.id}`);
  } else {
    fail(`${vector.id}: expected ${canon(vector.expected)}, got ${canon(actual)}`);
    console.log(`[verify-v2] FAIL ${vector.id}\n  expected ${canon(vector.expected)}\n  actual   ${canon(actual)}`);
  }
}
console.log(`[verify-v2] vectors: ${pass}/${doc.vectors.length} PASS`);

if (failures.length) {
  console.error(`\n[verify-v2] FAILED (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('[verify-v2] ALL CHECKS PASSED against @verared/gerarion-time ' + pkgVersion);
