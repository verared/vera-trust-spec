#!/usr/bin/env node
// CC BY 4.0. Deterministic release packaging gate (Gate a) for @verared/spec.
//
// 0. Runs scripts/verify-release-artifacts.mjs (trust-roots-v1, iers-tcj-bundle
//    schema, 5 normative negative vectors, dual-license metadata).
// 1. Gate (a): if process.env.GITHUB_REF_NAME is defined, the ref name without
//    its leading "v" must be identical to package.json.version — fail-closed
//    exit 1 on any mismatch (prevents tagging a release with the wrong version).
// 2. `npm pack --dry-run --json` — asserts the tarball contains ONLY the
//    allowlist (spec/, architecture/, LICENSE, README.md, package.json) and
//    never node_modules / .git.
// 3. `npm pack` into dist-release/ (gitignored) — produces
//    verared-spec-<version>.tgz, writes dist-release/SHA256SUMS and verifies it
//    with `sha256sum -c SHA256SUMS`.
// 4. Asserts the tarball actually contains the v0.2.1 normative artifacts:
//    spec/roots/trust-roots-v1.json, spec/schemas/v0.2/iers-tcj-bundle.schema.json
//    and spec/vectors/v2/negative-guards-v2.1.json.
// 5. Prints the precalculated release block (tag, tarball filename/sha256,
//    iersTableJcsSha256, vectorsV2Sha256) ready to paste into SPEC-PIN.json.
//
// dist-release/ is a build output directory: it is gitignored and must be
// deleted before committing. Recalculate the tarball sha256 after merging to
// main, on the exact commit that will carry the tag.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const ALLOWLIST = [/^spec\//, /^architecture\//];
const ALWAYS_OK = new Set(['package.json', 'README.md', 'LICENSE']);
const FORBIDDEN = /node_modules|(^|\/)\.git(\/|$)/;
const REQUIRED_TARBALL_PATHS = [
  'spec/roots/trust-roots-v1.json',
  'spec/schemas/v0.2/iers-tcj-bundle.schema.json',
  'spec/vectors/v2/negative-guards-v2.1.json',
];

const failures = [];
const fail = (msg) => failures.push(msg);
const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');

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

const pkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));

// 0. Normative release artifacts must validate before anything is packed.
execFileSync(process.execPath, [resolve(repoRoot, 'scripts/verify-release-artifacts.mjs')], { cwd: repoRoot, stdio: 'inherit' });

// 1. Gate (a): tag/ref name must match package.json.version (fail-closed).
const refName = process.env.GITHUB_REF_NAME;
if (refName !== undefined && refName !== '') {
  const refVersion = refName.startsWith('v') ? refName.slice(1) : refName;
  if (refVersion !== pkg.version) {
    console.error(`[pack-release] Gate (a) FAILED: GITHUB_REF_NAME "${refName}" (version "${refVersion}") != package.json version "${pkg.version}"`);
    process.exit(1);
  }
  console.log(`[pack-release] Gate (a): GITHUB_REF_NAME "${refName}" matches package.json version ${pkg.version}`);
} else {
  console.log('[pack-release] Gate (a): GITHUB_REF_NAME not defined (local run), skipping tag match');
}

// 2. Dry-run listing.
const dryStdout = execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
let dry;
try {
  dry = JSON.parse(dryStdout);
} catch {
  const start = dryStdout.indexOf('[');
  dry = JSON.parse(dryStdout.slice(start));
}
const entry = Array.isArray(dry) ? dry[0] : dry;
const paths = entry.files.map((f) => (typeof f === 'string' ? f : f.path));
for (const p of paths) {
  if (FORBIDDEN.test(p)) fail(`tarball would include forbidden path: ${p}`);
  else if (!ALWAYS_OK.has(p) && !ALLOWLIST.some((re) => re.test(p))) fail(`tarball path outside allowlist: ${p}`);
}
console.log(`[pack-release] dry-run: ${paths.length} files, allowlist OK, no node_modules/.git`);

