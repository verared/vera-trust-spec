#!/usr/bin/env node
// CC BY 4.0. Deterministic release packaging check for @verared/spec.
//
// 1. `npm pack --dry-run --json` — asserts the tarball contains ONLY the
//    allowlist (spec/, architecture/, LICENSE, README.md, package.json) and
//    never node_modules / .git.
// 2. `npm pack` into a fresh OS temp dir — computes the tarball sha256,
//    then removes the temp dir so the working tree stays clean.
// 3. Prints the precalculated release block (tag, tarball filename/sha256,
//    iersTableJcsSha256, vectorsV2Sha256) ready to paste into SPEC-PIN.json.
//
// Writes nothing inside the repository. Recalculate the tarball sha256 after
// merging to main, on the exact commit that will carry the tag.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const ALLOWLIST = [/^spec\//, /^architecture\//];
const ALWAYS_OK = new Set(['package.json', 'README.md', 'LICENSE']);
const FORBIDDEN = /node_modules|(^|\/)\.git(\/|$)/;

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

// 1. Dry-run listing.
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

// 2. Real pack into a temp dir outside the repo.
const tmp = mkdtempSync(join(tmpdir(), 'verared-spec-pack-'));
try {
  execFileSync('npm', ['pack', '--pack-destination', tmp], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const tgzName = readdirSync(tmp).find((f) => f.endsWith('.tgz'));
  if (!tgzName) fail('npm pack produced no .tgz in the temp dir');
  const tgzPath = join(tmp, tgzName);
  const tgzSha256 = sha256Hex(readFileSync(tgzPath));
  const tgzSize = statSync(tgzPath).size;

  // 3. Digests of the normative v2 artifacts.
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
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (existsSync(join(repoRoot, `${pkg.name.replace('@', '').replace('/', '-')}-${pkg.version}.tgz`))) {
  fail('a .tgz was left in the repository root; the tree must stay clean');
}

if (failures.length) {
  console.error(`\n[pack-release] FAILED (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('[pack-release] ALL CHECKS PASSED; temp .tgz removed, working tree clean');
