#!/usr/bin/env node
// CC BY 4.0. Zero-dependency validator for the v0.2.1 release artifacts of
// @verared/spec (unit M-06):
//   1. spec/roots/trust-roots-v1.json            (verared-trust-roots/v1 registry)
//   2. spec/schemas/v0.2/iers-tcj-bundle.schema.json (iers-tcj-bundle/v1 schema)
//   3. spec/vectors/v2/negative-guards-v2.1.json (5 normative negative vectors)
//
// Fail-closed: any violation pushes to `failures` and the process exits 1.
// The script also scans all three artifacts for private-key material
// (PEM markers, JWK private parameters, private/secret/seed key names):
// none of these files may ever contain real private keys or production secrets.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const readJson = (rel) => JSON.parse(readFileSync(resolve(repoRoot, rel), 'utf8'));

const failures = [];
const fail = (msg) => failures.push(msg);
const expect = (cond, msg) => { if (!cond) fail(msg); };

// ---------------------------------------------------------------------------
// Minimal JSON Schema (draft 2020-12) subset validator, sufficient for the
// normative schemas in this repository: $ref (#/$defs/*), type, const, pattern,
// required, properties, additionalProperties:false, items, minItems, minimum,
// minLength, maxLength. Unknown keywords are ignored (annotations).
// ---------------------------------------------------------------------------
function validateSchema(schema, value, path, root, out) {
  if (schema.$ref !== undefined) {
    const ref = schema.$ref;
    if (typeof ref !== 'string' || !ref.startsWith('#/$defs/')) {
      out.push(`${path}: unsupported $ref ${ref}`);
      return;
    }
    const target = ref.slice('#/'.length).split('/').reduce((o, k) => (o == null ? o : o[k]), root);
    if (target === undefined) { out.push(`${path}: unresolvable $ref ${ref}`); return; }
    validateSchema(target, value, path, root, out);
    return;
  }
  if (schema.const !== undefined && value !== schema.const) {
    out.push(`${path}: expected const ${JSON.stringify(schema.const)}, got ${JSON.stringify(value)}`);
  }
  if (schema.type !== undefined) {
    const ok = schema.type === 'object' ? (value !== null && typeof value === 'object' && !Array.isArray(value))
      : schema.type === 'array' ? Array.isArray(value)
      : schema.type === 'integer' ? Number.isInteger(value)
      : schema.type === 'number' ? typeof value === 'number'
      : schema.type === 'string' ? typeof value === 'string'
      : schema.type === 'boolean' ? typeof value === 'boolean'
      : schema.type === 'null' ? value === null
      : false;
    if (!ok) { out.push(`${path}: expected type ${schema.type}, got ${JSON.stringify(value)}`); return; }
  }
  if (schema.pattern !== undefined && typeof value === 'string' && !new RegExp(schema.pattern).test(value)) {
    out.push(`${path}: string ${JSON.stringify(value)} does not match pattern ${schema.pattern}`);
  }
  if (schema.minimum !== undefined && typeof value === 'number' && value < schema.minimum) {
    out.push(`${path}: ${value} < minimum ${schema.minimum}`);
  }
  if (schema.minLength !== undefined && typeof value === 'string' && value.length < schema.minLength) {
    out.push(`${path}: string shorter than minLength ${schema.minLength}`);
  }
  if (schema.maxLength !== undefined && typeof value === 'string' && value.length > schema.maxLength) {
    out.push(`${path}: string longer than maxLength ${schema.maxLength}`);
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required || []) {
      if (!(key in value)) out.push(`${path}: missing required property "${key}"`);
    }
    const props = schema.properties || {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in props)) out.push(`${path}: additional property "${key}" not allowed`);
      }
    }
    for (const [key, sub] of Object.entries(props)) {
      if (key in value) validateSchema(sub, value[key], `${path}.${key}`, root, out);
    }
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      out.push(`${path}: array shorter than minItems ${schema.minItems}`);
    }
    value.forEach((item, i) => validateSchema(schema.items, item, `${path}[${i}]`, root, out));
  }
}

