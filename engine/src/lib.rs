//! The same bounded command is used by the local service and WebAssembly.
//! The header is 32 little-endian u32s followed by optional pattern and selection data, then straight sRGB RGBA8.
#[cfg(not(target_arch = "wasm32"))]
pub mod live_effects;
pub mod garment;
mod materials;
mod studio;
mod surface;
pub const HEADER: usize = 128;
pub const LIMIT: usize = 40_000_000;
pub const MAX_BYTES: usize = HEADER + PATTERN + studio::MAX_PROGRAM + LIMIT * 5;
// A custom pattern is one cell of 64 × 64 grey levels between the header and the pixels.
const SIDE: usize = 64;
pub const PATTERN: usize = SIDE * SIDE;
const MAX_SIDE: u32 = 16384;
const BLACK: u32 = 1;
const WHITE: u32 = 2;
const COLOR: u32 = 4;
const SCREEN: u32 = 8;
const FINE: u32 = 16;
const GLOW: u32 = 32;
const SMOOTH: u32 = 64;
const CLEAN: u32 = 128;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plan {
    pub width: u32,
    pub height: u32,
    pub ppm: u32,
    pub pitch: f64,
}

pub fn plan(
    width_um: u32,
    height_um: u32,
    ppi: u32,
    lpi: u32,
    screening: bool,
) -> Result<Plan, u32> {
    if !(72..=1200).contains(&ppi) || !(1..=200).contains(&lpi) {
        return Err(1);
    }
    if screening && ppi < 3 * lpi {
        return Err(2);
    }
    let pixels = |um: u32| (um as u64 * ppi as u64 + 12700) / 25400;
    let (w, h) = (pixels(width_um), pixels(height_um));
    if w == 0 || h == 0 || w > MAX_SIDE as u64 || h > MAX_SIDE as u64 || w * h > LIMIT as u64 {
        return Err(3);
    }
    Ok(Plan {
        width: w as u32,
        height: h as u32,
        ppm: (ppi * 10000 + 127) / 254,
        pitch: ppi as f64 / lpi as f64,
    })
}

fn smooth(t: f32) -> f32 {
    let v = t.clamp(0., 1.);
    v * v * (3. - 2. * v)
}
// Fraction of the unit cell inside the ellipse u² + (stretch · v)² = r2. Segments beyond
// the cell sides are excluded. A stretch of 1 is the circle.
fn area_rank(r2: f64, stretch: f64) -> f64 {
    let segment = |side: f64| {
        if r2 > side * side {
            let edge = (r2 - side * side).sqrt();
            r2 * (edge / side).atan() - side * edge
        } else {
            0.
        }
    };
    let outside = segment(0.5) + segment(0.5 * stretch);
    ((std::f64::consts::PI * r2 - 2. * outside) / stretch).clamp(0., 1.)
}
// The same for the diamond |u| + stretch · |v| = d, without the tips beyond the cell sides.
fn diamond_rank(d: f64, stretch: f64) -> f64 {
    let tips = (d - 0.5).max(0.).powi(2) + (d - 0.5 * stretch).max(0.).powi(2);
    (2. * (d * d - tips) / stretch).clamp(0., 1.)
}
pub const STOCHASTIC: u32 = 7;
/// Stochastic dots take whole output pixels, never below the requested micrometres.
pub fn dot_pixels(um: u32, ppi: u32) -> u32 {
    (um * ppi).div_ceil(25400)
}
const CUSTOM: u32 = 8;
const SHAPES: u32 = 9;
/// Fraction of the cell that fills before this position, from -0.5 to 0.5 on each axis.
/// Each shape covers exactly the requested area, so changing it keeps the tone.
fn rank(shape: u32, u: f64, v: f64) -> f64 {
    let (a, b) = (u.abs(), v.abs());
    match shape {
        1 => 4. * a.max(b).powi(2), // Square
        2 => diamond_rank(a + b, 1.),
        3 => diamond_rank(a + 1.75 * b, 1.75), // Rhombus
        4 => area_rank(u * u + 2.25 * v * v, 1.5), // Ellipse
        5 => 2. * b, // Lines
        6 => 1. - (1. - 2. * a.min(b)).powi(2), // Crosshatch
        _ => area_rank(u * u + v * v, 1.),
    }
}

// Browser canvases and the SVG renderer store premultiplied 8-bit color, so a translucent
// pixel returns slightly off its source color. Less than one stored step is an exact match.
// At full opacity that leaves only identical values.
fn match_weight(distance: u8, alpha: u8, tolerance: u32) -> f32 {
    if (distance as u32) * (alpha as u32) < 255 {
        1.
    } else if tolerance == 0 {
        0.
    } else {
        1. - smooth(distance as f32 * 100. / (255. * tolerance as f32))
    }
}

// Dots of one size whose number follows the tone. Every cell of the tile has its own rank, in
// blue-noise order, so dots spread evenly. See scripts/bluenoise.ts.
fn scatter(x: usize, y: usize) -> f32 {
    const SIDE: usize = 128; // Larger than a custom pattern.
    static TILE: &[u8; 2 * SIDE * SIDE] = include_bytes!("bluenoise.bin");
    let i = 2 * (y % SIDE * SIDE + x % SIDE);
    (u16::from_le_bytes([TILE[i], TILE[i + 1]]) as f32 + 0.5) / (SIDE * SIDE) as f32
}

