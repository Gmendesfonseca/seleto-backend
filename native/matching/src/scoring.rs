#[cfg(feature = "addon")]
use napi_derive::napi;

const WEIGHT_COMPETENCE: f64 = 40.0;
const WEIGHT_EXPERIENCE: f64 = 25.0;
const WEIGHT_EDUCATION: f64 = 15.0;
const WEIGHT_LOCATION: f64 = 10.0;
const WEIGHT_SALARY: f64 = 10.0;

const MS_PER_YEAR: f64 = 1000.0 * 60.0 * 60.0 * 24.0 * 365.0;

#[cfg_attr(feature = "addon", napi(object))]
#[derive(Debug, Clone)]
pub struct Requirement {
    pub competence_id: String,
    pub priority: String,
    pub minimum_years_experience: Option<f64>,
}

#[cfg_attr(feature = "addon", napi(object))]
#[derive(Debug, Clone)]
pub struct Vacancy {
    pub level: Option<String>,
    pub work_mode: Option<String>,
    /// Truthiness of `salaryMin || salaryMax`, decided by the caller: the database
    /// returns DECIMAL columns as strings, where "0.00" is truthy.
    pub has_salary_range: bool,
    pub requirements: Vec<Requirement>,
}

#[cfg_attr(feature = "addon", napi(object))]
#[derive(Debug, Clone)]
pub struct PersonCompetence {
    pub competence_id: String,
    pub proficiency_level: String,
    pub years_of_experience: Option<f64>,
}

#[cfg_attr(feature = "addon", napi(object))]
#[derive(Debug, Clone)]
pub struct Experience {
    pub start_ms: Option<f64>,
    pub end_ms: Option<f64>,
}

#[cfg_attr(feature = "addon", napi(object))]
#[derive(Debug, Clone)]
pub struct Formation {
    pub degree_type: Option<String>,
}

#[cfg_attr(feature = "addon", napi(object))]
#[derive(Debug, Clone)]
pub struct Person {
    pub competences: Vec<PersonCompetence>,
    pub experiences: Vec<Experience>,
    pub formations: Vec<Formation>,
}

#[cfg_attr(feature = "addon", napi(object))]
#[derive(Debug, Clone, PartialEq)]
pub struct ScoreBreakdown {
    #[cfg_attr(feature = "addon", napi(js_name = "competence_match"))]
    pub competence_match: f64,
    #[cfg_attr(feature = "addon", napi(js_name = "experience_match"))]
    pub experience_match: f64,
    #[cfg_attr(feature = "addon", napi(js_name = "education_match"))]
    pub education_match: f64,
    #[cfg_attr(feature = "addon", napi(js_name = "location_match"))]
    pub location_match: f64,
    #[cfg_attr(feature = "addon", napi(js_name = "salary_match"))]
    pub salary_match: f64,
}

#[cfg_attr(feature = "addon", napi(object))]
#[derive(Debug, Clone, PartialEq)]
pub struct MatchScore {
    pub match_score: f64,
    pub score_breakdown: ScoreBreakdown,
    pub matched_competences_count: u32,
    pub required_competences_count: u32,
    pub total_competences_count: u32,
}

/// `Math.round`: ties go toward +Infinity (Rust's `f64::round` sends them away from zero,
/// which differs for negative ties), and a negative value that rounds to zero keeps its sign.
pub fn js_round(x: f64) -> f64 {
    if !x.is_finite() {
        return x;
    }
    let floor = x.floor();
    let rounded = if x - floor >= 0.5 { floor + 1.0 } else { floor };
    if rounded == 0.0 && x < 0.0 {
        -0.0
    } else {
        rounded
    }
}

fn round2(x: f64) -> f64 {
    js_round(x * 100.0) / 100.0
}

/// `Math.min`: NaN wins.
fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b {
        a
    } else {
        b
    }
}

/// `Math.max`: NaN wins.
fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else {
        b
    }
}

/// An unknown label looks up `undefined` in the Node table, and the arithmetic turns that into NaN.
fn proficiency_score(level: &str) -> f64 {
    match level {
        "beginner" => 25.0,
        "intermediate" => 50.0,
        "advanced" => 75.0,
        "expert" => 100.0,
        _ => f64::NAN,
    }
}

fn priority_weight(priority: &str) -> f64 {
    match priority {
        "required" => 3.0,
        "preferred" => 2.0,
        "nice_to_have" => 1.0,
        _ => f64::NAN,
    }
}

fn level_experience_years(level: Option<&str>) -> f64 {
    match level {
        Some("junior") => 1.0,
        Some("mid") => 3.0,
        Some("senior") => 5.0,
        Some("lead") => 8.0,
        _ => 0.0,
    }
}