// 3. Real pack into dist-release/ (gitignored build output).
const distDir = resolve(repoRoot, 'dist-release');
rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });
execFileSync('npm', ['pack', '--pack-destination', distDir], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const expectedTgzName = `${pkg.name.replace('@', '').replace('/', '-')}-${pkg.version}.tgz`;
const tgzName = readdirSync(distDir).find((f) => f.endsWith('.tgz'));
if (!tgzName) fail('npm pack produced no .tgz in dist-release/');
else if (tgzName !== expectedTgzName) fail(`tarball filename ${tgzName} != expected ${expectedTgzName}`);

if (tgzName && tgzName === expectedTgzName) {
  const tgzPath = join(distDir, tgzName);
  const tgzSha256 = sha256Hex(readFileSync(tgzPath));
  const tgzSize = statSync(tgzPath).size;

  // SHA256SUMS + independent verification with sha256sum -c.
  const sumsPath = join(distDir, 'SHA256SUMS');
  writeFileSync(sumsPath, `${tgzSha256}  ${tgzName}\n`);
  try {
    execFileSync('sha256sum', ['-c', 'SHA256SUMS'], { cwd: distDir, stdio: ['ignore', 'pipe', 'pipe'] });
    console.log(`[pack-release] SHA256SUMS verified with sha256sum -c: ${tgzSha256}  ${tgzName}`);
  } catch (err) {
    fail(`sha256sum -c SHA256SUMS failed: ${err.message}`);
  }

  // 4. The tarball must contain the v0.2.1 normative artifacts.
  const listing = execFileSync('tar', ['-tzf', tgzPath], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n');
  for (const rel of REQUIRED_TARBALL_PATHS) {
    if (!listing.includes(`package/${rel}`)) fail(`tarball is missing required artifact: ${rel}`);
  }
  if (!failures.length) console.log(`[pack-release] tarball contains all ${REQUIRED_TARBALL_PATHS.length} required v0.2.1 artifacts`);

  // 5. Digests of the normative v2 artifacts.
  const iersPath = resolve(repoRoot, 'spec/vectors/temporal/v0.2/iers-c-2026.1.json');
  const vectorsPath = resolve(repoRoot, 'spec/vectors/v2/conformance-v2.0.json');
  const iersRaw = readFileSync(iersPath, 'utf8');
  const iers = JSON.parse(iersRaw);
  const preimage = {
    id: iers.id,
    smearPolicy: 'reject',
    validUntilUnixSeconds: iers.validUntilUnixSeconds,
    entries: iers.entries,
  };
  const iersTableJcsSha256 = sha256Hex(Buffer.from(jcsCanonicalize(preimage), 'utf8'));
  const vectorsRaw = readFileSync(vectorsPath);
  const vectorsV2Sha256 = sha256Hex(vectorsRaw);
  const vectorsV2JcsSha256 = sha256Hex(Buffer.from(jcsCanonicalize(JSON.parse(vectorsRaw.toString('utf8'))), 'utf8'));

  if (`sha256:${iersTableJcsSha256}` !== iers.digest) fail('iers digest field does not match its own JCS preimage');

  const block = {
    tag: `v${pkg.version}`,
    package: pkg.name,
    version: pkg.version,
    tarballFilename: tgzName,
    tarballSha256: tgzSha256,
    tarballSizeBytes: tgzSize,
    tarballFiles: paths.length,
    iersTableFile: 'spec/vectors/temporal/v0.2/iers-c-2026.1.json',
    iersTableJcsSha256,
    vectorsV2File: 'spec/vectors/v2/conformance-v2.0.json',
    vectorsV2Sha256,
    vectorsV2JcsSha256,
    note: 'Recalculate tarballSha256 on the final tagged commit after merging to main.',
  };
  console.log('[pack-release] release block:\n' + JSON.stringify(block, null, 2));
}

if (readdirSync(repoRoot).some((f) => f.endsWith('.tgz'))) {
  fail('a .tgz was left in the repository root; the tree must stay clean (use dist-release/)');
}

if (failures.length) {
  console.error(`\n[pack-release] FAILED (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('[pack-release] ALL CHECKS PASSED; output in dist-release/ (gitignored, delete before commit)');
