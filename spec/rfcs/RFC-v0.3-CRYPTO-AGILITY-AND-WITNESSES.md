# RFC v0.3 — Crypto agility (SLH-DSA) and multi-witness quorum — DRAFT

**Status:** DRAFT RFC for owner review. Non-normative proposal; it is not an
approved profile, an S4/S6 release, an authorization to implement, or a
security audit. It changes no frozen artifact: the 18 pinned SHA-256 normative
files, the 5 `.schema.json` files and 90 vectors of `v0.1`, the 5 JCS corpus
digests, `schemas/v0.1/manifest.json`, the tag `v0.1.0-draft.1` and every file
under [../schemas/v0.2/](../schemas/v0.2/) remain byte-for-byte intact
(re-verified by [../../scripts/verify-spec.mjs](../../scripts/verify-spec.mjs)).
**License:** CC BY 4.0. **Author:** Gerardo Loyola.

## 1. Scope and relationship to v0.1 / v0.2

This RFC drafts two **opt-in** extensions of the temporal profile:

1. **Cryptographic agility (hash-based Plan B):** an opt-in SLH-DSA
   (FIPS 205) signature layer alongside the existing Ed25519 + ML-DSA hybrid.
2. **Multi-witness quorum and live `WitnessTransport`:** k-of-n independent
   Roughtime witnesses with TCJ window intersection, witness key rotation
   and revocation, and mitigation of the single-operator risk.

Neither extension modifies the frozen `v0.1` baseline, the `v0.2` profile
identifiers (`gst-v2-jcs-sha256/1`, `gusroughtime-001`) or any signed bytes of
existing receipts. `anchoredSeq` (the DNS TXT field of the APW log) keeps its
v0.1 meaning of structural history anchoring; it is **never** reinterpreted as
a GTS temporal anchor.

## 2. Cryptographic agility — SLH-DSA (FIPS 205) as the hash-based Plan B

### 2.1 Motivation

ML-DSA (FIPS 204) is a lattice-based scheme whose security rests on structured
lattice assumptions. A conservative, structure-minimal Plan B is a
stateless hash-based signature scheme: SLH-DSA (FIPS 205) relies only on the
security of the underlying hash function. This RFC proposes it as an opt-in
alternative post-quantum layer, never as a replacement that silently rewrites
existing envelopes.

### 2.2 Algorithm identifiers (draft)

The GST v2 envelope keeps its hybrid descriptor shape
(`alg`, `alg_classical`, `alg_pqc`, `kid_classical`, `kid_pqc`,
`pub_classical`, `pub_pqc`) and adds **opt-in** `alg_pqc` values:

| `alg_pqc` (draft) | FIPS 205 parameter set | pk size | signature size |
|---|---|---|---|
| `SLH-DSA-128s` | SLH-DSA-SHA2-128s | 32 B | 7 856 B |
| `SLH-DSA-128f` | SLH-DSA-SHA2-128f | 32 B | 17 088 B |
| `SLH-DSA-192s` | SLH-DSA-SHA2-192s | 48 B | 16 224 B |
| `SLH-DSA-192f` | SLH-DSA-SHA2-192f | 48 B | 35 664 B |
| `SLH-DSA-256s` | SLH-DSA-SHA2-256s | 64 B | 29 792 B |
| `SLH-DSA-256f` | SLH-DSA-SHA2-256f | 64 B | 49 856 B |

The composite `alg` value follows the existing rule:
`HYBRID-ED25519-${alg_pqc}`. The classical layer stays Ed25519; a future RFC
may propose classical agility separately.

### 2.3 Envelope size limits

The `v0.2` default limit (64 KiB of UTF-8 envelope bytes) is insufficient for
SLH-DSA signatures. This RFC drafts **explicit per-algorithm caps**, always
bounded integers, never `Infinity` and never unbounded:

| `alg_pqc` | Default `maxBytes` (draft) |
|---|---|
| ML-DSA-44 / 65 / 87 | 64 KiB (unchanged from v0.2) |
| SLH-DSA-128s / 128f | 128 KiB |
| SLH-DSA-192s / 192f | 192 KiB |
| SLH-DSA-256s / 256f | 256 KiB |

An envelope larger than its algorithm's cap is rejected
(`ENVELOPE_TOO_LARGE`), exactly as in `v0.2`. The anchor nonce preimage
remains `SHA-256(UTF8(JCS(complete GST)))` from
`gst-v2-jcs-sha256/1`: **the binding profile does not change**, only the
signature descriptor layer does.

### 2.4 Fail-closed adoption, without downgrade

- Unknown `alg_pqc` → `unsupported` (the verifier never retries with a weaker
  algorithm and never re-interprets the envelope under another profile).
- The issuer policy must **explicitly enumerate** the permitted post-quantum
  algorithms per issuer (draft: `allowedPqcAlgorithms`, extending the
  existing per-issuer level allow-list); an algorithm not listed is rejected.
- A receipt signed with an unlisted or unknown algorithm never promotes trust,
  never downgrades to `sealed`, and never appears as `anchored`.
- Mixed-algorithm re-issuance (re-signing the same payload under a different
  algorithm) produces a **new** envelope and therefore a new anchor nonce; it
  is a new commitment, not an upgrade of the old one.

## 3. Multi-witness quorum and live `WitnessTransport`