// ---------------------------------------------------------------------------
// Private-key material scan (recursive over parsed JSON + raw text).
// ---------------------------------------------------------------------------
const FORBIDDEN_KEY = /^(?:d|p|q|dp|dq|qi|oth|k|seed|privateKey|private_key|secret|apiKey|api_key)$/i;
const FORBIDDEN_KEY_PART = /(?:private|secret|seed)/i;
const PEM_MARKER = /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----/;

function scanForPrivateMaterial(node, path, out) {
  if (Array.isArray(node)) {
    node.forEach((item, i) => scanForPrivateMaterial(item, `${path}[${i}]`, out));
    return;
  }
  if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (FORBIDDEN_KEY.test(key) || FORBIDDEN_KEY_PART.test(key)) {
        out.push(`${path}.${key}: forbidden private/secret key name`);
      }
      scanForPrivateMaterial(value, `${path}.${key}`, out);
    }
    return;
  }
  if (typeof node === 'string' && PEM_MARKER.test(node)) {
    out.push(`${path}: PEM private-key marker found`);
  }
}

function scanFileForPrivateMaterial(rel) {
  const raw = readFileSync(resolve(repoRoot, rel), 'utf8');
  const out = [];
  if (PEM_MARKER.test(raw)) out.push(`${rel}: PEM private-key marker found in raw text`);
  scanForPrivateMaterial(JSON.parse(raw), rel, out);
  return out;
}

// ---------------------------------------------------------------------------
// 0. Cross-checks: version bump, dual license, gitignore.
// ---------------------------------------------------------------------------
const pkg = readJson('package.json');
expect(pkg.version === '0.2.1', `package.json version must be 0.2.1, got ${pkg.version}`);
expect(pkg.license === '(CC-BY-4.0 AND CC0-1.0)', `package.json license must be the dual SPDX expression, got ${pkg.license}`);
expect(Array.isArray(pkg.files) && pkg.files.includes('spec/') && pkg.files.includes('LICENSE'), 'package.json files must include spec/ and LICENSE');

const licenseText = readFileSync(resolve(repoRoot, 'LICENSE'), 'utf8');
expect(licenseText.includes('Attribution 4.0 International'), 'LICENSE must keep the CC-BY-4.0 text for normative prose');
expect(licenseText.includes('CC0 1.0 Universal'), 'LICENSE must declare the CC0-1.0 dedication for machine artifacts');
for (const dir of ['spec/schemas/', 'spec/vectors/', 'spec/roots/']) {
  expect(licenseText.includes(dir), `LICENSE CC0 dedication must name ${dir}`);
}

const gitignorePath = resolve(repoRoot, '.gitignore');
expect(existsSync(gitignorePath), 'Missing .gitignore');
if (existsSync(gitignorePath)) {
  const gitignore = readFileSync(gitignorePath, 'utf8');
  expect(gitignore.split('\n').some((l) => l.trim() === 'dist-release/'), '.gitignore must contain dist-release/');
}

