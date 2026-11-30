# Temporal profile v0.2 — deterministic vectors (draft, opt-in)

**Status:** draft proposal for owner review. **License:** CC BY 4.0.
These vectors cover the opt-in temporal sidecar profile (`bindingProfile:
"gst-v2-jcs-sha256/1"`, `witnessProfile: "gusroughtime-001"`). They do not
modify the frozen LTP corpora (`vectors/ltp/v0.1`, `v0.2`, `v0.3`) or the
frozen schema bundle (`schemas/v0.1`); their digests are pinned separately in
[manifest.json](./manifest.json).

## Vectors and expected verdicts

| Vector | Case | schemaValid | verdict | accepted | code |
|---|---|---|---|---|---|
| [tv-01-sealed.json](./tv-01-sealed.json) | valid sidecar, `policyRequire: sealed`, no anchor | true | `sealed` | true | `OK` |
| [tv-02-anchored.json](./tv-02-anchored.json) | anchored + witness nonce matches | true | `anchored` | true | `OK` |
| [tv-03-binding-profile-unsupported.json](./tv-03-binding-profile-unsupported.json) | wrong `bindingProfile` (schema const) | false | `unverified` | false | `BINDING_PROFILE_UNSUPPORTED` |
| [tv-04-anchor-required.json](./tv-04-anchor-required.json) | `policyRequire: anchored` without anchor | true | `sealed` | false | `ANCHOR_REQUIRED` |
| [tv-05-nonce-mismatch.json](./tv-05-nonce-mismatch.json) | witness nonce ≠ commitment | true | `unverified` | false | `NONCE_MISMATCH` |
| [tv-06-table-extrapolated.json](./tv-06-table-extrapolated.json) | evaluation past TCJ horizon | true | `unverified` | false | `TABLE_EXTRAPOLATED` |

Invariants enforced by these vectors: `sealed` never sets
`overallTrusted: true` or `clockState: VERIFIED`; `anchored` always sets
both plus `source: "witness-window"`; every failure is fail-closed
(`unverified`/`accepted: false`) with no silent downgrade; an invalid anchor
supplied under `require: "sealed"` is also rejected.

## Commitments register

[commitments.json](./commitments.json) is the separate commitments register
for the temporal sidecar (one `ltp-temporal-commitment` entry per verified
sidecar, validated against
[../../../schemas/v0.2/temporal-commitment.schema.json](../../../schemas/v0.2/temporal-commitment.schema.json)).
`unverified` entries are retained, never deleted. `sidecarDigest` is
`base64url(SHA256(UTF8(JCS(sidecar))))`.

## Re-verification

From the repository root:

```bash
node scripts/verify-spec.mjs   # parses all new JSON, re-checks 18/18 SHA-256 + 5/5 JCS of the frozen v0.1 baseline
```