### 3.1 k-of-n semantics (draft)

`v0.2` verifies one optional anchor. This RFC drafts a quorum mode that is a
strict superset: policy `require: "anchored"` gains an optional
`minWitnesses` (k) over the `allowedWitnessIds` (n):

1. Each supplied witness proof is verified **independently** under
   `gusroughtime-001` (same signed-bytes layout, same nonce binding).
2. Accepted anchors yield TCJ windows `[midpoint_i − radius_i,
   midpoint_i + radius_i]`. The quorum window is the **intersection**
   `[max(lower_i), min(upper_i)]` over the accepted anchors.
3. `anchored` requires: at least k distinct accepted witnesses, a non-empty
   window intersection, and every freshness/validity rule of `v0.2`
   (per-witness radius, key windows, revocation, table horizon).
4. With `k = 1` and one proof, semantics reduce exactly to `v0.2` — the
   quorum is backward-compatible by construction.
5. `overall_trusted: true` and `clock_state: "VERIFIED"` remain reachable
   **only** through the accepted quorum (draft `source: "witness-quorum"`
   when k > 1). `sealed` never promotes; a single invalid supplied proof is
   never ignored, even under `require: "sealed"`.

### 3.2 Witness key rotation and revocation

Witness roots keep the `v0.2` shape (`id`, `ed25519PublicKey`, `validFrom`,
`validUntil`, `revokedAt`, all explicit or `null`). This RFC drafts:

- Rotation: a witness may publish a new key under the same witness `id`; the
  anchors remain verifiable against the historical roots, exactly as APW key
  rotation preserves history. The evaluation instant decides which root
  applies; no anchor is re-written on rotation.
- Revocation: checked at the trusted evaluation time (never a time taken from
  the proof). A revoked witness's anchors still verify cryptographically but
  cannot promote an evaluation at or after `revokedAt`.
- Policy freshness: `maxAnchorAgeSeconds` applies to the **quorum window's
  lower bound**, not to the freshest single anchor, so an old co-witness
  cannot smuggle a stale existence bound into a fresh quorum.

### 3.3 Single-operator risk mitigation (draft)

- Draft policy field `minDistinctOperators`: the accepted witnesses must map
  to at least that many distinct operator identities (draft: an
  `operatorId` attribute in the witness root, disjoint-key, bound by the same
  key-window rules).
- Honest limit: a quorum raises the cost of collusion and removes the
  single-key compromise failure mode; it does **not** eliminate collusion, nor
  prove witness clock honesty beyond each signed window, nor replace the
  trusted evaluation time.
- As in `v0.2`: replay admission (`replay: "not_checked"`) stays with the
  host, atomically; the verifier remains offline and pure.

### 3.4 Live `WitnessTransport`

The `v0.2` verifier consumes externally supplied proofs. This RFC drafts the
**live** acquisition side, out of the offline verifier core:

- `WitnessTransport.obtain({ nonce, signal })` MAY fan out to k-of-n live
  witnesses, but the verifier never accepts nonces, midpoints or radii from
  the transport result; those are attacker-controlled until each proof is
  verified against the trusted roots.
- Transport failures degrade honestly: fewer than k verifiable proofs means
  the quorum verdict is `sealed` + `ANCHOR_REQUIRED` (or `unverified` on
  binding failure), never a partial or "best effort" anchored.
- No network I/O, retry policy or witness discovery is normative here; the
  offline contract of the verifier is unchanged.

## 4. Strict compatibility matrix

| Artifact | Status under this RFC |
|---|---|
| `v0.1` baseline (18 SHA-256 normative files, 5 `.schema.json`, 90 vectors, 5 JCS corpus digests, tag `v0.1.0-draft.1`) | **Frozen, unchanged, verifiable** — this RFC adds no edits |
| `v0.2` temporal profile (`gst-v2-jcs-sha256/1`, `gusroughtime-001`, [../schemas/v0.2/](../schemas/v0.2/), [../vectors/temporal/v0.2/](../vectors/temporal/v0.2/)) | **Unchanged and verifiable** — SLH-DSA changes only the `alg_pqc` descriptor layer; the quorum reduces to `v0.2` with k = 1 |
| APW `anchoredSeq` (DNS TXT) | Unchanged meaning (structural history anchor); **never** a GTS temporal anchor |
| Existing signed receipts | Byte-for-byte verifiable; new algorithms produce new envelopes, never rewrites |

## 5. Test vectors and commitments (upon approval, draft)

Upon owner approval, deterministic vectors would be added under
`spec/vectors/temporal/v0.3/` (positives: SLH-DSA envelope, k-of-n quorum
intersection; negatives: unknown `alg_pqc`, oversized envelope, k−1 valid
anchors, stale co-witness, revoked witness) plus a separate commitments
register entry, following the `v0.2` digest rule
(`base64url(SHA256(UTF8(RFC8785-JCS(parsedVector))))`).

## 6. Honest limits

- SLH-DSA inclusion is a risk-diversification proposal, not a NIST
  endorsement statement nor a claim of cryptanalysis of parameter sets.
- The quorum does not prove witness independence in any formal sense; it
  raises the collusion threshold set by policy.
- Nothing in this RFC claims external cryptographic audit, runtime
  hardening, or normative approval. Every check that has not run is reported
  as not run.