// ---------------------------------------------------------------------------
// 1. spec/roots/trust-roots-v1.json
// ---------------------------------------------------------------------------
const ROOTS_REL = 'spec/roots/trust-roots-v1.json';
expect(existsSync(resolve(repoRoot, ROOTS_REL)), `Missing ${ROOTS_REL}`);
if (existsSync(resolve(repoRoot, ROOTS_REL))) {
  const roots = readJson(ROOTS_REL);
  expect(roots.schema === 'verared-trust-roots/v1', `trust-roots schema must be "verared-trust-roots/v1", got ${roots.schema}`);
  expect(roots.version === pkg.version, `trust-roots version ${roots.version} must equal package.json version ${pkg.version}`);
  expect(Array.isArray(roots.roots) && roots.roots.length >= 1, 'trust-roots roots must be a non-empty array');
  expect(roots.policy && roots.policy.default === 'fail-closed', 'trust-roots policy.default must be "fail-closed"');
  expect(roots.policy && roots.policy.algorithmDowngrade === 'reject', 'trust-roots policy.algorithmDowngrade must be "reject"');
  expect(roots.policy && roots.policy.hybridSignatureRequired === true, 'trust-roots policy.hybridSignatureRequired must be true');

  const root = (roots.roots || []).find((r) => r.rootId === 'VERARED-SPEC-ROOT');
  expect(root !== undefined, 'trust-roots must declare the VERARED-SPEC-ROOT entry');
  if (root) {
    expect(root.purpose === 'spec-and-iers-bundles', `VERARED-SPEC-ROOT purpose must be "spec-and-iers-bundles", got ${root.purpose}`);
    expect(JSON.stringify(root.algorithms) === JSON.stringify(['ed25519', 'ml-dsa-65']), 'VERARED-SPEC-ROOT algorithms must be ["ed25519","ml-dsa-65"]');
    expect(root.status === 'bootstrap-pending-ceremony', `VERARED-SPEC-ROOT status must be "bootstrap-pending-ceremony", got ${root.status}`);
    expect(root.epoch === 0, `VERARED-SPEC-ROOT epoch must be 0, got ${root.epoch}`);
    expect(root.nextKeyCommitment === null, 'VERARED-SPEC-ROOT nextKeyCommitment must be null before the ceremony');
    expect(Array.isArray(root.publicKeys) && root.publicKeys.length === 0, 'VERARED-SPEC-ROOT must not carry public keys before the ceremony');
  }
  for (const f of scanFileForPrivateMaterial(ROOTS_REL)) fail(f);
  console.log('[verify-release-artifacts] trust-roots-v1.json: structure OK, fail-closed policy OK, no key material');
}

// ---------------------------------------------------------------------------
// 2. spec/schemas/v0.2/iers-tcj-bundle.schema.json
// ---------------------------------------------------------------------------
const SCHEMA_REL = 'spec/schemas/v0.2/iers-tcj-bundle.schema.json';
expect(existsSync(resolve(repoRoot, SCHEMA_REL)), `Missing ${SCHEMA_REL}`);
if (existsSync(resolve(repoRoot, SCHEMA_REL))) {
  const schema = readJson(SCHEMA_REL);
  expect(schema.$schema === 'https://json-schema.org/draft/2020-12/schema', 'iers-tcj-bundle schema must use draft 2020-12 like the other v0.2 schemas');
  expect(schema.additionalProperties === false, 'iers-tcj-bundle root object must set additionalProperties: false');
  for (const field of ['schema', 'tableId', 'sequence', 'publishedAt', 'validUntilUnixSeconds', 'entries', 'digestSha256', 'signatures']) {
    expect((schema.required || []).includes(field), `iers-tcj-bundle schema must require "${field}"`);
  }
  expect(schema.properties?.schema?.const === 'iers-tcj-bundle/v1', 'iers-tcj-bundle schema.properties.schema.const must be "iers-tcj-bundle/v1"');
  expect(schema.properties?.sequence?.minimum === 1, 'iers-tcj-bundle sequence must have minimum 1');
  expect(schema.properties?.entries?.minItems >= 1, 'iers-tcj-bundle entries must have minItems >= 1');
  expect(schema.properties?.digestSha256?.$ref === '#/$defs/hexSha256' || schema.properties?.digestSha256?.pattern === '^[0-9a-f]{64}$', 'iers-tcj-bundle digestSha256 must be 64 lowercase hex chars');
  const sig = schema.$defs?.hybridSignature;
  expect(sig !== undefined, 'iers-tcj-bundle schema must define $defs.hybridSignature');
  if (sig) {
    expect(sig.additionalProperties === false, 'hybridSignature must set additionalProperties: false');
    expect(sig.properties?.alg?.const === 'ed25519+ml-dsa-65', 'hybridSignature alg const must be "ed25519+ml-dsa-65"');
    for (const field of ['alg', 'keyId', 'ed25519', 'mlDsa65']) {
      expect((sig.required || []).includes(field), `hybridSignature must require "${field}"`);
    }
  }
  const leap = schema.$defs?.leapEntry;
  expect(leap !== undefined && leap.additionalProperties === false, 'leapEntry must exist with additionalProperties: false');

  // Positive example must validate; single-primitive variant must be rejected.
  const positive = {
    schema: 'iers-tcj-bundle/v1',
    tableId: 'IERS-C-2026.1',
    sequence: 1,
    publishedAt: '2026-01-01T00:00:00Z',
    validUntilUnixSeconds: '1809129600',
    entries: [{ fromUnixSeconds: '1483228800', taiMinusUtcSeconds: 37 }],
    digestSha256: 'a6187258a85863e259a45f363d98ac5071f007ba4c0b61a1f331bb0b0f562f5b',
    signatures: {
      alg: 'ed25519+ml-dsa-65',
      keyId: 'verared-test-root-2026',
      ed25519: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo',
      mlDsa65: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo',
    },
  };
  const posErrors = [];
  validateSchema(schema, positive, '$', schema, posErrors);
  expect(posErrors.length === 0, `positive iers-tcj-bundle example must validate: ${posErrors.join('; ')}`);

  const downgrade = JSON.parse(JSON.stringify(positive));
  delete downgrade.signatures.mlDsa65;
  const negErrors = [];
  validateSchema(schema, downgrade, '$', schema, negErrors);
  expect(negErrors.length > 0, 'single-primitive (Ed25519-only) signature bundle MUST be rejected by the schema');

  const extra = JSON.parse(JSON.stringify(positive));
  extra.unexpected = true;
  const extraErrors = [];
  validateSchema(schema, extra, '$', schema, extraErrors);
  expect(extraErrors.length > 0, 'bundle with additional properties MUST be rejected by the schema');

  for (const f of scanFileForPrivateMaterial(SCHEMA_REL)) fail(f);
  console.log('[verify-release-artifacts] iers-tcj-bundle.schema.json: draft 2020-12, required fields OK, positive validates, downgrade/extra rejected');
}

