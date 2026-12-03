# 0007. A Rust batch scorer behind `MATCHING_ENGINE`, default `ts`

Status: accepted (2026-12-02). Numbers: [`perf/results/rust-scorer.md`](../../perf/results/rust-scorer.md).

## Context

The batched recompute of [ADR 0001](0001-batch-match-recompute.md) scores up to 10,000 applicants in memory with `scoreMatch`. The question was whether moving that scoring to Rust (napi-rs) speeds up the recompute.

## Decision

- `native/matching` is a napi-rs crate with one export, `scoreBatch(vacancy, persons, nowMs)`, which scores N candidates for one vacancy in a single native call. The vacancy crosses the boundary once and the results come back as one array, so the per-call overhead is paid once per chunk and not once per candidate.
- `MATCHING_ENGINE=ts|rust`, default `ts`, is read at boot. With `rust`, a missing or unloadable addon stops the boot with an error that names the path; there is no fallback to `ts`, so a deployment never runs the engine it did not ask for.
- Only the batch recompute goes through the engine. `calculateMatch` (one match, on application create) keeps calling `scoreMatch` directly.
- The port keeps the TypeScript semantics where they are easy to get wrong: `Math.round` ties go toward +infinity (Rust's `f64::round` differs for negatives), `Math.min`/`Math.max` propagate NaN, a `0` or missing year count skips the experience multiplier, the last duplicate competence wins, and an unknown label makes NaN. The truthiness of `salaryMin || salaryMax` is decided on the TypeScript side, because the database returns DECIMAL columns as strings and `"0.00"` is truthy.
- Parity is a Jest test (`match-engine.parity.spec.ts`): 12,000 seeded random vacancy and person pairs (no requirements, zero or null years, missing and invalid dates, boundary experience years, unknown labels, unicode and 6,000-character ids), plus the boundaries of every level at 1 ms either side, compared with `Object.is` on every number. CI builds the addon and runs it with `REQUIRE_NATIVE_ADDON=1`. Mutating one rule in the Rust code (over-qualification cap 0.2 to 0.25) made it fail on every vacancy with an over-qualified candidate; changing the rounding tie from `>=` to `>` also made it fail.
- Build: the addon is built from source in a pinned Rust stage of `Dockerfile.demo` (`rust:1.100.0-alpine3.22`, musl, then copied into the runtime image) and in CI on the runner (glibc). No prebuilt binaries are committed or published. `Cargo.lock` is committed and the crates are pinned with `=`.

## Results

| | |
|---|---|
| Scoring alone, Rust, no boundary | about 0.5 microseconds per candidate (TS: about 3.2), 6x to 12x faster |
| Moving the data across napi | about 8.4 microseconds per candidate: 2.8 in JS mapping to the native shape, about 6 in napi converting nested objects in and out |
| Micro, N = 10,000, all costs included | TS 31.6 ms, Rust 89.1 ms (median of 3 runs), Rust 2.8x slower; N = 100 and 1,000 are 2.6x and 3.0x slower |
| End to end, 10,000-applicant recompute | ts 1.076 s, rust 1.113 s (median of 3), inside the noise; scoring is 3.4% (ts) and 5.2% (rust) of the wall time; 61 SQL statements either way |

## Verdict

Rust is 6x to 12x faster at scoring, and slower overall when called from Node, because the objects that describe each candidate cost about 16 times more to hand over than to score. Even a free handover would save under 40 ms of a 1.1 s recompute, which is SQL-bound. The default stays `ts`; the Rust engine stays available behind the flag, proven equal to the TypeScript one, and costs nothing when it is off.

## Consequences

- The demo image builds Rust on every image build (about 30 s warm, longer cold), and CI has a `native` job. That is the price of keeping the option; deleting `native/` and the engine switch removes it again.
- Not tried: a flat encoding (typed arrays or one buffer per batch) that avoids the object conversion. It is the only change that could make the native path pay off at this scoring cost, and the measured ceiling is the 40 ms above, so it is not worth building for this workload. It would matter if scoring grew far more expensive per candidate.
- The edge case of a level named like an `Object.prototype` key (`constructor`) behaves differently in TypeScript (the table lookup returns a function, giving experience 0) and in Rust (0 years required). `level` is an enum column, so it cannot occur through the API; the parity test does not cover it.
