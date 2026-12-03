//! Batch match scorer: a line-by-line port of `scoreMatch` in the Node service,
//! exposed as one call that scores many candidates for a single vacancy.

pub mod scoring;

#[cfg(feature = "addon")]
mod addon {
    use crate::scoring::{self, MatchScore, Person, Vacancy};
    use napi_derive::napi;

    /// Scores every person against `vacancy`. `now_ms` closes open-ended experiences.
    #[napi]
    pub fn score_batch(vacancy: Vacancy, persons: Vec<Person>, now_ms: f64) -> Vec<MatchScore> {
        scoring::score_batch(&vacancy, &persons, now_ms)
    }
}
