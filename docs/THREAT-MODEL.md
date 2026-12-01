# Base threat model — v0.2 reference ecosystem

**Status:** review preparation, not an external audit or new normative contract.
**Scope:** frozen v0.1 identity/proof artifacts and the separate opt-in v0.2
temporal sidecar profile. This document changes no schema, signed preimage, vector,
digest, approval decision or trust root. License: CC BY 4.0.

## Assets, actors and trust boundaries

Protect exact signed bytes, identity/key bindings, ordered history, policy inputs,
root/table provenance, private signing keys, replay state, resource budgets and
the distinction between verification, evidence admission and authorization.

Untrusted inputs include DNS/HTTPS responses, forwarded proof packages, compact
JWS, GST envelopes, sidecars, witness receipts, metadata, cache entries and clocks.
An attacker may control arbitrary issuers, relays, domains, self-certified DIDs,
network delivery and one or more witnesses; replay, withhold or reorder evidence;
and send malformed, oversized or contradictory inputs. A host or build dependency
may be compromised. Signing a statement does not make its author independent.

Trusted inputs are an explicitly authenticated issuer/witness root set, versioned
policy, digest-pinned TCJ table, bounded evaluation time and an uncompromised
cryptographic implementation. A relay cannot establish trust by forwarding its
own assertion that a DNS answer or timestamp was verified.

## Attack surfaces and controls

| Surface / attack | Required boundary | Residual risk / evidence needed |
|---|---|---|
| DNS TXT/key substitution, stale or equivocal history | Independently authenticate roots, key fingerprints and exact ordered JWS; preserve DNS `anchoredSeq` | DNS trust and observation freshness depend on the configured bootstrap; full offline DNSSEC is separately gated |
| Cross-subject, cross-artifact or nonce substitution | Independently compute the artifact digest; bind the expected subject, complete receipt and witness nonce | A host passing unrelated local and temporal evaluations can misrepresent their association |
| JSON/JWS ambiguity, duplicate members, non-finite numbers | Strict parsing, fixed profiles and RFC 8785 JCS over the specified signed preimage | Cross-language parser differences need independent negative/mutation vectors |
| Signature forgery or algorithm confusion | Verify all required Ed25519 and ML-DSA components and their bound identifiers; reject unknown profiles | Dependency compromise, side channels and future cryptanalysis remain possible |
| Fake clock or absent/invalid witness | Separate unverified, sealed and anchored; verify root, signature, nonce, radius, freshness and policy | A trusted witness can lie or collude; a signed interval is not physical-clock truth |
| TCJ table substitution or extrapolation | Recompute pinned digest; enforce table horizon and UTC-gap/smear rules | Trust in table provenance and update governance remains explicit |
| Replay, duplicated admission or rollback | Host-owned atomic nonce/sequence admission scoped to issuer and purpose | Portable temporal verification reports `replay: not_checked`; receipt validity alone does not prevent reuse |
| SSRF, fan-out, parser/signature DoS | Bounded acquisition, bytes/depth/signature attempts, deadlines and safe transport | Offline diagnostics must perform zero network/filesystem/socket operations; live acquisition has a separate threat surface |
| Key theft, unauthorized rotation/revocation | Protected key custody and authenticated, versioned lifecycle policy | No automatic HSM/TPM custody or compromise recovery is implied by library publication |
| Disclosure through logs or public projections | Minimize fields, separate public aggregates from governed details, redact secrets and private identity metadata | Consumers own serving, caches, access policy and retention |
| Package/build substitution | Lock dependencies, verify exact package integrity and release/pin evidence | Reproducible local tests and provenance do not replace independent source/security review |

## Cryptographic and temporal model

APW history retains its existing Ed25519/JWS formats. GST v2 requires its bound
hybrid Ed25519 + ML-DSA signature policy, with the existing domain-separated
`GUS3-GST-V2` signing message. Do not silently replace APW signatures with GST.

The `gst-v2-jcs-sha256/1` anchor nonce commits SHA-256 of JCS of the **complete**
sealed GST receipt including signatures. The signature preimage excludes the
signature container as specified by GST; these are different preimages. The
external artifact digest is independently computed from exact bytes, not accepted
from the untrusted receipt. Temporal evidence is never inserted into ProofPackage
or an existing signed JWS log.

`gusroughtime-001` authenticates a nonce-bound witness midpoint/radius interval.
Its verification is not a complete live UDP Roughtime transport or quorum. TCJ is
the continuous atomic coordinate; conversion to UTC/Unix requires the explicitly
digest-pinned table and bounded horizon. Interval uncertainty must survive that
conversion; no invented UTC labels or silent extrapolation are allowed.

An absent witness can yield only `sealed`, with unknown clock and no overall
temporal trust. Under `require: anchored`, reject it with `ANCHOR_REQUIRED`.
An invalid supplied witness is rejected even under `require: sealed`.
Only valid `anchored` with `clock_state: VERIFIED` may claim temporal
`overall_trusted: true`; that flag is not an identity, reputation or access grant.
GST time cannot extend package expiry, DNS/cache TTLs, snapshot age or key windows.

## Explicit non-guarantees

- **Cryptography is not truth:** valid signatures establish binding and control
  of configured keys, not factual accuracy, authorship by a human or intent.
- **Immutability is not availability:** committed bytes may be withheld or lost;
  digests do not supply archives, discovery completeness or censorship resistance.
- Anchoring supplies an upper bound of existence under the witness policy, not
  a minimum creation date, latest-version guarantee or universally correct clock.
- **Single operator is not quorum:** several keys, processes or domains under one
  operator do not constitute independent witnesses. Collusion and common upstream
  clock/network/cloud failures must be considered separately from signature counts.
- Replay protection, settlement, ingress, resource authorization and enforcement
  are host responsibilities. No UI, serving CSP or deployment guarantee is made
  by this specification repository.

## Agility preparation and external audit work

SLH-DSA (FIPS 205) is a prospective hash-based alternative, not an approved v0.2
algorithm. A future opt-in profile must bind parameter sets, combination policy,
domain separation, envelope limits and unsupported-algorithm errors. Larger
signatures require explicit measured byte/CPU budgets; do not silently increase
the existing 64 KiB GST default or downgrade to a remaining signature component.
Ed25519, ML-DSA and SLH-DSA have different assumptions and side-channel risks;
algorithm diversity does not remove root custody or implementation risk.

Before implementation or production claims, independent reviewers should inspect
exact dependency revisions, parser/canonicalization boundaries, profile dispatch,
signature/key encoding, witness lifecycle and interval math, table updates,
replay transactions and resource ceilings. Publish positive/negative cross-language
vectors, fuzz/mutation cases, independent witness failure scenarios, findings and
residual risks. Document scope and exclusions rather than describing this model
or the nine published packages as an external security audit.

## References

- [Opt-in temporal profile](../spec/LTP-TEMPORAL-PROFILE-v0.2-DRAFT.md)
- [Frozen approval record](../spec/LTP-APPROVAL-RECORD.md)
- [Architecture](../spec/LTP-STACK-ARCHITECTURE.md)
- [Roadmap and evidence gates](../ROADMAP.md)
