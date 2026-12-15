//! The same bounded v1 command is used by the local service and WebAssembly.
//! The header is 20 little-endian u32s followed by straight sRGB RGBA8.
pub const HEADER: usize = 80;
pub const LIMIT: usize = 25_000_000;
pub const MAX_BYTES: usize = HEADER + LIMIT * 4;
const MAX_SIDE: u32 = 16384;
const BLACK: u32 = 1;
const WHITE: u32 = 2;
const COLOR: u32 = 4;
const SCREEN: u32 = 8;
const FINE: u32 = 16;
const GLOW: u32 = 32;
const SMOOTH: u32 = 64;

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
const SHAPES: u32 = 7;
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

fn read_word(bytes: &[u8], i: usize) -> u32 {
    u32::from_le_bytes(bytes[4 * i..4 * i + 4].try_into().unwrap())
}
fn write_word(bytes: &mut [u8], i: usize, v: u32) {
    bytes[4 * i..4 * i + 4].copy_from_slice(&v.to_le_bytes())
}

/// 0 version, 1..2 size µm, 3 ppi, 4 lpi, 5 angle, 6 flags,
/// 7 tolerance %, 8 custom RGB, 9 reduction %, 10..11 actual render size.
/// 12..14 output width/height/ppm, 15..18 before/after alpha ppm & visible counts.
/// 19 screen shape, 0 is the circle. See `rank`.
/// A plan-only request has no pixels. Smaller previews preserve physical frequency.
pub fn execute(bytes: &mut [u8]) -> Result<(), u32> {
    if bytes.len() < HEADER || bytes.len() > MAX_BYTES {
        return Err(1);
    }
    let field = |i| read_word(bytes, i);
    let (ppi, lpi, angle, flags, tolerance, color, reduction) = (
        field(3),
        field(4),
        field(5),
        field(6),
        field(7),
        field(8),
        field(9),
    );
    if field(0) != 1
        || angle > 180
        || flags > 127
        || tolerance > 100
        || color > 0xffffff
        || reduction > 100
        || field(19) >= SHAPES
    {
        return Err(1);
    }
    let shape = field(19);
    let has = |mask| flags & mask != 0;
    let target = plan(field(1), field(2), ppi, lpi, has(SCREEN))?;
    let (w, h) = (field(10), field(11));
    for (i, v) in [target.width, target.height, target.ppm].iter().enumerate() {
        write_word(bytes, 12 + i, *v)
    }
    if bytes.len() == HEADER && w == 0 && h == 0 {
        return Ok(());
    }
    if w == 0
        || h == 0
        || w > target.width
        || h > target.height
        || bytes.len() != HEADER + 4 * w as usize * h as usize
    {
        return Err(3);
    }
    let (w, h) = (w as usize, h as usize);
    let data = &mut bytes[HEADER..];
    let channels = [(color >> 16) as u8, (color >> 8) as u8, color as u8];
    let scale = w as f64 / target.width as f64;
    let pitch = target.pitch * scale;
    let (sin, cos) = (angle as f64).to_radians().sin_cos();
    let radius = (0.22 * ppi as f64 * scale / 25.4).round().max(1.) as usize;
    // Keep an immutable one-byte coverage plane for paired-edge detection.
    // Narrow positive strokes have low alpha on both opposing sides.
    let alpha: Vec<u8> = if has(FINE) {
        data.chunks_exact(4).map(|p| p[3]).collect()
    } else {
        vec![]
    };
    let mut before = 0u64;
    let mut after = 0u64;
    let mut visible = 0;
    let mut partial = 0;
    for (i, p) in data.chunks_exact_mut(4).enumerate() {
        let original = p[3];
        if original == 0 {
            continue;
        }
        before += original as u64;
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
        let base = original as f32 / 255. * (1. - remove);
        let mut protected = 0f32;
        if has(FINE) {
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
            protected = smooth(original.saturating_sub(across) as f32 / 160.);
        }
        if has(GLOW) {
            let chroma = (bright - dark) as f32 / 255.;
            protected = protected
                .max(smooth((1. - original as f32 / 255.) * 2.))
                .max(smooth((chroma - 0.4) * 2.) * 0.8);
        }
        let c = base * (1. - reduction as f32 / 100. * (1. - protected));
        let out = if has(SCREEN) && c > 0. && c < 1. && pitch >= 2. {
            // Pixel centers plus a fixed phase. Without it, whole-pixel cells at 0 or 90
            // degrees sample mirrored positions with equal ranks and tone jumps in large steps.
            let (dx, dy) = (x as f64 + 0.875, y as f64 + 0.625);
            let u = ((dx * cos + dy * sin) / pitch).rem_euclid(1.) - 0.5;
            let v = ((dy * cos - dx * sin) / pitch).rem_euclid(1.) - 0.5;
            let rank = rank(shape, u, v) as f32;
            if has(SMOOTH) {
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
        p[3] = (out * 255.).round() as u8;
        after += p[3] as u64;
        if p[3] > 0 {
            visible += 1;
            if p[3] < 255 {
                partial += 1
            }
        }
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
            v.resize(n, 0);
            v.as_mut_ptr()
        })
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
        run_shape(0, flags, amount, tolerance, lpi, angle, px, w)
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
    ) -> Vec<u8> {
        let mut b = vec![0; HEADER];
        b.extend_from_slice(px);
        let h = px.len() / 4 / w;
        for (i, v) in [
            1,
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
        write_word(&mut b, 19, shape);
        execute(&mut b).unwrap();
        b[HEADER..].to_vec()
    }
    #[test]
    fn dimensions() {
        let x = plan(280000, 400000, 300, 35, true).unwrap();
        assert_eq!((x.width, x.height, x.ppm), (3307, 4724, 11811));
        assert!((x.pitch - 60. / 7.).abs() < 1e-10);
        assert_eq!(plan(560000, 1000000, 300, 35, true), Err(3));
        assert_eq!(plan(100000, 100000, 300, 110, true), Err(2));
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
            let out = run_shape(shape, SCREEN, 0, 0, 35, 22, &grey, 210);
            assert!(!seen.contains(&out), "shape {shape} repeats another one");
            seen.push(out);
        }
        for px in [[9, 9, 9, 0], [9, 9, 9, 255]] {
            for shape in 0..SHAPES {
                let out = run_shape(shape, SCREEN | SMOOTH, 0, 0, 35, 22, &px.repeat(400), 20);
                assert_eq!(out, px.repeat(400));
            }
        }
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
    fn malformed() {
        for n in 0..100 {
            assert_eq!(execute(&mut vec![0; n]), Err(1))
        }
    }
}
