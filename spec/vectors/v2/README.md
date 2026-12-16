# Conformance vectors v2 (`conformance-v2.0`)

Normative vector set for the `v0.2.0` release line of `@verared/spec`. It is
additive: nothing under `vectors/ltp/`, `vectors/svri/`, `vectors/temporal/v0.2/`
(except the new IERS table file) or `vectors/v1.3/` is modified, and the `v0.1`
baseline pinned in `../LTP-APPROVAL-RECORD.md` (18 SHA-256 files, 5 JCS digests)
is untouched.

- Machine-readable vectors: [conformance-v2.0.json](./conformance-v2.0.json) (30 vectors)
- Frozen IERS table artifact: [iers-c-2026.1.json](../temporal/v0.2/iers-c-2026.1.json)
- Temporal schemas (v0.2 sidecar profile): [manifest.json](../../schemas/v0.2/manifest.json)

## Cross-check target

Every vector was executed against `@verared/gerarion-time` **0.2.0** (the
published tarball and the `gerarion` source build behave identically; no API
change and no `0.3.0` is required). Re-run locally with:

```sh
npm run verify:v2        # uses ../gerarion dist, or $GERAION_TIME_DIST
npm run pack:check        # allowlist check + tarball sha256 release block
```

## Contents

| Group | Vectors | Covers |
|---|---|---|
| `gus.v2.*` | 15 | `unixSeconds ↔ TCJ` conversions around the 2017 leap second (36 s → 37 s, no off-by-one), the `validUntilUnixSeconds` horizon (`1809129600` valid, `+1 s` / `+1 ns` → `TABLE_EXTRAPOLATED`), 1958/1972 conventions, canonical vs compact GUS grammar |
| `hybrid.v2.*` | 8 | GST v2 hybrid envelope `HYBRID-ED25519-ML-DSA-65`: valid vector plus fail-closed negatives (alg tamper, kid tamper, ML-DSA public-key substitution, Ed25519-only downgrade, disallowed ML-DSA level, invalid/missing half of the pair) |
| `gst-v2.*` | 6 | `verifyGstV2Offline` sealed vector and negatives (untrusted issuer, missing issuer policy, `event_hash` mismatch, TCJ outside the IERS horizon), plus the nonce-replay contract note |
| `c2pa.v2.*` | 1 | Neutral C2PA assertion label `org.verared.pqc` aligned with the signed `alg`/`kid` of the hybrid envelope |

## IERS table `IERS-C-2026.1`

The table artifact is the wire form expected by `validateTcjTable()` in
`@verared/gerarion-time`: exactly the keys `id`, `digest`,
`validUntilUnixSeconds`, `entries`, `smearPolicy`, with bigint coordinates as
decimal strings. `digest` is `sha256:` + lowercase hex of the SHA-256 over
the UTF-8 RFC 8785 (JCS) serialization of the preimage
`{id, smearPolicy:"reject", validUntilUnixSeconds, entries}` — the same rule
implemented by `validateTcjTable()` itself. Current value:

- `id`: `IERS-C-2026.1`
- `digest` / `iersTableJcsSha256`: `sha256:a6187258a85863e259a45f363d98ac5071f007ba4c0b61a1f331bb0b0f562f5b`
- `validUntilUnixSeconds`: `1809129600` (`2027-05-01T00:00:00Z`)
- `smearPolicy`: `reject`
- 29 entries, last one `[1483228800, 37]` (37 s since 2017-01-01)

`TCJ = TAI + 8400 s` (`TCJ_OFFSET_SECONDS`); `8437` is a derived reading
(TAI−UTC 37 s + 8400 s), never a hardcoded constant. Do not add extra keys such
as `tcjOffsetSeconds` inside the table JSON: `validateTcjTable()` rejects any
key outside its allowlist.

## Key material and replay contract

All key material in `conformance-v2.0.json` is **public test-only** data (the
parity fixture published in [verared/gerarion](https://github.com/verared/gerarion));
no private keys or seeds are included. `verifyGstV2Offline` never checks nonce
replay — a `sealed` verdict says nothing about `(issuer, seq)`/nonce reuse.
Anti-replay is the consumer's stateful `ReplayStore` layer and a repeated nonce
MUST be rejected there, fail-closed.
