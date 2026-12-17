//! Numeric Live extension. Only fixed labels and checked numbers enter MCP replies.
use romy_dtf::{plan, Plan};
const MODELS: [&str; 3] = ["crew-front-1", "sweat-1", "hood-1"];
const SIZES: [&str; 6] = ["XS", "S", "M", "L", "XL", "XXL"];
pub const ZONES: [&str; 6] = ["front", "back", "left", "right", "front-hem", "back-hem"];
#[derive(Debug, PartialEq)]
pub struct Garment {
    pub json: String,
    pub plans: [Option<Plan>; 6],
}
pub fn parse(input: &str) -> Option<Garment> {
    let mut out = Garment {
        json: "null".into(),
        plans: [None; 6],
    };
    if input == "-" {
        return Some(out);
    }
    let words = input
        .split(' ')
        .map(str::parse::<i32>)
        .collect::<Result<Vec<_>, _>>()
        .ok()?;
    let &[model, size, color, chest, drop, back_drop, zone, ref rows @ ..] = words.as_slice()
    else {
        return None;
    };
    let model = MODELS.get(model as usize)?;
    let size = SIZES.get(size as usize)?;
    let focus = ZONES.get(zone as usize)?;
    if !(0..=0xffffff).contains(&color)
        || !(300..=850).contains(&chest)
        || !(300..=950).contains(&drop)
        || !(300..=950).contains(&back_drop)
        || rows.len() % 10 != 0
        || rows.len() > 60
    {
        return None;
    }
    let mut seen = [false; 6];
    let mut prints = Vec::new();
    for row in rows.chunks_exact(10) {
        let &[area, w, h, x, y, ppi, lpi, screen, copy, inferred] = row else {
            return None;
        };
        let k = area as usize;
        let name = ZONES.get(k)?;
        if seen[k]
            || !(1000..=2000000).contains(&w)
            || !(0..=200000000).contains(&h)
            || !(-850..=850).contains(&x)
            || !(-950..=950).contains(&y)
            || !(72..=1200).contains(&ppi)
            || !(1..=200).contains(&lpi)
            || [screen, copy, inferred].iter().any(|v| !matches!(v, 0 | 1))
        {
            return None;
        }
        seen[k] = true;
        if inferred == 0 {
            out.plans[k] = plan(w as u32, h as u32, ppi as u32, lpi as u32, screen == 1).ok()
        }
        prints.push(format!(r#"{{"zone":"{name}","width":{},"height":{},"offset":{x},"below":{y},"ppi":{ppi},"copy":{},"sizeNeedsConfirmation":{}}}"#,w as f64/1000.,h as f64/1000.,copy==1,inferred==1));
    }
    if !seen[zone as usize] {
        return None;
    }
    out.json = format!(
        r##"{{"model":"{model}","size":"{size}","color":"#{color:06x}","chest":{chest},"drop":{drop},"backDrop":{back_drop},"zone":"{focus}","placements":[{}]}}"##,
        prints.join(",")
    );
    Some(out)
}
pub fn valid(action: &str, fields: &str) -> bool {
    let ranges: &[(i32, i32)] = match action {
        "garment_configure" => &[
            (0, 2),
            (0, 5),
            (0, 0xffffff),
            (300, 850),
            (300, 950),
            (300, 950),
        ],
        "garment_add_placement" | "garment_update_placement" => {
            &[(0, 5), (1000, 2000000), (-850, 850), (-950, 950), (0, 6)]
        }
        "garment_remove_placement" | "garment_export" => &[(0, 5)],
        _ => return false,
    };
    let tokens = fields.split(' ').collect::<Vec<_>>();
    tokens.len() == ranges.len()
        && tokens.iter().any(|s| *s != "-")
        && tokens
            .iter()
            .zip(ranges)
            .enumerate()
            .all(|(i, (&word, &(lo, hi)))| {
                if word == "-" {
                    return i != 0 || action == "garment_configure";
                }
                word.parse::<i32>()
                    .is_ok_and(|n| n >= lo && n <= hi && n.to_string() == word)
            })
}

#[test]
fn bounded_named_areas() {
    let text = "2 5 255 680 690 675 2 2 53000 62000 0 70 300 35 0 1 0";
    let g = parse(text).unwrap();
    assert!(g.json.contains("hood-1"));
    assert_eq!(g.plans[2].unwrap().width, 626);
    assert!(parse(&format!("{text} 2 53000 62000 0 70 300 35 0 1 0")).is_none());
    assert!(parse(&text.replace(" 2 2 ", " 9 2 ")).is_none());
    assert!(valid("garment_add_placement", "2 53000 -30 20 -"));
    assert!(!valid("garment_export", "-"));
    assert!(!valid("garment_update_placement", "0 - 851 - -"));
}
