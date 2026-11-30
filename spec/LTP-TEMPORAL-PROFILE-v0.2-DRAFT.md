# Temporal profile v0.2 (opt-in) — DRAFT proposal

**Status:** DRAFT for owner review; opt-in profile, not approved architecture.
It changes no frozen v0.1 artifact: the 18 pinned SHA-256 normative files, the
5 schema/corpus `.schema.json` files, `schemas/v0.1/manifest.json`, the 90 LTP
vectors and the tag `v0.1.0-draft.1` remain byte-for-byte intact (re-verified
by [../scripts/verify-spec.mjs](../scripts/verify-spec.mjs)).
**License:** CC BY 4.0. **Author:** Gerardo Loyola.

## 1. Scope

This profile defines an **external temporal sidecar** that binds an artifact
digest to a sealed GST v2 receipt and, optionally, to an external witness
anchor. It is independent of the APW DNS-anchored log (`anchoredSeq`):
**it does not replace, weaken or extend APW history**; it only adds a local,
verifiable statement about one artifact at one evaluation time.

| Artifact | Contract |
|---|---|
| [schemas/v0.2/temporal-sidecar.schema.json](./schemas/v0.2/temporal-sidecar.schema.json) | The external sidecar message (`typ: ltp-temporal-sidecar`). |
| [schemas/v0.2/temporal-verification-result.schema.json](./schemas/v0.2/temporal-verification-result.schema.json) | The fail-closed verification result (`unverified` / `sealed` / `anchored`). |
| [schemas/v0.2/temporal-commitment.schema.json](./schemas/v0.2/temporal-commitment.schema.json) | One entry of the separate commitments register. |
| [schemas/v0.2/manifest.json](./schemas/v0.2/manifest.json) | v0.2 schema bundle with per-schema JCS/SHA-256 commitments. |
| [vectors/temporal/v0.2/manifest.json](./vectors/temporal/v0.2/manifest.json) | Deterministic vectors with per-file commitments. |

All schemas are JSON Schema 2020-12, self-contained (no cross-version `$ref`,
no remote resolution, no defaults or coercion), following the
[S1 serialization contract](./LTP-SERIALIZATION-DRAFT-v0.1.md) and the
[stack architecture](./LTP-STACK-ARCHITECTURE.md).

## 2. Binding profile `gst-v2-jcs-sha256/1`

1. The anchor nonce commits the **complete sealed GST v2 receipt** (including
   `sigs`), not the artifact hash alone:
   `anchorNonce = SHA-256(UTF8(JCS(completeGST)))`, exactly 32 raw bytes.
2. The sidecar is **external**: a top-level `anchor` member inside the GST
   object is forbidden (reject, never silently delete a signed field).
3. The GST signature message remains
   `UTF8("GUS3-GST-V2\u0000") || UTF8(JCS(payloadWithoutSigs))`; the nonce
   preimage differs from the signature message only in that `sigs` is
   included.
4. `artifactHash` is `sha256:<64 lowercase hex>` computed independently by the
   caller, never copied from the untrusted receipt.

## 3. Witness profile `gusroughtime-001`

The witness receipt (`type: "gusroughtime-001"`) signs
`"GUS-ROUGH-TIME" \n nonce \n midpoint \n radius` with Ed25519 and yields the
assertion window `[midpoint - radius, midpoint + radius]`. The witness is a
witness, not an authority: the window is a bound, never the truth of an
instant. Full UDP Roughtime transport and multi-witness quorum are out of
scope.

## 4. Verdicts and fail-closed separation

| Verdict | Meaning | `accepted` | `overallTrusted` | `clockState` |
|---|---|---|---|---|
| `unverified` | any check failed; never a success | false | false | UNKNOWN |
| `sealed` | GST signatures + internal temporal coherence OK; no anchor | policy-dependent | **false** | UNKNOWN |
| `anchored` | sealed + anchor, binding, roots, validity window, pinned TCJ table and policy verified | true (only under `policyRequire: anchored`) | true | VERIFIED (`source: "witness-window"`) |

Fail-closed rules (MUST):

- `policyRequire: "anchored"` without a valid anchor → `ANCHOR_REQUIRED`,
  `accepted: false`. No silent downgrade to sealed.
- An **invalid anchor supplied under `require: "sealed"` is also rejected**;
  absence of an anchor is not an error under sealed, but a wrong one is.
- `sealed` never elevates `overallTrusted` or `clockState`.
- Unknown `bindingProfile`/`witnessProfile` → `unverified`
  (`*_UNSUPPORTED`); the pinned constants are
  `"gst-v2-jcs-sha256/1"` and `"gusroughtime-001"`.

## 5. Pinned TCJ table

The TCJ table is **digest-pinned**: its canonical bytes must hash to the
declared `digest`. The horizon is inclusive with nanos zero; evaluation at
+1 ns or one second past it is `TABLE_EXTRAPOLATED`. No smear, no invented
Unix labels for `UTC_GAP` intercalary seconds, no extrapolation.

## 6. Honest limits

- `anchored` proves only an **upper bound of existence** under the chosen
  policy at evaluation time. It does **not** prove truth of content, human
  authorship, minimum creation date, latest version, or the honesty of the
  witness clock beyond its signed window.
- It does **not** replace the APW `anchoredSeq` DNS log; the two anchors are
  independent and neither subsumes the other.
- No multi-witness quorum; `replay: "not_checked"` in every branch — atomic
  anti-replay admission (nonce/seq deduplication) is the host's
  responsibility.
- Bigint coordinates (`seconds`) serialize as decimal strings, `nanos` as an
  integer in `[0, 999999999]`.

## 7. Test vectors

See [vectors/temporal/v0.2/README.md](./vectors/temporal/v0.2/README.md):
six deterministic vectors (sealed, anchored, and four fail-closed negatives)
plus the separate commitments register
([vectors/temporal/v0.2/commitments.json](./vectors/temporal/v0.2/commitments.json)).