/// JavaScript truthiness of a number-or-null.
fn truthy(value: Option<f64>) -> Option<f64> {
    value.filter(|v| *v != 0.0 && !v.is_nan())
}

struct CompetenceScore {
    score: f64,
    matched: u32,
    required: u32,
    total: u32,
}

fn score_competences(person: &Person, requirements: &[Requirement]) -> CompetenceScore {
    if requirements.is_empty() {
        return CompetenceScore {
            score: 100.0,
            matched: 0,
            required: 0,
            total: 0,
        };
    }

    let mut total_weighted = 0.0_f64;
    let mut total_possible = 0.0_f64;
    let mut matched = 0_u32;
    let required = requirements
        .iter()
        .filter(|req| req.priority == "required")
        .count() as u32;

    for requirement in requirements {
        let weight = priority_weight(&requirement.priority);
        total_possible += weight * 100.0;

        // The last entry for a competence wins, like a Map built from the list.
        let found = person
            .competences
            .iter()
            .rev()
            .find(|pc| pc.competence_id == requirement.competence_id);
        if let Some(person_comp) = found {
            matched += 1;
            let proficiency = proficiency_score(&person_comp.proficiency_level);

            let mut multiplier = 1.0;
            if let (Some(min_years), Some(years)) = (
                truthy(requirement.minimum_years_experience),
                truthy(person_comp.years_of_experience),
            ) {
                if years < min_years {
                    multiplier = years / min_years;
                }
            }
            total_weighted += weight * proficiency * multiplier;
        }
    }

    let score = if total_possible > 0.0 {
        (total_weighted / total_possible) * 100.0
    } else {
        0.0
    };
    CompetenceScore {
        score: round2(score),
        matched,
        required,
        total: requirements.len() as u32,
    }
}

fn score_experience(person: &Person, vacancy: &Vacancy, now_ms: f64) -> f64 {
    if person.experiences.is_empty() {
        return 50.0;
    }

    let mut total_years = 0.0_f64;
    for exp in &person.experiences {
        let Some(start) = exp.start_ms else { continue };
        let end = exp.end_ms.unwrap_or(now_ms);
        let years = (end - start) / MS_PER_YEAR;
        if !years.is_nan() && years > 0.0 {
            total_years += years;
        }
    }

    let required_years = level_experience_years(vacancy.level.as_deref());
    if required_years == 0.0 {
        return if total_years > 0.0 { 100.0 } else { 50.0 };
    }

    let result = if total_years >= required_years {
        let penalty = js_min((total_years - required_years) / required_years, 0.2);
        js_max(70.0, 100.0 - penalty * 30.0)
    } else {
        js_max(0.0, (total_years / required_years) * 100.0)
    };
    if result.is_nan() {
        0.0
    } else {
        result
    }
}

fn score_education(person: &Person) -> f64 {
    if person.formations.is_empty() {
        return 60.0;
    }
    let higher = person.formations.iter().any(|f| {
        matches!(
            f.degree_type.as_deref(),
            Some("bachelor") | Some("master") | Some("doctorate")
        )
    });
    if higher {
        100.0
    } else {
        75.0
    }
}

fn score_location(vacancy: &Vacancy) -> f64 {
    if vacancy.work_mode.as_deref() == Some("remote") {
        100.0
    } else {
        70.0
    }
}

fn score_salary(vacancy: &Vacancy) -> f64 {
    if vacancy.has_salary_range {
        80.0
    } else {
        100.0
    }
}

pub fn score_match(person: &Person, vacancy: &Vacancy, now_ms: f64) -> MatchScore {
    let competence = score_competences(person, &vacancy.requirements);
    let experience = score_experience(person, vacancy, now_ms);
    let education = score_education(person);
    let location = score_location(vacancy);
    let salary = score_salary(vacancy);

    let match_score = (competence.score * WEIGHT_COMPETENCE
        + experience * WEIGHT_EXPERIENCE
        + education * WEIGHT_EDUCATION
        + location * WEIGHT_LOCATION
        + salary * WEIGHT_SALARY)
        / 100.0;

    MatchScore {
        match_score: round2(match_score),
        score_breakdown: ScoreBreakdown {
            competence_match: competence.score,
            experience_match: experience,
            education_match: education,
            location_match: location,
            salary_match: salary,
        },
        matched_competences_count: competence.matched,
        required_competences_count: competence.required,
        total_competences_count: competence.total,
    }
}

