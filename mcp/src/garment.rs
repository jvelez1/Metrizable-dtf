//! Closed schemas shared by Live and Project. Only Project can look up another design.
use serde_json::{json, Map, Value};
const ZONES: [&str; 6] = ["front", "back", "left", "right", "front-hem", "back-hem"];
const MODELS: [&str; 3] = ["crew-front-1", "sweat-1", "hood-1"];
const SIZES: [&str; 6] = ["XS", "S", "M", "L", "XL", "XXL"];

pub fn changes(op: &str, project: bool) -> Value {
    let zone = json!({"type":"string","enum":ZONES,"description":"Sleeves use the wearer's left and right."});
    if op == "garment_configure" {
        return json!({"type":"object","additionalProperties":false,"minProperties":1,"properties":{
        "model":{"type":"string","enum":MODELS},"size":{"type":"string","enum":SIZES},
        "color":{"type":"string","pattern":"^#[a-fA-F0-9]{6}$"},
        "chest":{"type":"integer","minimum":300,"maximum":850},
        "drop":{"type":"integer","minimum":300,"maximum":950},
        "backDrop":{"type":"integer","minimum":300,"maximum":950}
        }});
    }
    let mut fields = json!({"zone":zone});
    if matches!(op, "garment_add_placement" | "garment_update_placement") {
        fields["width"] = json!({"type":"number","minimum":1,"maximum":2000,"multipleOf":0.001});
        fields["offset"] = json!({"type":"integer","minimum":-850,"maximum":850,"description":"Horizontal mm from center, positive right on the visible image."});
        fields["below"] = json!({"type":"integer","minimum":-950,"maximum":950,"description":"mm down from collar, hood or shoulder, or UP from hem in hem areas."});
        let mut sources = ZONES.to_vec();
        sources.push("editor");
        fields["fromZone"] = json!({"type":"string","enum":sources,"description":"Reuse artwork from an included area or the primary editor design."});
        if project {
            fields["sourceDesignId"] = json!({"type":"integer","description":"Copy one other saved design in this grant. Omit fromZone."});
        }
    }
    json!({"type":"object","properties":fields,"required":["zone"],"additionalProperties":false})
}

type Args = Map<String, Value>;
fn index(v: &Value, choices: &[&str]) -> Option<String> {
    let s = v.as_str()?;
    Some(choices.iter().position(|k| *k == s)?.to_string())
}
pub fn encode(op: &str, changes: &Value) -> Option<String> {
    let a: &Args = changes.as_object()?;
    let fields: &[&str] = match op {
        "garment_configure" => &["model", "size", "color", "chest", "drop", "backDrop"],
        "garment_add_placement" | "garment_update_placement" => {
            &["zone", "width", "offset", "below", "fromZone"]
        }
        "garment_remove_placement" | "garment_export" => &["zone"],
        _ => return None,
    };
    if a.is_empty()
        || a.keys().any(|k| !fields.contains(&k.as_str()))
        || (fields[0] == "zone" && !a.contains_key("zone"))
    {
        return None;
    }
    let mut row = Vec::new();
    for &k in fields {
        let Some(v) = a.get(k) else {
            row.push("-".to_owned());
            continue;
        };
        let word = match k {
            "zone" => index(v, &ZONES)?,
            "fromZone" if v.as_str() == Some("editor") => "6".into(),
            "fromZone" => index(v, &ZONES)?,
            "model" => index(v, &MODELS)?,
            "size" => index(v, &SIZES)?,
            "color" => super::live::rgb(v)?.to_string(),
            "width" => {
                let mm = v.as_f64()?;
                let um = mm * 1000.;
                if !(1.0..=2000.0).contains(&mm) || (um - um.round()).abs() > 1e-6 {
                    return None;
                }
                (um.round() as u32).to_string()
            }
            _ => v.as_i64()?.to_string(),
        };
        row.push(word);
    }
    Some(row.join(" "))
}
#[test]
fn typed_inputs() {
    assert_eq!(
        encode(
            "garment_configure",
            &json!({"size":"XL","model":"hood-1","color":"#000000"})
        )
        .as_deref(),
        Some("2 4 0 - - -")
    );
    assert_eq!(
        encode(
            "garment_add_placement",
            &json!({"zone":"left","width":55.25,"offset":-21})
        )
        .as_deref(),
        Some("2 55250 -21 - -")
    );
    for input in [
        json!({"zone":"left","sourceDesignId":2}),
        json!({"zone":"unknown"}),
        json!({"path":"x"}),
        json!({"zone":"front","width":55.0001}),
    ] {
        assert!(encode("garment_update_placement", &input).is_none());
    }
}
