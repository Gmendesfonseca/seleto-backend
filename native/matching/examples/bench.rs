//! Scoring cost without any Node boundary, for the same shape of data as perf/scorer/micro-bench.ts.
//! Run: cargo run --release --no-default-features --example bench

use seleto_matching::scoring::{
    score_batch, Experience, Formation, Person, PersonCompetence, Requirement, Vacancy,
};
use std::time::Instant;

const DAY_MS: f64 = 24.0 * 60.0 * 60.0 * 1000.0;
const NOW_MS: f64 = 1_795_867_200_000.0;
const RUNS: usize = 30;
const WARMUP: usize = 10;

struct Lcg(u64);

impl Lcg {
    fn next(&mut self) -> f64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }

    fn int(&mut self, min: u32, max: u32) -> u32 {
        min + (self.next() * f64::from(max - min + 1)) as u32
    }
}

fn build(count: usize) -> (Vacancy, Vec<Person>) {
    let mut rng = Lcg(42);
    let ids: Vec<String> = (0..50)
        .map(|i| format!("00000000-0000-4000-8000-{i:012}"))
        .collect();
    let levels = ["beginner", "intermediate", "advanced", "expert"];
    let priorities = ["required", "required", "preferred", "nice_to_have"];
    let vacancy = Vacancy {
        level: Some("senior".into()),
        work_mode: Some("remote".into()),
        has_salary_range: true,
        requirements: (0..4)
            .map(|i| Requirement {
                competence_id: ids[i].clone(),
                priority: priorities[i].into(),
                minimum_years_experience: if i % 2 == 0 { Some(3.0) } else { None },
            })
            .collect(),
    };
    let persons = (0..count)
        .map(|_| Person {
            competences: (0..5)
                .map(|_| PersonCompetence {
                    competence_id: ids[rng.int(0, 9) as usize].clone(),
                    proficiency_level: levels[rng.int(0, 3) as usize].into(),
                    years_of_experience: Some(f64::from(rng.int(0, 10))),
                })
                .collect(),
            experiences: (0..rng.int(0, 3))
                .map(|_| {
                    let start = NOW_MS - f64::from(rng.int(400, 4000)) * DAY_MS;
                    Experience {
                        start_ms: Some(start),
                        end_ms: if rng.next() < 0.3 {
                            None
                        } else {
                            Some(start + f64::from(rng.int(60, 1500)) * DAY_MS)
                        },
                    }
                })
                .collect(),
            formations: if rng.next() < 0.8 {
                vec![Formation { degree_type: None }]
            } else {
                vec![]
            },
        })
        .collect();
    (vacancy, persons)
}

fn main() {
    for n in [100, 1_000, 10_000] {
        let (vacancy, persons) = build(n);
        let mut samples: Vec<f64> = Vec::new();
        let mut checksum = 0.0;
        for run in 0..(WARMUP + RUNS) {
            let start = Instant::now();
            let out = score_batch(&vacancy, &persons, NOW_MS);
            let elapsed = start.elapsed().as_secs_f64() * 1000.0;
            checksum += out.iter().map(|s| s.match_score).sum::<f64>();
            if run >= WARMUP {
                samples.push(elapsed);
            }
        }
        samples.sort_by(|a, b| a.total_cmp(b));
        let median = (samples[RUNS / 2 - 1] + samples[RUNS / 2]) / 2.0;
        let p95 = samples[(0.95 * RUNS as f64).ceil() as usize - 1];
        println!("N={n} native scoring only: median {median:.3} ms p95 {p95:.3} ms (checksum {checksum:.1})");
    }
}