pub fn score_batch(vacancy: &Vacancy, persons: &[Person], now_ms: f64) -> Vec<MatchScore> {
    persons
        .iter()
        .map(|person| score_match(person, vacancy, now_ms))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW_MS: f64 = 1_795_000_000_000.0;
    const YEAR_MS: f64 = MS_PER_YEAR;

    // Expected bits come from Node's Math.round and Math.round(x * 100) / 100.
    const ROUND_CASES: &[(u64, u64)] = &[
        (0x0000000000000000, 0x0000000000000000), // 0
        (0x8000000000000000, 0x8000000000000000), // -0
        (0x3fe0000000000000, 0x3ff0000000000000), // 0.5
        (0x3ff8000000000000, 0x4000000000000000), // 1.5
        (0x4004000000000000, 0x4008000000000000), // 2.5
        (0xbfe0000000000000, 0x8000000000000000), // -0.5
        (0xbff8000000000000, 0xbff0000000000000), // -1.5
        (0xc004000000000000, 0xc000000000000000), // -2.5
        (0xbfc999999999999a, 0x8000000000000000), // -0.2
        (0x3fdfffffffffffff, 0x0000000000000000), // 0.49999999999999994
        (0x3fe0000000000001, 0x3ff0000000000000), // 0.5000000000000001
        (0xbfdfffffffffffff, 0x8000000000000000), // -0.49999999999999994
        (0x432fffffffffffff, 0x4330000000000000), // 4503599627370495.5
        (0xc32fffffffffffff, 0xc32ffffffffffffe), // -4503599627370495.5
        (0x444b1ae4d6e2ef50, 0x444b1ae4d6e2ef50), // 1e+21
        (0x405edd2f1a9fbe77, 0x405ec00000000000), // 123.456
        (0x4058e00000000000, 0x4059000000000000), // 99.5
        (0x401dffffffffffff, 0x401c000000000000), // 7.499999999999999
        (0x3bc79ca10c924223, 0x0000000000000000), // 1e-20
        (0xbbc79ca10c924223, 0x8000000000000000), // -1e-20
    ];
    const ROUND2_CASES: &[(u64, u64)] = &[
        (0x3ff0147ae147ae14, 0x3ff0000000000000), // 1.005
        (0x4005666666666666, 0x400570a3d70a3d71), // 2.675
        (0x3ff4147ae147ae14, 0x3ff4000000000000), // 1.255
        (0x3fd23d70a3d70a3d, 0x3fd1eb851eb851ec), // 0.285
        (0x4020b0a3d70a3d71, 0x4020b33333333333), // 8.345
        (0x4024266666666666, 0x402423d70a3d70a4), // 10.075
        (0x4040aaaaaaaaaaab, 0x4040aa3d70a3d70a), // 33.333333333333336
        (0x4050aaaaaaaaaaab, 0x4050aae147ae147b), // 66.66666666666667
        (0x4058ffae147ae148, 0x4059000000000000), // 99.995
        (0x3f747ae147ae147b, 0x3f847ae147ae147b), // 0.005
        (0x4028b0a3d70a3d71, 0x4028b33333333333), // 12.345
        (0x404cc00000000000, 0x404cc00000000000), // 57.5
        (0x4052280000000000, 0x40522851eb851eb8), // 72.625
    ];

    #[test]
    fn js_round_matches_math_round_bit_for_bit() {
        for (input, expected) in ROUND_CASES {
            let got = js_round(f64::from_bits(*input));
            assert_eq!(got.to_bits(), *expected, "input bits {input:#x}");
        }
    }

    #[test]
    fn round2_matches_math_round_times_100() {
        for (input, expected) in ROUND2_CASES {
            let got = round2(f64::from_bits(*input));
            assert_eq!(got.to_bits(), *expected, "input bits {input:#x}");
        }
    }

    fn vacancy(level: &str, remote: bool, salary: bool, reqs: Vec<Requirement>) -> Vacancy {
        Vacancy {
            level: Some(level.to_string()),
            work_mode: Some(if remote { "remote" } else { "onsite" }.to_string()),
            has_salary_range: salary,
            requirements: reqs,
        }
    }

    fn requirement(id: &str, priority: &str, min: Option<f64>) -> Requirement {
        Requirement {
            competence_id: id.to_string(),
            priority: priority.to_string(),
            minimum_years_experience: min,
        }
    }

    fn bare_person() -> Person {
        Person {
            competences: vec![],
            experiences: vec![],
            formations: vec![],
        }
    }

    #[test]
    fn no_requirements_scores_full_competence() {
        let score = score_match(&bare_person(), &vacancy("mid", true, false, vec![]), NOW_MS);
        assert_eq!(score.score_breakdown.competence_match, 100.0);
        assert_eq!(score.total_competences_count, 0);
        assert_eq!(score.score_breakdown.experience_match, 50.0);
        assert_eq!(score.score_breakdown.education_match, 60.0);
        assert_eq!(score.match_score, 40.0 + 12.5 + 9.0 + 10.0 + 10.0);
    }

    #[test]
    fn last_duplicate_competence_wins_and_years_scale_the_score() {
        let person = Person {
            competences: vec![
                PersonCompetence {
                    competence_id: "ts".into(),
                    proficiency_level: "expert".into(),
                    years_of_experience: Some(10.0),
                },
                PersonCompetence {
                    competence_id: "ts".into(),
                    proficiency_level: "advanced".into(),
                    years_of_experience: Some(2.0),
                },
            ],
            experiences: vec![],
            formations: vec![],
        };
        let reqs = vec![requirement("ts", "required", Some(4.0))];
        let score = score_match(&person, &vacancy("entry", false, true, reqs), NOW_MS);
        // 75 * (2 / 4) = 37.5
        assert_eq!(score.score_breakdown.competence_match, 37.5);
        assert_eq!(score.matched_competences_count, 1);
        assert_eq!(score.required_competences_count, 1);
    }

    #[test]
    fn zero_years_skip_the_multiplier() {
        let person = Person {
            competences: vec![PersonCompetence {
                competence_id: "ts".into(),
                proficiency_level: "expert".into(),
                years_of_experience: Some(0.0),
            }],
            experiences: vec![],
            formations: vec![],
        };
        let reqs = vec![requirement("ts", "required", Some(4.0))];
        let score = score_match(&person, &vacancy("entry", false, true, reqs), NOW_MS);
        assert_eq!(score.score_breakdown.competence_match, 100.0);
    }

    #[test]
    fn experience_at_the_boundary_and_over_qualified() {
        let person = Person {
            competences: vec![],
            experiences: vec![Experience {
                start_ms: Some(NOW_MS - 5.0 * YEAR_MS),
                end_ms: None,
            }],
            formations: vec![],
        };
        let exact = score_experience(&person, &vacancy("senior", false, false, vec![]), NOW_MS);
        assert_eq!(exact, 100.0);

        let over = Person {
            experiences: vec![Experience {
                start_ms: Some(NOW_MS - 20.0 * YEAR_MS),
                end_ms: Some(NOW_MS),
            }],
            ..bare_person()
        };
        let over_score = score_experience(&over, &vacancy("senior", false, false, vec![]), NOW_MS);
        assert_eq!(over_score, 94.0);

        let under = Person {
            experiences: vec![Experience {
                start_ms: Some(NOW_MS - 2.5 * YEAR_MS),
                end_ms: None,
            }],
            ..bare_person()
        };
        let under_score =
            score_experience(&under, &vacancy("senior", false, false, vec![]), NOW_MS);
        assert_eq!(under_score, 50.0);
    }

    #[test]
    fn missing_start_date_is_skipped_and_inverted_ranges_add_nothing() {
        let person = Person {
            experiences: vec![
                Experience {
                    start_ms: None,
                    end_ms: Some(NOW_MS),
                },
                Experience {
                    start_ms: Some(NOW_MS),
                    end_ms: Some(NOW_MS - YEAR_MS),
                },
            ],
            ..bare_person()
        };
        assert_eq!(
            score_experience(&person, &vacancy("mid", false, false, vec![]), NOW_MS),
            0.0
        );
        assert_eq!(
            score_experience(&person, &vacancy("entry", false, false, vec![]), NOW_MS),
            50.0
        );
    }

    #[test]
    fn education_and_unknown_labels() {
        let masters = Person {
            formations: vec![Formation {
                degree_type: Some("master".into()),
            }],
            ..bare_person()
        };
        assert_eq!(score_education(&masters), 100.0);
        let other = Person {
            formations: vec![Formation { degree_type: None }],
            ..bare_person()
        };
        assert_eq!(score_education(&other), 75.0);

        let person = Person {
            competences: vec![PersonCompetence {
                competence_id: "ts".into(),
                proficiency_level: "wizard".into(),
                years_of_experience: None,
            }],
            ..bare_person()
        };
        let reqs = vec![requirement("ts", "required", None)];
        let score = score_match(&person, &vacancy("mid", false, false, reqs), NOW_MS);
        assert!(score.score_breakdown.competence_match.is_nan());
    }

    #[test]
    fn batch_keeps_order() {
        let persons = vec![
            bare_person(),
            Person {
                formations: vec![Formation { degree_type: None }],
                ..bare_person()
            },
        ];
        let out = score_batch(&vacancy("mid", true, false, vec![]), &persons, NOW_MS);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].score_breakdown.education_match, 60.0);
        assert_eq!(out[1].score_breakdown.education_match, 75.0);
    }
}
