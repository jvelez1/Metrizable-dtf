//! Numeric extension to Live. Shared by the trusted adapter and the editor service.
//! Original art, user-provided strings, color samples and mask paths never cross it.
pub const FINISHES: [&str; 14] = [
    "none",
    "gold",
    "chrome",
    "vintage",
    "remove",
    "protect",
    "wear",
    "liquid",
    "holographic",
    "glitter",
    "puff",
    "neon",
    "cracked",
    "embroidery",
];
pub const GOLD_STYLES: [&str; 7] = [
    "Yellow gold",
    "Champagne",
    "Rose gold",
    "Brushed gold",
    "Molten gold",
    "Antique gold",
    "Gold leaf",
];
pub const FIELDS: [&str; 14] = [
    "effectLayer",
    "selectAll",
    "selectionColor",
    "selectionTolerance",
    "finish",
    "effectMode",
    "lightAngle",
    "effectDepth",
    "effectRoughness",
    "goldStyle",
    "effectStrength",
    "effectScale",
    "effectTint",
    "invertSelection",
];
const DEFAULT_TINT: u32 = 0x1000000;
const LIMITS: [(u32, u32); 14] = [
    (1, 4),
    (1, 1),
    (0, 0xffffff),
    (0, 100),
    (0, 13),
    (0, 1),
    (0, 359),
    (0, 100),
    (0, 100),
    (0, 6),
    (0, 100),
    (25, 200),
    (0, DEFAULT_TINT),
    (0, 1),
];
pub const ROW: usize = FIELDS.len() + 8;

pub const MIX_SLOTS: usize = 3;
pub const MIX_ROW: usize = ROW + 1 + MIX_SLOTS * 4;
pub const MATERIALS: [&str; 11] = [
    "gold",
    "chrome",
    "vintage",
    "wear",
    "liquid",
    "holographic",
    "glitter",
    "puff",
    "neon",
    "cracked",
    "embroidery",
];

fn component(fields: &[u32]) -> Option<(u32, &'static str, u32, u32, u32)> {
    let &[id, strength, scale, alloy] = fields else {
        return None;
    };
    let name = *FINISHES.get(id as usize)?;
    if !MATERIALS.contains(&name)
        || strength > 100
        || !(25..=200).contains(&scale)
        || alloy >= GOLD_STYLES.len() as u32
        || (alloy != 0 && id != 1)
    {
        return None;
    }
    Some((id, name, strength, scale, alloy))
}

