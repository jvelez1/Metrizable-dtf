//! Numeric patches only. Text from an agent never reaches the operator UI.
use super::share::LATER;
use std::time::{Duration, Instant};

pub struct Proposal {
    pub id: String,
    pub base: String,
    pub action: String,
    pub fields: String,
    pub status: &'static str,
    pub created: Instant,
}

impl Proposal {
    pub fn fresh(&self, now: Instant) -> bool {
        now.duration_since(self.created) < Duration::from_secs(120)
    }
    pub fn message(&self) -> String {
        format!(
            "{} {} {} {}",
            self.id, self.action, self.status, self.fields
        )
    }
    pub fn receipt(&self) -> String {
        format!(
            r#"{{"proposalId":"{}","action":"{}","status":"{}"}}"#,
            self.id, self.action, self.status
        )
    }
}

// Micrometres, ppi, lpi, angle, flags, tolerance, RGB, reduction, shape and the later settings
// in share.rs.
pub type Settings = [u32; 19];
// Stochastic dots ignore the LPI and its limit.
pub fn screened(s: &Settings) -> bool {
    s[5] & 8 != 0 && s[9] != romy_dtf::STOCHASTIC
}

// Order is shared with the adapter schema and the editor. '-' keeps the current value.
pub fn patch(current: Settings, fields: &str) -> Option<Settings> {
    patch_with_studio(current, fields, None)
}

pub fn patch_with_studio(
    current: Settings,
    fields: &str,
    studio: Option<&romy_dtf::live_effects::Studio>,
) -> Option<Settings> {
    let mut next = current;
    let [width, height, ..] = current;
    let tokens = fields.split(' ').collect::<Vec<_>>();
    let limits = [
        (1000, 2_000_000),
        (72, 1200),
        (1, 200),
        (0, 180),
        (0, 100),
        (0, 100),
        (0, 0xffffff),
        (0, 7), // Not the custom shape, which needs an image.
    ];
    let (tokens, effects) = tokens.split_at_checked(25)?;
    if !effects.is_empty() {
        studio?.validate(effects)?;
    }
    for (i, s) in tokens.iter().enumerate() {
        if *s == "-" {
            continue;
        }
        let n = s.parse::<u32>().ok()?;
        if *s != n.to_string() {
            return None;
        }
        let (min, max) = match i {
            0..8 => limits[i],
            8..16 => (0, 1),
            _ => (LATER[i - 16].1, LATER[i - 16].2),
        };
        if !(min..=max).contains(&n) {
            return None;
        }
        if i < 8 {
            next[[0, 2, 3, 4, 8, 6, 7, 9][i]] = n
        } else if i >= 16 {
            next[i - 6] = n
        } else {
            let bit = 1 << (i - 8);
            next[5] = (next[5] & !bit) | (n * bit);
        }
    }
    if next == current && effects.is_empty() {
        return None;
    }
    next[1] = ((height as u64 * next[0] as u64 + width as u64 / 2) / width as u64)
        .try_into()
        .ok()?;
    // The editor recomputes height from the original aspect ratio before final validation.
    romy_dtf::plan(next[0], next[1], next[2], next[3], screened(&next)).ok()?;
    Some(next)
}

#[test]
fn proportional_patch() {
    let mut v = [254000, 127000, 300, 35, 22, 192, 18, 0, 0, 0, 60, 5, 80, 330, 12, 300, 45, 3500, 9];
    let next = patch(v, "280000 - - - - - - - 1 - - 1 - - - - - - - - - - - - -").unwrap();
    assert_eq!(next[..10], [280000, 140000, 300, 35, 22, 201, 18, 0, 0, 0]);
    assert_eq!(next[10..], v[10..]);
    assert!(patch(v, "280000 - 200 - - - - - 1 - - 1 - - - - - - - - - - - - -").is_none());
    assert!(patch(v, "../path").is_none());
    let low = "- 72 - - - - - - - - - 1 - - - - - - - - - - - - -";
    assert!(patch(v, low).is_none());
    v[9] = romy_dtf::STOCHASTIC;
    assert!(patch(v, low).is_some());
    let all = "- - - - - - - 5 - - - - - - - 0 10 90 70 500 20 1000 30 5000 4";
    let next = patch(v, all).unwrap();
    assert_eq!((next[5], next[9]), (64, 5));
    assert_eq!(next[10..], [10, 90, 70, 500, 20, 1000, 30, 5000, 4]);
    for (at, bad) in [(7, "8"), (15, "2"), (16, "101"), (19, "49"), (23, "20001"), (24, "10000")] {
        let mut tokens = ["-"; 25];
        tokens[at] = bad;
        assert!(patch(v, &tokens.join(" ")).is_none(), "{at}");
    }
}
