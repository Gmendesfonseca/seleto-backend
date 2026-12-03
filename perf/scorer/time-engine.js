// Measurement-only preload (node -r perf/scorer/time-engine.js dist/main): prints how long each
// scoreBatch call spends inside the match engine, so a recompute can be split into scoring and the rest.
const engines = require('../../dist/domain/matching/match-engine');

for (const Engine of [engines.TsMatchEngine, engines.RustMatchEngine]) {
  const original = Engine.prototype.scoreBatch;
  Engine.prototype.scoreBatch = function timedScoreBatch(vacancy, persons, now) {
    const start = process.hrtime.bigint();
    const result = original.call(this, vacancy, persons, now);
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    process.stderr.write(`engine-time ${this.name} ${ms.toFixed(3)} ${persons.length}\n`);
    return result;
  };
}