// ---------------------------------------------------------------------------
// 3. spec/vectors/v2/negative-guards-v2.1.json (5 normative negative vectors)
// ---------------------------------------------------------------------------
const VECTORS_REL = 'spec/vectors/v2/negative-guards-v2.1.json';
const EXPECTED_VECTORS = [
  ['neg-witness-pqc-downgrade', 'pqc_downgrade_rejected'],
  ['neg-kel-single-primitive', 'hybrid_signature_incomplete'],
  ['neg-rfc6962-leaf-prefix', 'invalid_merkle_leaf_domain'],
  ['neg-plugin-key-did-mismatch', 'key_did_mismatch'],
  ['neg-rfc9421-cross-label-skew', 'rfc9421_label_parameter_mismatch'],
];
expect(existsSync(resolve(repoRoot, VECTORS_REL)), `Missing ${VECTORS_REL}`);
if (existsSync(resolve(repoRoot, VECTORS_REL))) {
  const doc = readJson(VECTORS_REL);
  expect(Array.isArray(doc.vectors), 'negative-guards vectors must be an array');
  const vectors = doc.vectors || [];
  expect(vectors.length === EXPECTED_VECTORS.length, `expected exactly ${EXPECTED_VECTORS.length} negative vectors, got ${vectors.length}`);
  for (const [id, code] of EXPECTED_VECTORS) {
    const v = vectors.find((x) => x.id === id);
    expect(v !== undefined, `missing negative vector ${id}`);
    if (!v) continue;
    expect(typeof v.category === 'string' && v.category.length > 0, `${id}: category must be a non-empty string`);
    expect(v.expectedValid === false, `${id}: expectedValid must be false`);
    expect(v.expectedError === code, `${id}: expectedError must be "${code}", got ${v.expectedError}`);
    expect(typeof v.description === 'string' && v.description.length > 0, `${id}: description must be non-empty`);
    expect(v.input !== null && typeof v.input === 'object', `${id}: input must be an object`);
  }
  for (const f of scanFileForPrivateMaterial(VECTORS_REL)) fail(f);
  console.log(`[verify-release-artifacts] negative-guards-v2.1.json: ${vectors.length}/${EXPECTED_VECTORS.length} normative negative vectors OK, no key material`);
}

// ---------------------------------------------------------------------------
if (failures.length) {
  console.error(`\n[verify-release-artifacts] FAILED (${failures.length} issue(s)):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('[verify-release-artifacts] ALL CHECKS PASSED');