// The order in which the cells of a custom pattern fill, darkest first. Flat areas, as in a
// one-color logo, grow from their middle: ties follow a blurred copy that wraps around the cell.
fn pattern_ranks(tile: &[u8]) -> Vec<f32> {
    let mut soft: Vec<u32> = tile.iter().map(|&v| v as u32).collect();
    for step in [1, SIDE].repeat(3) {
        let line = |i: usize, k: usize| {
            if step == 1 {
                i / SIDE * SIDE + (i + k) % SIDE
            } else {
                (i + k * SIDE) % PATTERN
            }
        };
        soft = (0..PATTERN)
            .map(|i| (SIDE - 3..=SIDE + 3).map(|k| soft[line(i, k)]).sum())
            .collect();
    }
    let mut order: Vec<usize> = (0..PATTERN).collect();
    // 32 levels, so compression noise does not scatter the fill.
    order.sort_by_key(|&i| (tile[i] / 8, soft[i], i));
    let mut ranks = vec![0.; PATTERN];
    for (n, i) in order.into_iter().enumerate() {
        ranks[i] = (n as f32 + 0.5) / PATTERN as f32
    }
    ranks
}

// Repeatable value noise from 0 to 1, with one random value per unit.
fn noise(x: f64, y: f64, seed: u32) -> f32 {
    let (left, top) = (x.floor(), y.floor());
    let (u, v) = (smooth((x - left) as f32), smooth((y - top) as f32));
    let at = |dx: u32, dy: u32| {
        let (x, y) = ((left as u32).wrapping_add(dx), (top as u32).wrapping_add(dy));
        let mut h = x.wrapping_mul(0x9E37_79B1)
            ^ y.wrapping_mul(0x85EB_CA77).rotate_left(13)
            ^ seed.wrapping_mul(0xC2B2_AE3D);
        h = (h ^ (h >> 15)).wrapping_mul(0x2C1B_3C6D);
        h = (h ^ (h >> 12)).wrapping_mul(0x297A_2D39);
        ((h ^ (h >> 15)) >> 8) as f32 / 16_777_215.
    };
    let row = |dy| at(0, dy) + (at(1, dy) - at(0, dy)) * u;
    row(0) + (row(1) - row(0)) * v
}
// Share of ink lost at a position measured in patches. Larger amounts widen the worn patches.
fn wear(x: f64, y: f64, amount: f32, seed: u32) -> f32 {
    let n = 0.55 * noise(x, y, seed)
        + 0.3 * noise(x * 2.3, y * 2.3, seed ^ 0x5555)
        + 0.15 * noise(x * 5.1, y * 5.1, seed ^ 0xAAAA);
    smooth((0.22 + 0.55 * amount - n) / 0.3)
}

fn read_word(bytes: &[u8], i: usize) -> u32 {
    u32::from_le_bytes(bytes[4 * i..4 * i + 4].try_into().unwrap())
}
fn write_word(bytes: &mut [u8], i: usize, v: u32) {
    bytes[4 * i..4 * i + 4].copy_from_slice(&v.to_le_bytes())
}

