/**
 * Micro benchmark: TS scoreMatch loop vs the Rust batch call, N candidates for one vacancy.
 * The Rust number includes everything the service pays: mapping to the native shape,
 * the napi conversion in and out, and the scoring itself.
 *
 *   npm run build:native
 *   node --expose-gc -r ts-node/register/transpile-only perf/scorer/micro-bench.ts [out.json]
 */
import { writeFileSync } from 'fs';
import { cpus, loadavg, totalmem } from 'os';
import { DateTime } from 'luxon';
import {
  RustMatchEngine,
  TsMatchEngine,
  loadNativeAddon,
  toNativeBatch,
} from '../../src/domain/matching/match-engine';
import { ScoringPerson, ScoringVacancy } from '../../src/domain/matching/match-scoring';

const SIZES = [100, 1_000, 10_000];
const WARMUP_RUNS = 10;
const MEASURED_RUNS = 30;
const NOW = DateTime.fromISO('2026-11-28T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Same shape as the seeded perf database: 5 competences per person, 0 to 3 experiences, formations for 80%. */
function buildData(count: number) {
  const next = mulberry32(42);
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const competenceIds = Array.from(
    { length: 50 },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  );
  const levels = ['beginner', 'intermediate', 'advanced', 'expert'];
  const vacancy: ScoringVacancy = {
    level: 'senior',
    work_mode: 'remote',
    salaryMin: 5000,
    salaryMax: 9000,
    requirements: [0, 1, 2, 3].map((i) => ({
      competence_id: competenceIds[i],
      priority: ['required', 'required', 'preferred', 'nice_to_have'][i] as never,
      minimum_years_experience: i % 2 === 0 ? 3 : null,
    })),
  };
  const persons: ScoringPerson[] = Array.from({ length: count }, () => ({
    competences: Array.from({ length: 5 }, () => ({
      competence_id: competenceIds[int(0, 9)],
      proficiency_level: levels[int(0, 3)] as never,
      years_of_experience: int(0, 10),
    })),
    experiences: Array.from({ length: int(0, 3) }, () => {
      const start = NOW.toMillis() - int(400, 4000) * DAY_MS;
      return {
        startDate: new Date(start),
        endDate: next() < 0.3 ? null : new Date(start + int(60, 1500) * DAY_MS),
      };
    }),
    formations: next() < 0.8 ? [{}] : [],
  }));
  return { vacancy, persons };
}

function stats(samplesMs: number[]) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  const median =
    sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return { median, p95: at(0.95), min: sorted[0], max: sorted[sorted.length - 1] };
}

function time(fn: () => unknown): number {
  const start = process.hrtime.bigint();
  fn();
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function measure(fn: () => unknown): number[] {
  for (let i = 0; i < WARMUP_RUNS; i++) fn();
  const samples: number[] = [];
  for (let i = 0; i < MEASURED_RUNS; i++) {
    (globalThis as { gc?: () => void }).gc?.();
    samples.push(time(fn));
  }
  return samples;
}

function main() {
  const addon = loadNativeAddon();
  const ts = new TsMatchEngine();
  const rust = new RustMatchEngine(addon);
  const results = [];

  for (const n of SIZES) {
    const { vacancy, persons } = buildData(n);
    const tsOut = ts.scoreBatch(vacancy, persons, NOW);
    const rustOut = rust.scoreBatch(vacancy, persons, NOW);
    if (JSON.stringify(tsOut) !== JSON.stringify(rustOut))
      throw new Error(`outputs differ at N=${n}`);

    const native = toNativeBatch(vacancy, persons);
    const row = {
      n,
      ts: stats(measure(() => ts.scoreBatch(vacancy, persons, NOW))),
      rustTotal: stats(measure(() => rust.scoreBatch(vacancy, persons, NOW))),
      rustMapToNative: stats(measure(() => toNativeBatch(vacancy, persons))),
      rustAddonCall: stats(
        measure(() => addon.scoreBatch(native.vacancy, native.persons, NOW.toMillis())),
      ),
    };
    results.push(row);
    console.log(
      `N=${n} ts median ${row.ts.median.toFixed(2)} ms p95 ${row.ts.p95.toFixed(2)} | rust total median ${row.rustTotal.median.toFixed(2)} ms p95 ${row.rustTotal.p95.toFixed(2)} (map ${row.rustMapToNative.median.toFixed(2)}, addon call ${row.rustAddonCall.median.toFixed(2)}) | x${(row.ts.median / row.rustTotal.median).toFixed(2)}`,
    );
  }

  const report = {
    date: new Date().toISOString(),
    node: process.version,
    cpu: cpus()[0]?.model,
    logicalCores: cpus().length,
    memGb: Math.round(totalmem() / 2 ** 30),
    loadAvgAtEnd: loadavg(),
    warmupRuns: WARMUP_RUNS,
    measuredRuns: MEASURED_RUNS,
    unit: 'milliseconds per batch',
    results,
  };
  const out = process.argv[2];
  if (out) writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
}

main();