fn mix_summary(base: u32, data: &[u32]) -> Option<(String, bool)> {
    let mut list = Vec::new();
    let mut seen = 1u32 << base;
    let mut relief = false;
    for (index, fields) in data.chunks_exact(4).enumerate() {
        if fields == [0; 4] {
            continue;
        }
        let (id, name, strength, scale, alloy) = component(fields)?;
        if index != list.len() || seen & (1 << id) != 0 {
            return None;
        }
        seen |= 1 << id;
        relief |= !matches!(id, 3 | 6 | 12);
        let style = if id == 1 {
            format!(r#","goldStyle":"{}""#, GOLD_STYLES[alloy as usize])
        } else {
            String::new()
        };
        list.push(format!(
            r#"{{"finish":"{name}","strength":{strength},"scale":{scale}{style}}}"#
        ));
    }
    Some((list.join(","), relief))
}

fn validate_mix(data: &[&str], base: Option<u32>) -> Option<bool> {
    let Some((&word, parts)) = data.split_first() else {
        return Some(false);
    };
    let count = match word {
        "-" | "0" => 0,
        "1" => 1,
        "2" => 2,
        "3" => 3,
        _ => return None,
    };
    if parts[count * 4..].iter().any(|&v| v != "-") {
        return None;
    }
    let mut seen = base.map_or(0, |id| 1u32 << id);
    for fields in parts[..count * 4].chunks_exact(4) {
        let mut nums = [0; 4];
        for (i, &word) in fields.iter().enumerate() {
            nums[i] = word.parse::<u32>().ok()?;
            if word != nums[i].to_string() {
                return None;
            }
        }
        let (id, ..) = component(&nums)?;
        if seen & (1 << id) != 0 {
            return None;
        }
        seen |= 1 << id;
    }
    Some(word != "-")
}

// Optional so older editors continue to support print-only edits.
#[derive(Debug, PartialEq)]
pub struct Studio {
    objects: u32,
    layers: Vec<String>,
}
impl Studio {
    pub fn parse(data: &[u32], png: bool) -> Option<Self> {
        let (&objects, rows) = data.split_first()?;
        // The four-layer limit makes the 20- and 32-word layouts unambiguous.
        let stride = if rows.len() % 20 == 0 { 20 } else { 32 };
        if objects > 12000
            || (png && objects != 0)
            || rows.len() % stride != 0
            || rows.len() > stride * 4
        {
            return None;
        }
        let mut layers = Vec::new();
        for row in rows.chunks_exact(stride) {
            let (row, extra) = row.split_at(20);
            let &[finish, strength, hidden, invert, scale, tint, mode, angle, depth, rough, alloy, mask, ref ids @ ..] =
                row
            else {
                return None;
            };
            let name = FINISHES.get(finish as usize)?;
            let gold = GOLD_STYLES.get(alloy as usize)?;
            let selection = ["whole", "color", "objects", "custom"].get(mask as usize)?;
            if strength > 100
                || hidden > 1
                || invert > 1
                || !(25..=200).contains(&scale)
                || tint > DEFAULT_TINT
                || mode > 1
                || angle > 359
                || depth > 100
                || rough > 100
                || (finish != 1 && alloy != 0)
                || ids.iter().any(|&v| v > objects)
            {
                return None;
            }
            let used = ids.iter().take_while(|&&id| id != 0).count();
            if (mask == 2) != (used > 0) || ids[used..].iter().any(|&v| v != 0) {
                return None;
            }
            let mut s = format!(
                r#"{{"effectLayer":{},"finish":"{name}","effectStrength":{strength},"hidden":{},"invertSelection":{},"effectScale":{scale},"selection":"{selection}""#,
                layers.len() + 1,
                hidden == 1,
                invert == 1
            );
            if used > 0 {
                s.push_str(&format!(r#","selectionObjects":{:?}"#, &ids[..used]));
            }
            if tint != DEFAULT_TINT {
                s.push_str(&format!(r##","effectTint":"#{tint:06x}""##));
            }
            let (mix, relief) = mix_summary(finish, extra)?;
            if !mix.is_empty() {
                if mode != 1 || !MATERIALS.contains(name) {
                    return None;
                }
                s.push_str(&format!(r#","effectMix":[{mix}]"#));
            }
            if mode == 1 {
                s.push_str(&format!(
                    r#","effectMode":"studio","effectRoughness":{rough}"#
                ));
                if relief || !matches!(finish, 3 | 6 | 12) {
                    s.push_str(&format!(r#","lightAngle":{angle},"effectDepth":{depth}"#));
                }
                if finish == 1 {
                    s.push_str(&format!(r#","goldStyle":"{gold}""#));
                }
            } else if !matches!(finish, 0 | 4 | 5) {
                s.push_str(r#","effectMode":"classic""#);
            }
            s.push('}');
            layers.push(s);
        }
        Some(Self { objects, layers })
    }
    pub fn json(&self) -> String {
        format!(
            r#"{{"svgObjectCount":{},"layers":[{}]}}"#,
            self.objects,
            self.layers.join(",")
        )
    }
    // A group can append consecutive layers or change existing ones once each.
    pub fn validate(&self, tokens: &[&str]) -> Option<()> {
        let stride = if tokens.len() % ROW == 0 {
            ROW
        } else {
            MIX_ROW
        };
        if tokens.is_empty() || tokens.len() % stride != 0 || tokens.len() > 4 * stride {
            return None;
        }
        let mut count = self.layers.len();
        let mut seen = [false; 4];
        for row in tokens.chunks_exact(stride) {
            let (row, extra) = row.split_at(ROW);
            let mut nums = [None; ROW];
            for (i, &word) in row.iter().enumerate() {
                if word == "-" {
                    continue;
                }
                let n = word.parse::<u32>().ok()?;
                let (min, max) = LIMITS.get(i).copied().unwrap_or((1, self.objects));
                if !(min..=max).contains(&n) || word != n.to_string() {
                    return None;
                }
                nums[i] = Some(n);
            }
            let mix = validate_mix(extra, nums[4])?;
            if (!mix && nums[1..].iter().all(Option::is_none))
                || (tokens.len() > stride && nums[0].is_none())
            {
                return None;
            }
            let target = nums[0].map_or(count.max(1), |n| n as usize);
            if target > count + 1 || seen[target - 1] {
                return None;
            }
            seen[target - 1] = true;
            count = count.max(target);
            if [nums[1], nums[2], nums[14]].iter().flatten().count() > 1
                || (nums[3].is_some() && nums[2].is_none())
            {
                return None;
            }
            for i in 15..ROW {
                if nums[i].is_some() && (nums[i - 1].is_none() || nums[14..i].contains(&nums[i])) {
                    return None;
                }
            }
        }
        Some(())
    }
}

#[test]
fn studio_patch_limits_and_order() {
    let svg = Studio::parse(&[4], false).unwrap();
    let png = Studio::parse(&[0], true).unwrap();
    let mut row = ["-"; ROW];
    row[0] = "1";
    row[4] = "1";
    row[9] = "2";
    row[14] = "2";
    assert!(svg.validate(&row).is_some());
    assert!(png.validate(&row).is_none());
    assert!(svg.validate(&row[..ROW - 1]).is_none());
    for (index, word) in [
        (0, "2"),
        (0, "0"),
        (1, "1"),
        (2, "1"),
        (3, "100"),
        (4, "14"),
        (4, "+1"),
        (5, "2"),
        (6, "360"),
        (7, "101"),
        (8, "-1"),
        (9, "7"),
        (10, "101"),
        (11, "201"),
        (12, "16777217"),
        (13, "2"),
        (14, "5"),
        (15, "2"),
        (16, "1"),
        (16, "x"),
    ] {
        let mut bad = row;
        bad[index] = word;
        assert!(svg.validate(&bad).is_none(), "{index} {word}");
    }
    let mut rows = Vec::new();
    for index in ["1", "2", "3", "4"] {
        row[0] = index;
        rows.extend(row);
        assert!(svg.validate(&rows).is_some());
    }
    rows[ROW] = "1";
    assert!(svg.validate(&rows).is_none());
    rows[ROW] = "-";
    assert!(svg.validate(&rows).is_none());
    rows.extend(row);
    assert!(svg.validate(&rows).is_none());
}

#[test]
fn bounded_live_summary() {
    let mut data = [
        4, 13, 70, 0, 0, 100, 0x2367ab, 1, 100, 33, 66, 0, 2, 1, 4, 0, 0, 0, 0, 0, 0,
    ];
    let json = Studio::parse(&data, false).unwrap().json();
    assert!(json.contains(r##""effectTint":"#2367ab""##));
    assert!(json.contains(r#""selectionObjects":[1, 4]"#));
    assert!(Studio::parse(&data, true).is_none());
    assert!(Studio::parse(&data[1..], false).is_none());
    for (at, bad) in [
        (0, 12001),
        (1, 14),
        (7, 2),
        (11, 6),
        (12, 4),
        (14, 5),
        (16, 1),
    ] {
        let saved = data[at];
        data[at] = bad;
        assert!(Studio::parse(&data, false).is_none());
        data[at] = saved;
    }
}

#[test]
fn live_mix_validates_bounded_rows_and_summaries() {
    let svg = Studio::parse(&[4], false).unwrap();
    let mut row = ["-"; MIX_ROW];
    row[4] = "1";
    row[ROW..ROW + 5].copy_from_slice(&["1", "9", "75", "110", "0"]);
    assert!(svg.validate(&row).is_some());
    assert!(svg.validate(&row[..MIX_ROW - 1]).is_none());
    for (i, value) in [
        (0, "4"),
        (0, "2"),
        (1, "1"),
        (1, "5"),
        (2, "075"),
        (3, "24"),
        (4, "1"),
        (5, "4"),
    ] {
        let mut bad = row;
        bad[ROW + i] = value;
        assert!(svg.validate(&bad).is_none(), "{i} {value}");
    }
    let mut clear = ["-"; MIX_ROW];
    clear[ROW] = "0";
    assert!(svg.validate(&clear).is_some());
    let mut data = [0; 33];
    data[..8].copy_from_slice(&[4, 2, 80, 0, 0, 100, DEFAULT_TINT, 1]);
    data[21..25].copy_from_slice(&[1, 75, 110, 2]);
    let json = Studio::parse(&data, false).unwrap().json();
    assert!(json.contains(
        r#""effectMix":[{"finish":"gold","strength":75,"scale":110,"goldStyle":"Rose gold"}]"#
    ));
    for (i, value) in [(1, 1), (7, 0), (21, 0), (22, 101), (24, 7)] {
        let mut bad = data;
        bad[i] = value;
        assert!(Studio::parse(&bad, false).is_none());
    }
    data[29..33].copy_from_slice(&[10, 70, 100, 0]);
    assert!(Studio::parse(&data, false).is_none());
}