fn distance(a: &[u8], b: &[u8]) -> u8 {
    (0..3).map(|k| a[k].abs_diff(b[k])).max().unwrap()
}
// Gives edge pixels their own color back, before knockout and tones read them.
// A translucent pixel takes the color of the nearest solid one. An opaque pixel next to a removed
// background can be a mix of that background and the color further inside. Then it gets the
// inner color, and the share of it in the mix as opacity.
fn clean_edges(
    data: &mut [u8],
    w: usize,
    h: usize,
    reach: isize,
    tolerance: u32,
    targets: &[Option<[u8; 3]>; 3],
    mask: Option<&studio::Mask>,
) {
    let mut near: Vec<(isize, isize)> = (-reach..=reach)
        .flat_map(|y| (-reach..=reach).map(move |x| (x, y)))
        .collect();
    near.sort_by_key(|&(x, y)| (x * x + y * y, y, x));
    let around = |i: usize, count: usize| {
        let (x, y) = ((i % w) as isize, (i / w) as isize);
        near[..count]
            .iter()
            .map(move |&(dx, dy)| (x + dx, y + dy))
            .filter(|&(x, y)| x >= 0 && y >= 0 && x < w as isize && y < h as isize)
            .map(|(x, y)| y as usize * w + x as usize)
    };
    // 0 for kept pixels, otherwise the number of the knockout target that removes them.
    let removed: Vec<u8> = data
        .chunks_exact(4)
        .map(|p| {
            // Nearly exact matches count too, because compressed backgrounds carry some noise.
            let hit = |t: &Option<[u8; 3]>| {
                t.is_some_and(|t| match_weight(distance(p, &t), p[3], tolerance) > 0.97)
            };
            targets.iter().position(hit).map_or(0, |t| t as u8 + 1)
        })
        .collect();
    let solid = |data: &[u8], i: usize| removed[i] == 0 && data[4 * i + 3] >= 250;
    let mut edge = vec![0u8; w * h];
    for i in (0..w * h).filter(|&i| removed[i] > 0 && data[4 * i + 3] > 0) {
        // The four closest neighbors tell whether this is a border at all.
        if around(i, 5).any(|j| solid(data, j)) {
            for j in around(i, near.len()).filter(|&j| solid(data, j)) {
                if edge[j] == 0 {
                    edge[j] = removed[i]
                }
            }
        }
    }
    // Every decision reads the original pixels, so writes are deferred to a second pass: a solid
    // pixel near a removed boundary can itself be a change target, and it must still read as
    // solid and unmutated for a later pixel's decision, whatever order this loop runs in.
    //
    // One entry per changed pixel, read here and not in a later pass, keeps this a single 8-byte
    // record (u32 index, 3-byte color, u8 alpha) instead of two parallel allocations, so a frame
    // where most pixels change — alternating opaque and transparent columns under knockout, the
    // worst case for this function — stays a bounded multiple of the pixel count rather than an
    // open-ended one.
    let mut changes: Vec<(u32, [u8; 3], u8)> = vec![];
    for i in 0..w * h {
        let p = &data[4 * i..4 * i + 4];
        if edge[i] > 0 {
            let away = targets[edge[i] as usize - 1].unwrap();
            let mut best = (distance(p, &away) as f32, i, p[3]);
            for j in around(i, near.len()).filter(|&j| solid(data, j)) {
                let inner = &data[4 * j..4 * j + 3];
                let far = distance(inner, &away) as f32;
                if far <= best.0 {
                    continue;
                }
                let axis: [f32; 3] = std::array::from_fn(|k| inner[k] as f32 - away[k] as f32);
                let offset: [f32; 3] = std::array::from_fn(|k| p[k] as f32 - away[k] as f32);
                let dot = |a: &[f32; 3], b: &[f32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
                let share = (dot(&offset, &axis) / dot(&axis, &axis)).clamp(0., 1.);
                // Up to 10 of 255 levels off the straight mix, for rounding and compression.
                if (0..3).all(|k| (offset[k] - share * axis[k]).abs() <= 10.) {
                    best = (far, j, (p[3] as f32 * share).round() as u8)
                }
            }
            if best.1 != i {
                let color = [data[4 * best.1], data[4 * best.1 + 1], data[4 * best.1 + 2]];
                changes.push((i as u32, color, best.2))
            }
        } else if removed[i] == 0 && p[3] > 0 && p[3] < 250 {
            if let Some(j) = around(i, near.len()).find(|&j| solid(data, j)) {
                let color = [data[4 * j], data[4 * j + 1], data[4 * j + 2]];
                changes.push((i as u32, color, p[3]))
            }
        }
    }
    for (i, color, alpha) in changes {
        let i = i as usize;
        if mask.is_some_and(|m| m.protects(i)) {
            continue;
        }
        data[4 * i..4 * i + 3].copy_from_slice(&color);
        data[4 * i + 3] = alpha;
    }
}

/// 0 version, 1..2 size µm, 3 ppi, 4 lpi, 5 angle, 6 flags,
/// 7 tolerance %, 8 custom RGB, 9 reduction %, 10..11 actual render size.
/// 12..14 output width/height/ppm, 15..18 before/after alpha ppm & visible counts.
/// 19 screen shape, 0 is the circle. See `rank`. The stochastic screen ignores 4 and 5.
/// 20..21 reduction % of shadows and highlights. 9 is the midtones. Equal values are uniform.
/// 22 fine-detail strength %, 23 its stroke width µm. 24 alpha % below which pixels are removed.
/// 25 stochastic dot µm, 26 wear %, 27 wear patch µm, 28 wear seed. 29 program length.
/// 30 active layer, overlay bit 8, object count in upper half. 31 selected pixels.
/// V4 carries a layer program after any pattern, then an optional SVG membership
/// byte per pixel, then straight RGBA. Documents without effects still use v2.
/// The custom shape needs its pattern before the pixels. A plan-only request has neither.
/// Smaller previews preserve physical frequency.
pub fn execute(bytes: &mut [u8]) -> Result<(), u32> {
    if bytes.len() < HEADER || bytes.len() > MAX_BYTES {
        return Err(1);
    }
    let field = |i| read_word(bytes, i);
    let percent = |i| field(i) as f32 / 100.;
    let (ppi, lpi, angle, flags, tolerance, color) =
        (field(3), field(4), field(5), field(6), field(7), field(8));
    let program = field(29) as usize;
    let config = field(30);
    let objects = config >> 16;
    if !matches!((field(0), program), (2, 0) | (4, 8..=studio::MAX_PROGRAM))
        || (program == 0 && config != 0)
        || objects > 8
        || config & 0xfefc != 0
        || angle > 180
        || flags > 255
        || color > 0xffffff
        || [7, 9, 20, 21, 22, 24, 26].iter().any(|&i| field(i) > 100)
        || field(19) >= SHAPES
        || !(50..=2000).contains(&field(23))
        || !(50..=2000).contains(&field(25))
        || !(200..=20000).contains(&field(27))
        || field(28) > 9999
    {
        return Err(1);
    }
    let shape = field(19);
    let has = |mask| flags & mask != 0;
    let target = plan(
        field(1),
        field(2),
        ppi,
        lpi,
        has(SCREEN) && shape != STOCHASTIC,
    )?;
    let (shadows, midtones, highlights) = (field(20) as f32, field(9) as f32, field(21) as f32);
    let (strength, faint, worn) = (percent(22), percent(24), percent(26));
    let (detail, patch, seed) = (
        field(23) as f64 / 1000.,
        field(27) as f64 / 1000.,
        field(28),
    );
    let dot = dot_pixels(field(25), ppi);
    let pattern = if shape == CUSTOM { PATTERN } else { 0 };
    let (w, h) = (field(10), field(11));
    for (i, v) in [target.width, target.height, target.ppm].iter().enumerate() {
        write_word(bytes, 12 + i, *v)
    }
    if bytes.len() == HEADER && w == 0 && h == 0 {
        return Ok(());
    }
    if w == 0 || h == 0 || w > target.width || h > target.height {
        return Err(3);
    }
    let extra = pattern + program + if objects > 0 { (w * h) as usize } else { 0 };
    if bytes.len() != HEADER + extra + 4 * w as usize * h as usize {
        return Err(3);
    }
    let (w, h) = (w as usize, h as usize);
    let (head, frame) = bytes.split_at_mut(HEADER);
    let (prefix, data) = frame.split_at_mut(extra);
    let (tile, steps) = prefix.split_at(pattern);
    let selection = if program > 0 {
        let (ops, object_bits) = steps.split_at(program);
        let mask = studio::build(ops, config, object_bits, data, w)?;
        write_word(head, 31, mask.count);
        if config & 256 != 0 {
            mask.overlay(data);
            return Ok(());
        }
        Some(mask)
    } else {
        None
    };
    let mask = selection.as_ref();
    let ranks = if shape == CUSTOM {
        pattern_ranks(tile)
    } else {
        vec![]
    };
    let channels = [(color >> 16) as u8, (color >> 8) as u8, color as u8];
    let scale = w as f64 / target.width as f64;
    let pitch = target.pitch * scale;
    let cell = dot as f64 * scale;
    let (sin, cos) = (angle as f64).to_radians().sin_cos();
    let pixels = |mm: f64| (mm * ppi as f64 * scale / 25.4).round().max(1.) as usize;
    let radius = pixels(detail);
    let patches = 25.4 / (ppi as f64 * scale * patch);
    let mm = (25.4 / (ppi as f64 * scale)) as f32;
    let before: u64 = data.chunks_exact(4).map(|p| p[3] as u64).sum();
    if has(CLEAN) {
        let reach = pixels(0.25).min(4) as isize;
        let targets = [(BLACK, [0; 3]), (WHITE, [255; 3]), (COLOR, channels)]
            .map(|(flag, color)| has(flag).then_some(color));
        clean_edges(data, w, h, reach, tolerance, &targets, mask);
    }
    // Results replace alpha in place. Neighbors and dot centers still need the original.
    let alpha: Vec<u8> = data.chunks_exact(4).map(|p| p[3]).collect();
    // Desired coverage and protection of one pixel.
    let coverage = |data: &[u8], i: usize| {
        let (p, original) = (&data[4 * i..4 * i + 3], alpha[i]);
        let (x, y) = (i % w, i / w);
        let bright = p[0].max(p[1]).max(p[2]);
        let dark = p[0].min(p[1]).min(p[2]);
        let mut remove = 0f32;
        if has(BLACK) {
            remove = match_weight(bright, original, tolerance)
        }
        if has(WHITE) {
            remove = remove.max(match_weight(255 - dark, original, tolerance))
        }
        if has(COLOR) {
            let d = channels
                .iter()
                .zip(p.iter())
                .map(|(&a, &b)| a.abs_diff(b))
                .max()
                .unwrap();
            remove = remove.max(match_weight(d, original, tolerance));
        }
        let mut base = original as f32 / 255. * (1. - remove);
        if base < faint {
            base = 0.
        }
        let mut protected = 0f32;
        if has(FINE) {
            // Narrow positive strokes have low alpha on both opposing sides.
            let at = |xx: isize, yy: isize| {
                if xx < 0 || yy < 0 || xx >= w as isize || yy >= h as isize {
                    0
                } else {
                    alpha[yy as usize * w + xx as usize]
                }
            };
            let (xx, yy, r) = (x as isize, y as isize, radius as isize);
            let across = at(xx - r, yy)
                .max(at(xx + r, yy))
                .min(at(xx, yy - r).max(at(xx, yy + r)));
            protected = strength * smooth(original.saturating_sub(across) as f32 / 160.);
        }
        if has(GLOW) {
            let chroma = (bright - dark) as f32 / 255.;
            protected = protected
                .max(smooth((1. - original as f32 / 255.) * 2.))
                .max(smooth((chroma - 0.4) * 2.) * 0.8);
        }
        // Encoded Rec. 709 luma, close to perceived lightness. 0.5 is the midtone.
        let tone = (0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32) / 255. * 2.;
        let reduction = if tone < 1. {
            shadows + (midtones - shadows) * tone
        } else {
            midtones + (highlights - midtones) * (tone - 1.)
        };
        let mut c = base * (1. - reduction / 100. * (1. - protected));
        if worn > 0. && has(SCREEN) && c > 0. {
            let (x, y) = ((x as f64 + 0.5) * patches, (y as f64 + 0.5) * patches);
            c *= 1. - wear(x, y, worn, seed) * (1. - protected);
        }
        (c, protected)
    };
    let mut after = 0u64;
    let mut visible = 0;
    let mut partial = 0;
    for i in 0..w * h {
        if alpha[i] == 0 {
            continue;
        }
        let (x, y) = (i % w, i / w);
        if mask.is_some_and(|m| m.protects(i)) {
            after += alpha[i] as u64;
            visible += 1;
            partial += u32::from(alpha[i] < 255);
            continue;
        }
        let (mut c, protected) = coverage(data, i);
        let own = c;
        let out = if !has(SCREEN) || c <= 0. || c >= 1. {
            c
        } else if shape == STOCHASTIC {
            if cell < 1. {
                c
            } else {
                // The whole dot follows the tone at its center, so gradients never split it.
                // Outside the artwork there is no such tone.
                let at = |v: usize| ((v as f64 + 0.5) / cell).floor();
                let middle = |v: usize| ((at(v) + 0.5) * cell) as usize;
                let (mx, my) = (middle(x), middle(y));
                let center = my * w + mx;
                if mx < w && my < h && center != i && alpha[center] > 0 {
                    let (other, _) = coverage(data, center);
                    if other > 0. {
                        c = other
                    }
                }
                // Protection keeps the opacity of this pixel, not the one at the center.
                let ink = (c > scatter(at(x) as usize, at(y) as usize)) as u8 as f32;
                ink + (own - ink) * protected
            }
        } else if pitch >= 2. {
            // Pixel centers plus a fixed phase. Without it, whole-pixel cells at 0 or 90
            // degrees sample mirrored positions with equal ranks and tone jumps in large steps.
            let (dx, dy) = (x as f64 + 0.875, y as f64 + 0.625);
            let (along, across) = ((dx * cos + dy * sin) / pitch, (dy * cos - dx * sin) / pitch);
            let u = along.rem_euclid(1.) - 0.5;
            let v = across.rem_euclid(1.) - 0.5;
            let rank = if shape == CUSTOM {
                let at = |v: f64| (((v + 0.5) * SIDE as f64) as usize).min(SIDE - 1);
                ranks[at(v) * SIDE + at(u)]
            } else {
                rank(shape, u, v) as f32
            };
            if worn > 0. {
                // Ragged dots. The change fades out near empty and solid areas.
                let grain = noise(along * 3., across * 3., !seed) - 0.5;
                c = (c + 2.4 * worn * grain * c * (1. - c) * (1. - protected)).clamp(0., 1.);
            }
            if has(SMOOTH) && c > 0. && c < 1. {
                // Shrink the transition near 0 and 1 so it stays centered on c. Otherwise faint
                // glows gain specks and near-solid areas gain pinholes.
                let half = (0.5 / (pitch as f32 * 0.55)).min(c).min(1. - c);
                let ink = smooth(0.5 + (c - rank) / (2. * half));
                ink + (c - ink) * protected
            } else if c > rank {
                1.
            } else {
                0.
            }
        } else {
            c
        };
        let out = (out * 255.).round() as u8;
        let out = mask.map_or(out, |m| m.opacity(i, out, patches, seed, mm));
        data[4 * i + 3] = out;
        after += out as u64;
        if out > 0 {
            visible += 1;
            if out < 255 {
                partial += 1
            }
        }
    }
    drop(alpha);
    if let Some(m) = mask {
        m.finish(data, mm)
    }
    let total = 255 * (w * h) as u64;
    write_word(bytes, 15, (before * 1_000_000 / total) as u32);
    write_word(bytes, 16, (after * 1_000_000 / total) as u32);
    write_word(bytes, 17, visible);
    write_word(bytes, 18, partial);
    Ok(())
}

#[cfg(target_arch = "wasm32")]
mod bridge {
    use super::*;
    use std::cell::RefCell;
    thread_local! { static BUFFER:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())}; }
    #[no_mangle]
    pub extern "C" fn reserve(n: usize) -> *mut u8 {
        if !(HEADER..=MAX_BYTES).contains(&n) {
            return std::ptr::null_mut();
        }
        BUFFER.with(|b| {
            let mut v = b.borrow_mut();
            // The object mask scratch buffer can be only a few bytes smaller
            // than the following render request. Avoid doubling its capacity.
            if v.capacity() < n {
                let more = n - v.len();
                v.reserve_exact(more);
            }
            v.resize(n, 0);
            v.as_mut_ptr()
        })
    }
    // Convert the isolated resvg geometry to a membership bit, keeping
    // previously rasterized objects in the same one-byte-per-pixel map.
    #[no_mangle]
    pub extern "C" fn object_bit(bit: u32) -> u32 {
        BUFFER.with(|b| {
            let mut frame = b.borrow_mut();
            if bit >= 8 || frame.len() % 5 != 0 {
                return 1;
            }
            let n = frame.len() / 5;
            let (groups, pixels) = frame.split_at_mut(n);
            for (group, p) in groups.iter_mut().zip(pixels.chunks_exact(4)) {
                if p[3] > 0 {
                    *group |= 1 << bit
                }
            }
            0
        })
    }
    #[no_mangle]
    pub extern "C" fn garment() -> u32 {
        BUFFER.with(|b| garment::render(&mut b.borrow_mut()).err().unwrap_or(0))
    }
    #[no_mangle]
    pub extern "C" fn process() -> u32 {
        BUFFER.with(|b| execute(&mut b.borrow_mut()).err().unwrap_or(0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn run(flags: u32, amount: u32, px: &[u8], w: usize) -> Vec<u8> {
        run_with(flags, amount, 15, 35, 22, px, w)
    }
    fn run_with(
        flags: u32,
        amount: u32,
        tolerance: u32,
        lpi: u32,
        angle: u32,
        px: &[u8],
        w: usize,
    ) -> Vec<u8> {
        run_shape(0, flags, amount, tolerance, lpi, angle, px, w, &[])
    }
    #[allow(clippy::too_many_arguments)]
    fn run_shape(
        shape: u32,
        flags: u32,
        amount: u32,
        tolerance: u32,
        lpi: u32,
        angle: u32,
        px: &[u8],
        w: usize,
        more: &[(usize, u32)],
    ) -> Vec<u8> {
        let mut b = vec![0; HEADER];
        if shape == CUSTOM {
            b.extend(mark());
        }
        b.extend_from_slice(px);
        let h = px.len() / 4 / w;
        for (i, v) in [
            2,
            (w as f64 * 25400. / 300.).round() as u32,
            (h as f64 * 25400. / 300.).round() as u32,
            300,
            lpi,
            angle,
            flags,
            tolerance,
            0xF00010,
            amount,
            w as u32,
            h as u32,
        ]
        .iter()
        .enumerate()
        {
            write_word(&mut b, i, *v)
        }
        for (i, v) in [(19, shape), (20, amount), (21, amount), (22, 100), (23, 220)] {
            write_word(&mut b, i, v)
        }
        for (i, v) in [(25, 250), (27, 3000), (28, 1)].iter().chain(more) {
            write_word(&mut b, *i, *v)
        }
        execute(&mut b).unwrap();
        b[b.len() - px.len()..].to_vec()
    }
    // A black L on white, so a mirrored or turned cell is noticed. It covers 28 of 64 columns
    // in the lower 16 rows and 12 columns above them.
    fn mark() -> Vec<u8> {
        (0..PATTERN)
            .map(|i| {
                let (x, y) = (i % SIDE, i / SIDE);
                let ink = (16..28).contains(&x) && (12..52).contains(&y)
                    || (16..44).contains(&x) && (36..52).contains(&y);
                if ink { 0 } else { 255 }
            })
            .collect()
    }
    #[test]
    fn dimensions() {
        let x = plan(280000, 400000, 300, 35, true).unwrap();
        assert_eq!((x.width, x.height, x.ppm), (3307, 4724, 11811));
        assert!((x.pitch - 60. / 7.).abs() < 1e-10);
        assert_eq!(plan(560000, 1000000, 300, 35, true), Err(3));
        assert_eq!(plan(100000, 100000, 300, 110, true), Err(2));
    }
    // R02: the full 450 × 500 mm heat press at 300 ppi, and its 90° rotation.
    #[test]
    fn full_press_size() {
        let x = plan(450_000, 500_000, 300, 35, true).unwrap();
        assert_eq!((x.width, x.height, x.ppm), (5315, 5906, 11811));
        assert_eq!(x.width as u64 * x.height as u64, 31_390_390);
        let rotated = plan(500_000, 450_000, 300, 35, true).unwrap();
        assert_eq!((rotated.width, rotated.height), (5906, 5315));
    }
    // The 40 MP ceiling accepts its exact boundary and refuses one pixel past it, same as the
    // legacy 25 MP cap did, with both sides still well under MAX_SIDE.
    #[test]
    fn pixel_ceiling_boundary() {
        let at = plan(541_867, 529_167, 300, 35, true).unwrap();
        assert_eq!(at.width as u64 * at.height as u64, LIMIT as u64);
        assert_eq!(plan(541_951, 529_167, 300, 35, true), Err(3));
    }
    #[test]
    fn endpoints() {
        let px = [
            0, 0, 0, 255, 255, 255, 255, 255, 240, 0, 16, 255, 250, 51, 3, 0,
        ];
        assert_eq!(run(0, 0, &px, 4), px);
        let out = run(
            BLACK | WHITE | COLOR | FINE | GLOW | SCREEN | SMOOTH,
            20,
            &px,
            4,
        );
        assert!(out.chunks(4).all(|p| p[3] == 0));
        assert_eq!(run(BLACK, 0, &px, 4)[7], 255);
        assert!(match_weight(20, 255, 15) > 0. && match_weight(20, 255, 15) < 1.);
    }
    #[test]
    fn sampled_coverage() {
        let src = [25, 50, 100, 255].repeat(512 * 512);
        for amount in [10, 25, 50, 75, 90] {
            let out = run(SCREEN, amount, &src, 512);
            assert!(out.chunks(4).all(|p| p[3] == 255 || p[3] == 0));
            let ink = out.chunks(4).filter(|p| p[3] > 0).count() as f64 / 262144.;
            assert!((ink - (1. - amount as f64 / 100.)).abs() < 0.01);
        }
    }
    // Worst absolute difference between requested and mean output alpha, in points.
    fn tone_error(flags: u32, lpi: u32, angle: u32) -> f64 {
        shape_error(0, flags, lpi, angle)
    }
    fn shape_error(shape: u32, flags: u32, lpi: u32, angle: u32) -> f64 {
        (1..255).step_by(12).fold(0f64, |worst, a| {
            let out = run_shape(
                shape,
                flags,
                0,
                0,
                lpi,
                angle,
                &[9, 9, 9, a].repeat(210 * 210),
                210,
                &[],
            );
            let sum: f64 = out.chunks(4).map(|p| p[3] as f64).sum();
            worst.max((sum / 44100. - a as f64).abs() / 2.55)
        })
    }
    #[test]
    fn smoothing_keeps_the_requested_tone() {
        for lpi in [35, 60, 100] {
            let e = tone_error(SCREEN | SMOOTH, lpi, 22);
            assert!(e < 0.5, "{lpi} LPI: {e}");
        }
    }
    // A whole number of samples per cell repeats the same few positions at 0 and 90 degrees.
    // Tone steps can't be finer than one sample, 1/9 of a cell at the three-sample limit.
    #[test]
    fn axis_aligned_cells_keep_tone_within_one_sample() {
        for (lpi, pitch) in [(100, 3.), (60, 5.), (50, 6.), (30, 10.)] {
            for angle in [0, 90, 180] {
                let hard = tone_error(SCREEN, lpi, angle);
                let soft = tone_error(SCREEN | SMOOTH, lpi, angle);
                assert!(
                    hard < 200. / (pitch * pitch) + 0.5 && hard < 12.,
                    "{lpi} LPI: {hard}"
                );
                assert!(soft < 3.5, "{lpi} LPI smooth: {soft}");
            }
        }
    }
    #[test]
    fn every_shape_keeps_tone_and_differs() {
        let grey = [9, 9, 9, 128].repeat(210 * 210);
        let mut seen = vec![];
        for shape in 0..SHAPES {
            for lpi in [35, 60, 100] {
                for angle in [22, 45] {
                    for flags in [SCREEN, SCREEN | SMOOTH] {
                        let e = shape_error(shape, flags, lpi, angle);
                        assert!(e < 1., "shape {shape}, {lpi} LPI, {angle}°: {e}");
                    }
                }
            }
            let out = run_shape(shape, SCREEN, 0, 0, 35, 22, &grey, 210, &[]);
            assert!(!seen.contains(&out), "shape {shape} repeats another one");
            seen.push(out);
        }
        for px in [[9, 9, 9, 0], [9, 9, 9, 255]] {
            for shape in 0..SHAPES {
                let out = run_shape(shape, SCREEN | SMOOTH, 0, 0, 35, 22, &px.repeat(400), 20, &[]);
                assert_eq!(out, px.repeat(400));
            }
        }
    }
    fn extra(shape: u32, flags: u32, amount: u32, px: &[u8], w: usize, more: &[(usize, u32)]) -> Vec<u8> {
        run_shape(shape, flags, amount, 18, 35, 22, px, w, more)
    }
    fn ink(out: &[u8]) -> f64 {
        out.chunks(4).map(|p| p[3] as f64).sum::<f64>() / (out.len() as f64 * 255. / 4.)
    }
    #[test]
    fn tones_reduce_separately() {
        let grey = |v: u8| extra(0, 0, 30, &[v, v, v, 255], 1, &[(20, 80), (21, 10)])[3];
        // Black takes the shadow value, white the highlight value, and 25% is halfway.
        assert_eq!((grey(0), grey(255)), (51, 230));
        assert!(grey(127).abs_diff(179) < 2 && grey(64).abs_diff(115) < 2);
        assert!((1..=255).all(|v| grey(v) >= grey(v - 1)));
    }
    #[test]
    fn detail_strength_and_width() {
        // Strokes of 4 and 12 px, 0.34 and 1 mm at 300 ppi.
        let px: Vec<u8> = (0..60 * 40)
            .flat_map(|i| [0, 0, 0, if matches!(i % 60, 10..=13 | 30..=41) { 255 } else { 0 }])
            .collect();
        let at = |x: usize, more: &[(usize, u32)]| extra(0, FINE, 60, &px, 60, more)[4 * (20 * 60 + x) + 3];
        assert_eq!((at(11, &[(23, 340)]), at(35, &[(23, 340)])), (255, 102));
        assert_eq!(at(35, &[(23, 1020)]), 255);
        assert_eq!(at(11, &[(23, 340), (22, 0)]), 102);
        assert!(at(11, &[(23, 340), (22, 50)]).abs_diff(179) < 2);
    }
    #[test]
    fn edges_lose_faint_pixels_and_background_color() {
        // Red over white: the second pixel is a mix and the third a faint remainder.
        let px = [
            200, 0, 0, 255, 227, 127, 127, 128, 250, 230, 230, 20, 255, 255, 255, 0,
        ];
        let out = extra(0, CLEAN, 0, &px, 4, &[(24, 30)]);
        assert_eq!(out[..8], [200, 0, 0, 255, 200, 0, 0, 128]);
        assert_eq!((out[11], out[15]), (0, 0));
        assert_eq!(extra(0, 0, 0, &px, 4, &[]), px);
        // Opaque red on white: a half mix becomes half-transparent red once white is removed.
        let opaque = [
            200, 0, 0, 255, 200, 0, 0, 255, 228, 128, 128, 255, 255, 255, 255, 255, 255, 255, 255, 255,
        ];
        let out = extra(0, CLEAN | WHITE, 0, &opaque, 5, &[]);
        assert_eq!(out[..11], [200, 0, 0, 255, 200, 0, 0, 255, 200, 0, 0]);
        assert!(out[11].abs_diff(127) < 3 && out[15] == 0 && out[19] == 0);
        // A color of its own beside the background is not a mix.
        let own = [200, 0, 0, 255, 40, 90, 200, 255, 255, 255, 255, 255];
        assert_eq!(extra(0, CLEAN | WHITE, 0, &own, 3, &[])[..8], own[..8]);
        // Without a solid pixel nearby, as in a soft glow, colors stay.
        let glow = [10, 200, 90, 90, 60, 20, 250, 70];
        assert_eq!(extra(0, CLEAN, 0, &glow, 2, &[]), glow);
    }
    // R02 follow-up: the same cleanup, without any knockout target, on alternating solid and
    // partly transparent columns — the pattern that showed clean_edges()'s deferred-write buffer
    // growing with the pixel count rather than with the number of actual edges.
    #[test]
    fn clean_edges_pulls_partial_alpha_color_from_a_solid_neighbor_without_knockout() {
        let px = [
            200, 0, 0, 255, 10, 200, 220, 128, 200, 0, 0, 255, 10, 200, 220, 128,
        ];
        let out = extra(0, CLEAN, 0, &px, 4, &[]);
        // Every pixel keeps its own alpha; only the color under translucent ink is redrawn.
        assert_eq!((out[3], out[7], out[11], out[15]), (255, 128, 255, 128));
        assert_eq!(out[4..7], [200, 0, 0]);
        assert_eq!(out[12..15], [200, 0, 0]);
        assert_eq!(&out[..4], &px[..4]);
        assert_eq!(&out[8..12], &px[8..12]);
    }
    #[test]
    fn scattered_dots_keep_tone_and_size() {
        let w = 384;
        for a in [5, 40, 128, 200, 250] {
            let out = extra(STOCHASTIC, SCREEN, 0, &[9, 9, 9, a].repeat(w * w), w, &[]);
            assert!((ink(&out) - a as f64 / 255.).abs() < 0.001, "{a}");
        }
        // 0.25 mm at 300 ppi needs 3 px. In a gradient every dot is still a whole 3 × 3 block.
        let ramp: Vec<u8> = (0..w * w).flat_map(|i| [9, 9, 9, (i % w * 2 / 3) as u8]).collect();
        let out = extra(STOCHASTIC, SCREEN | SMOOTH, 0, &ramp, w, &[]);
        for i in (0..w * w).filter(|i| i % w > 5) {
            let first = i / w / 3 * 3 * w + i % w / 3 * 3;
            assert_eq!(out[4 * i + 3], out[4 * first + 3]);
        }
    }
    #[test]
    fn custom_pattern_draws_its_image_upright() {
        // 64 px cells at 0 degrees show the mark pixel by pixel once its area is requested.
        let w = 128;
        let share = mark().iter().filter(|&&v| v == 0).count() as f64 / PATTERN as f64;
        let alpha = (share * 255.).round() as u8;
        let px = [9, 9, 9, alpha].repeat(w * w);
        let out = run_shape(CUSTOM, SCREEN, 0, 0, 5, 0, &px, w, &[(3, 320), (1, 10160), (2, 10160)]);
        let wrong = (0..w * w)
            .filter(|i| {
                let cell = i / w % SIDE * SIDE + i % w % SIDE;
                (out[4 * i + 3] > 0) != (mark()[cell] == 0)
            })
            .count();
        assert!(wrong < w * w / 200, "{wrong}");
        // The tile is required, and no other shape accepts it.
        for (shape, extra) in [(CUSTOM, 0), (0, PATTERN)] {
            let mut b = vec![0; HEADER + extra + 4];
            for (i, v) in [2, 85, 85, 300, 35, 0, 8].iter().enumerate() {
                write_word(&mut b, i, *v)
            }
            for (i, v) in [(10, 1), (11, 1), (19, shape), (23, 220), (25, 250), (27, 3000)] {
                write_word(&mut b, i, v)
            }
            assert_eq!(execute(&mut b), Err(3));
        }
    }
    #[test]
    fn wear_is_repeatable_and_spares_protected_detail() {
        let w = 400;
        let px = [9, 9, 9, 255].repeat(w * w);
        for shape in [0, STOCHASTIC] {
            let run = |amount, seed| extra(shape, SCREEN, 24, &px, w, &[(26, amount), (28, seed)]);
            assert_eq!(run(50, 7), run(50, 7));
            assert_ne!(run(50, 7), run(50, 8));
            let kept: Vec<f64> = [0, 25, 50, 75, 100].iter().map(|&a| ink(&run(a, 7))).collect();
            assert!(kept.windows(2).all(|k| k[1] < k[0]), "{kept:?}");
            assert!(kept[2] > 0.4 && kept[4] > 0.05, "{kept:?}");
        }
        // A hairline survives full wear while the protection is on.
        let line: Vec<u8> = (0..w * 40)
            .flat_map(|i| [9, 9, 9, if i % w % 40 == 20 { 255 } else { 0 }])
            .collect();
        let kept = |flags| ink(&extra(0, SCREEN | flags, 24, &line, w, &[(26, 100)]));
        assert!((kept(FINE) - 0.025).abs() < 1e-9 && kept(0) < 0.015);
    }
    #[test]
    fn exact_knockout_ignores_premultiplied_rounding_only() {
        let exact = |px: &[u8]| run_with(COLOR, 0, 0, 35, 22, px, 1)[3];
        // Samples of #F00010 returned by a browser canvas at lower opacity.
        for px in [
            [240, 0, 16, 255],
            [239, 0, 17, 230],
            [239, 0, 16, 140],
            [236, 0, 14, 53],
            [255, 0, 0, 12],
        ] {
            assert_eq!(exact(&px), 0, "{px:?}");
        }
        // One step away at full opacity, or a distinct color at low opacity, is kept.
        for px in [[239, 0, 16, 255], [240, 0, 32, 53], [255, 85, 0, 12]] {
            assert_eq!(exact(&px), px[3], "{px:?}");
        }
    }
    #[test]
    fn saturated_color_survives_black_and_white() {
        let px = [
            255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 200, 8, 8, 8, 255, 247,
            247, 247, 255,
        ];
        let out = run(BLACK | WHITE, 0, &px, 6);
        assert_eq!(out[..16], px[..16]);
        assert!(out[19] < 40 && out[23] < 40);
    }
    #[test]
    fn fine_and_glow() {
        let mut src = vec![0; 4 * 25];
        src[4 * 12 + 3] = 255;
        assert_eq!(run(FINE, 80, &src, 5)[4 * 12 + 3], 255);
        assert_eq!(run(0, 80, &src, 5)[4 * 12 + 3], 51);
        assert_eq!(run(GLOW | SCREEN | SMOOTH, 50, &[255, 0, 55, 80], 1)[3], 80);
    }
    #[test]
    fn stochastic_dots_keep_a_protected_glow() {
        // A solid colored core, where dot centers land, and a glow that fades out around it.
        let w = 40;
        let px: Vec<u8> = (0..w * w)
            .flat_map(|i| {
                let d = ((i % w) as f64 - 20.).hypot((i / w) as f64 - 20.);
                [255, 0, 55, (255. * (1. - (d - 6.) / 12.)).clamp(0., 255.) as u8]
            })
            .collect();
        let out = extra(STOCHASTIC, SCREEN | GLOW, 0, &px, w, &[(25, 500)]);
        let mut faint = 0;
        for (a, b) in px.chunks(4).zip(out.chunks(4)) {
            // Below half opacity the protection is complete.
            if (1..=127).contains(&a[3]) {
                assert!(a[3].abs_diff(b[3]) <= 1, "{} became {}", a[3], b[3]);
                faint += 1
            }
        }
        assert!(faint > 300);
    }
    #[test]
    fn malformed() {
        for n in 0..100 {
            assert_eq!(execute(&mut vec![0; n]), Err(1))
        }
    }
}
