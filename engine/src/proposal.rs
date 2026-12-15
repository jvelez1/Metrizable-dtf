//! Numeric patches only. Text from an agent never reaches the operator UI.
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

// Order is shared with the adapter schema and the editor. '-' keeps the current value.
pub fn patch(current: [u32; 10], fields: &str) -> Option<[u32; 10]> {
    let mut next = current;
    let [width, height, _, _, _, _, _, _, _, _] = current;
    let tokens = fields.split(' ').collect::<Vec<_>>();
    let limits = [
        (1000, 2_000_000),
        (72, 1200),
        (1, 200),
        (0, 180),
        (0, 100),
        (0, 100),
        (0, 0xffffff),
        (0, 6),
    ];
    if tokens.len() != 15 {
        return None;
    }
    for (i, s) in tokens.iter().enumerate() {
        if *s == "-" {
            continue;
        }
        let n = s.parse::<u32>().ok()?;
        if *s != n.to_string() {
            return None;
        }
        let (min, max) = limits.get(i).copied().unwrap_or((0, 1));
        if !(min..=max).contains(&n) {
            return None;
        }
        if i < 8 {
            next[[0, 2, 3, 4, 8, 6, 7, 9][i]] = n
        } else {
            let bit = 1 << (i - 8);
            next[5] = (next[5] & !bit) | (n * bit);
        }
    }
    if next == current {
        return None;
    }
    next[1] = ((height as u64 * next[0] as u64 + width as u64 / 2) / width as u64)
        .try_into()
        .ok()?;
    // The editor recomputes height from the original aspect ratio before final validation.
    romy_dtf::plan(next[0], next[1], next[2], next[3], next[5] & 8 != 0).ok()?;
    Some(next)
}

#[test]
fn proportional_patch() {
    let v = [254000, 127000, 300, 35, 22, 64, 18, 0, 0, 0];
    assert_eq!(
        patch(v, "280000 - - - - - - - 1 - - 1 - - -").unwrap(),
        [280000, 140000, 300, 35, 22, 73, 18, 0, 0, 0]
    );
    assert!(patch(v, "280000 - 200 - - - - - 1 - - 1 - - -").is_none());
    assert!(patch(v, "../path").is_none());
}
