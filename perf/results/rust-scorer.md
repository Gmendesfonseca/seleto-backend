# Rust batch scorer vs the TypeScript scorer

Measured 2026-12-02 on branch `feat/m15-rust-scorer`. Decision record: [`docs/adr/0007-rust-batch-scorer.md`](../../docs/adr/0007-rust-batch-scorer.md). Scripts: `perf/scorer/`.

**Verdict:** in-process, the Rust engine is slower than the TypeScript one end to end (about 2.8x at 10,000 candidates), because moving the data across the Node boundary costs about 16 times what the scoring itself costs in Rust. In the real recompute scoring is 3 to 5% of the wall time, so the engine is irrelevant there. The default stays `ts`.

## Machine

Intel Core i7-13650HX (20 logical cores), 31 GB RAM, Node v24.19.0, Rust 1.100.0, napi 3.16.2. The machine was shared and loaded (load average 3.5 to 4.9 during the runs), so read ratios, not absolute times.

## 1. Micro benchmark

`perf/scorer/micro-bench.ts`: one vacancy (4 requirements), N persons with the shape of the seeded perf data (5 competences, 0 to 3 experiences, a formation for 80%). 10 warm-up runs, then 30 measured runs, `gc()` before each. Three separate process runs; the table shows the median across the three runs of each run's median and p95 (milliseconds per batch). The outputs of both engines were compared (JSON equal) before timing.

"Rust total" is what the service pays: mapping to the native shape, the napi conversion in and out, and the scoring. It is split into the JS mapping and the addon call (conversion plus scoring).

| N | TS median / p95 | Rust total median / p95 | Rust: JS mapping | Rust: addon call | TS / Rust total |
|---|---|---|---|---|---|
| 100 | 0.56 / 0.92 | 1.42 / 2.01 | 0.42 | 0.98 | 0.39x |
| 1,000 | 3.65 / 4.40 | 11.10 / 14.85 | 3.36 | 7.98 | 0.33x |
| 10,000 | 31.55 / 34.67 | 89.11 / 95.22 | 28.27 | 70.18 | 0.35x |

Scoring alone in Rust, with no Node boundary (`native/matching/examples/bench.rs`, same data shape, musl build in the pinned container, 10 warm-up and 30 measured runs): 0.048 ms (N=100), 0.487 ms (N=1,000), 5.347 ms (N=10,000), that is about 0.53 microseconds per candidate against about 3.2 for the TypeScript scorer (5.9x to 11.7x faster). The rest of the "addon call" column, about 6.5 microseconds per candidate, is napi converting nested JS objects to Rust structs and back.

Raw output: `perf/results/raw/rust-scorer-micro-run{1,2,3}.{txt,json}`, `perf/results/raw/rust-scorer-native-only.txt`.

## 2. End to end: recompute of a vacancy's matches

`perf/scorer/recompute-bench.sh`: `PUT /vacancies/3ad5c7f3-a1f7-19e9-4ec9-adbbc948c42a/competence-requirements` (hot vacancy, 10,000 applicants) with its current requirements, on the full seeded database from `perf/README.md` (1,000,542 applications, Postgres 16.15 in Docker, Redis 7). The app is restarted before each run; runs alternate ts, rust. Both versions run the same batched path (ADR 0001). "Engine time" is the time spent inside `scoreBatch`, summed over the 10 chunks of 1,000 (`perf/scorer/time-engine.js` preload, measurement only).

| engine | wall time, median (runs) | SQL statements | engine time, median (runs) | engine share of wall time | peak RSS, median |
|---|---|---|---|---|---|
| ts | 1.076 s (1.289, 1.072, 1.076) | 61 | 37.1 ms (31.9, 37.1, 42.5) | 3.4% | 300 MB |
| rust | 1.113 s (1.021, 1.134, 1.113) | 61 | 57.8 ms (54.0, 57.8, 76.1) | 5.2% | 299 MB |

The wall times overlap (1.02 to 1.29 s both ways): the difference between engines is inside the run-to-run noise, and the SQL (61 statements, same as in `recompute.md`) is what the time goes to. The 1.1 s here against 4.0 s in `recompute.md` is the same code on a warmer, less loaded machine; compare rows within this table only.

Raw output: `perf/results/raw/rust-scorer-recompute-runs.txt` and `perf/results/raw/rust-scorer-recompute-engine-{ts,rust}-run{1,2,3}.txt` (one line per `scoreBatch` call).

## Not measured

A flat-buffer encoding (typed arrays instead of object graphs) would shrink the conversion cost; it was not built, so nothing here says how much. Multi-threaded scoring in Rust was not tried either.
