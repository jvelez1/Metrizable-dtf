//! Preview only. Template coordinates refer to the unscaled local WebP plates.
//! One local frame per print zone, with right/down axes in physical millimeters.
use super::{read_word, write_word, HEADER};

const SIDE: usize = 1254;
const AREA: usize = SIDE * SIDE;
#[derive(Clone, Copy)]
struct Panel {
    // Width at armpits, center x, anchor y, bottom hem y, lower seam y,
    // shoulder inset at the anchor, reference lightness.
    body: [f32; 7],
    // Sleeve axis from the start of the upper arm to the cuff seam.
    sleeve: [f32; 6],
}
fn panel(model: u32, back: bool) -> Option<Panel> {
    let (body, sleeve) = match (model, back) {
        (0, false) => (
            [780., 625., 242., 1199., 1164., 70., 124.],
            [1013., 302., 1131., 504., 131., 152.],
        ),
        (0, true) => ([780., 626., 115., 1203., 1178., 73., 115.], [0.; 6]),
        (1, false) => (
            [698., 620., 249., 1159., 1054., 68., 119.],
            [973., 351., 1158., 1097., 141., 109.],
        ),
        (1, true) => ([708., 620., 132., 1164., 1070., 78., 118.], [0.; 6]),
        (2, false) => (
            [653., 618., 410., 1236., 1140., 64., 115.],
            [954., 511., 1156., 1148., 137., 109.],
        ),
        // The visible bottom of the folded hood is the operator's back anchor.
        (2, true) => ([667., 624., 382., 1200., 1103., 65., 113.], [0.; 6]),
        _ => return None,
    };
    Some(Panel { body, sleeve })
}

struct Placement {
    rect: [f32; 4],
    flags: u32,
    // SVG affine matrix from panel coordinates to image, plus its inverse.
    matrix: [f32; 6],
    bounds: [f32; 4],
    scale: [f32; 2],
    aspect: f32,
    seam: f32,
    inset: f32,
    neutral: f32,
}

impl Placement {
    fn local(&self, x: f32, y: f32) -> (f32, f32) {
        let [a, b, c, d, e, f] = self.matrix;
        let det = a * d - b * c;
        (
            (d * (x - e) - c * (y - f)) / det,
            (a * (y - f) - b * (x - e)) / det,
        )
    }
}
struct Print {
    width: f32,
    height: f32,
    offset: f32,
    below: f32,
}
fn place(model: u32, zone: u32, chest: f32, drop: f32, print: Print) -> Option<Placement> {
    if zone > 5 {
        return None;
    }
    let Print {
        width,
        height,
        offset,
        below,
    } = print;
    let back = zone == 1 || zone == 5;
    let p = panel(model, back)?;
    let [body, cx, neck, hem, mut seam, mut inset, neutral] = p.body;
    let sx = body / chest;
    let sy = (hem - neck) / drop;
    let aspect = sy / sx;
    let arm = zone == 2 || zone == 3;
    let lower = zone >= 4;
    let mut matrix = [1., 0., 0., 1., 0., 0.];
    let (center, top, span, run) = if arm {
        let [x0, y0, x1, y1, flat, end] = p.sleeve;
        let sign = if zone == 2 { 1. } else { -1. };
        let dx = sign * (x1 - x0) * aspect;
        let dy = y1 - y0;
        let length = dx.hypot(dy);
        let (cos, sin) = (dy / length, -dx / length);
        // Rotate in physical space. Positive X is right across the sleeve.
        matrix = [
            cos,
            sin * aspect,
            -sin / aspect,
            cos,
            if sign > 0. { x0 } else { 1254. - x0 },
            y0,
        ];
        inset = (flat - end) * 0.5;
        seam = length - 12.;
        (0., 0., flat, length)
    } else {
        (cx, neck, body, hem - neck)
    };
    let wide = width * sx;
    let high = height * sy;
    let x = center + offset * sx - wide / 2.;
    let y = if lower {
        top + run - below * sy - high
    } else {
        top + below * sy
    };
    let far = offset.abs() * sx + wide / 2.;
    let outside = far > span / 2. + 0.001 || y < top - 0.001 || y + high > top + run + 0.001;
    let taper = if arm {
        inset * ((y + high) / run).clamp(0., 1.) + 6.
    } else {
        (inset - (y - top) * 0.20).clamp(0., inset)
    };
    let risk = far + taper >= span / 2. || y - top < 12. || y + high > seam;
    let pocket =
        model == 2 && !back && !arm && y + high > 850. && y < 1145. && x < 875. && x + wide > 355.;
    let hood = model == 2 && back && y < neck && x < 890. && x + wide > 355.;
    let press = if width <= 450. && height <= 500. {
        if width == 450. || height == 500. {
            4
        } else {
            0
        }
    } else if width <= 500. && height <= 450. {
        8
    } else {
        16
    };
    Some(Placement {
        rect: [x, y, wide, high],
        flags: outside as u32
            | ((risk as u32) << 1)
            | press
            | ((pocket as u32) << 5)
            | ((hood as u32) << 6),
        matrix,
        bounds: [center - span / 2., top, span, run],
        scale: [sx, sy],
        aspect,
        seam,
        inset,
        neutral,
    })
}

// Average coverage and premultiplied color together. Otherwise transparent
// borders turn dark and small halftone dots alias when reduced to shirt scale.
fn sample(art: &[u8], w: usize, h: usize, x: f32, y: f32, step: (f32, f32)) -> [f32; 4] {
    let mut sum = [0.; 4];
    let n = step.0.max(step.1).ceil().clamp(1., 4.) as i32;
    for j in 0..n {
        for i in 0..n {
            let xx = x + ((i as f32 + 0.5) / n as f32 - 0.5) * step.0 - 0.5;
            let yy = y + ((j as f32 + 0.5) / n as f32 - 0.5) * step.1 - 0.5;
            let (ix, iy) = (xx.floor() as i32, yy.floor() as i32);
            let (fx, fy) = (xx - ix as f32, yy - iy as f32);
            for (row, wy) in [(iy, 1. - fy), (iy + 1, fy)] {
                for (col, wx) in [(ix, 1. - fx), (ix + 1, fx)] {
                    if row < 0 || col < 0 || row >= h as i32 || col >= w as i32 {
                        continue;
                    }
                    let k = 4 * (row as usize * w + col as usize);
                    let a = art[k + 3] as f32 * wx * wy / (255. * (n * n) as f32);
                    sum[3] += a;
                    for c in 0..3 {
                        sum[c] += a * art[k + c] as f32;
                    }
                }
            }
        }
    }
    sum
}

fn tone(base: f32, shade: f32) -> f32 {
    // Separate neutral fiber reflection from dyed light. Preserve relief
    // near black, compress the high end of white instead of clipping it.
    let reflected = (shade - 1.) * (base * 0.82 + 32.);
    if reflected <= 0. {
        (base + reflected).max(0.)
    } else {
        base + reflected * (255. - base) / (255. - base + reflected)
    }
}

// A packet contains a neutral plate followed by up to four zone records.
// Each record is a 128-byte header then its screened RGBA swatch. All records
// describe the same side. Dye once and sample the original folds for every print.
pub fn render(data: &mut [u8]) -> Result<(), u32> {
    if data.len() < AREA * 4 + HEADER {
        return Err(1);
    }
    let (cloth, mut records) = data.split_at_mut(AREA * 4);
    let first = &records[..HEADER];
    let model = read_word(first, 14);
    let back = matches!(read_word(first, 15), 1 | 5);
    let rgb = read_word(first, 8).to_be_bytes();
    let neutral = panel(model, back).ok_or(1u32)?.body[6];
    let mut dyes = [[0u8; 3]; 256];
    for (l, entry) in dyes.iter_mut().enumerate() {
        for c in 0..3 {
            entry[c] = tone(4. + rgb[c + 1] as f32 * 0.924, l as f32 / neutral).round() as u8;
        }
    }
    let luma: Vec<u8> = cloth.chunks_exact(4).map(|p| p[1]).collect();
    for (k, p) in cloth.chunks_exact_mut(4).enumerate() {
        if p[3] < 12 {
            p.fill(0);
            continue;
        }
        if p[3] > 240 {
            p[3] = 255;
        }
        let l = luma[k] as usize;
        p[..3].copy_from_slice(&dyes[l]);
    }
    let mut seen = 0u32;
    while !records.is_empty() {
        if records.len() < HEADER {
            return Err(1);
        }
        let (head, rest) = records.split_at_mut(HEADER);
        let zone = read_word(head, 15);
        if zone > 5
            || seen & (1 << zone) != 0
            || matches!(zone, 1 | 5) != back
            || read_word(head, 14) != model
        {
            return Err(1);
        }
        seen |= 1 << zone;
        let (w, h) = (read_word(head, 0) as usize, read_word(head, 1) as usize);
        if !(1..=1800).contains(&w) || !(1..=1800).contains(&h) || rest.len() < 4 * w * h {
            return Err(1);
        }
        let (art, tail) = rest.split_at_mut(4 * w * h);
        print_on(cloth, &luma, head, art, w, h)?;
        records = tail;
    }
    Ok(())
}

fn print_on(
    cloth: &mut [u8],
    luma: &[u8],
    head: &mut [u8],
    art: &[u8],
    w: usize,
    h: usize,
) -> Result<(), u32> {
    let mm = |i| (read_word(head, i) as i32) as f32 / 1000.;
    let (chest, drop, width, height, offset, below) = (mm(2), mm(3), mm(4), mm(5), mm(6), mm(7));
    if !(300.0..=850.0).contains(&chest)
        || !(300.0..=950.0).contains(&drop)
        || !(1.0..=2000.0).contains(&width)
        || !(0.001..=6000.0).contains(&height)
        || offset.abs() > 850.
        || below.abs() > 950.
    {
        return Err(1);
    }
    let zone = read_word(head, 15);
    let fit = place(
        read_word(head, 14),
        zone,
        chest,
        drop,
        Print {
            width,
            height,
            offset,
            below,
        },
    )
    .ok_or(1u32)?;
    for (i, v) in fit
        .matrix
        .iter()
        .chain(fit.bounds.iter())
        .chain(fit.scale.iter())
        .chain([fit.aspect, fit.seam, fit.inset].iter())
        .enumerate()
    {
        write_word(head, 16 + i, v.to_bits());
    }
    let [bx, by, bw, bh] = fit.bounds;
    let [left, top, wide, high] = fit.rect;
    for (i, v) in fit.rect.into_iter().enumerate() {
        write_word(head, 9 + i, v.to_bits());
    }
    write_word(head, 13, fit.flags);
    let step = (w as f32 / wide, h as f32 / high);
    for (k, p) in cloth.chunks_exact_mut(4).enumerate() {
        if p[3] == 0 {
            continue;
        }
        let l = luma[k] as usize;
        let x = (k % SIDE) as f32 + 0.5;
        let y = (k / SIDE) as f32 + 0.5;
        let (x, y) = fit.local(x, y);
        if x < left - 5.
            || x > left + wide + 5.
            || y < top - 5.
            || y > top + high + 5.
            || x < bx
            || x >= bx + bw
            || y < by
            || y >= by + bh
            || k < SIDE * 10
            || k >= AREA - SIDE * 10
            || k % SIDE < 10
            || k % SIDE >= SIDE - 10
        {
            continue;
        }
        // Sample a wider neighborhood to displace ink along folds, without
        // displacing it for individual threads. Only the mockup is distorted.
        let at = |i: usize| {
            (luma[i - 2] as f32
                + luma[i + 2] as f32
                + luma[i - SIDE] as f32
                + luma[i + SIDE] as f32)
                * 0.25
        };
        let dx = ((at(k + 8) - at(k - 8)) * 0.065).clamp(-4., 4.);
        let dy = ((at(k + 8 * SIDE) - at(k - 8 * SIDE)) * 0.055).clamp(-4., 4.);
        let ink = sample(
            art,
            w,
            h,
            (x - left + dx) * step.0,
            (y - top + dy) * step.1,
            step,
        );
        if ink[3] <= 0. {
            continue;
        }
        let light = (0.25 + 0.75 * l as f32 / fit.neutral).clamp(0.35, 1.65);
        for c in 0..3 {
            let printed = tone(ink[c] / ink[3] * 0.955 + 3., light);
            p[c] = (p[c] as f32 * (1. - ink[3]) + printed * ink[3]).round() as u8;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn collar_and_independent_fit_checks() {
        let place = |chest, drop, width, height, offset, below| {
            place(
                0,
                0,
                chest,
                drop,
                Print {
                    width,
                    height,
                    offset,
                    below,
                },
            )
            .unwrap()
        };
        let fit = place(520., 638., 280., 320., 0., 80.);
        assert_eq!(fit.rect, [415., 362., 420., 480.]);
        assert_eq!(fit.flags, 0);
        assert_eq!(place(520., 638., 280., 320., 160., 80.).flags, 3);
        assert_eq!(place(520., 638., 450., 500., 0., 0.).flags, 6);
        assert_eq!(place(620., 700., 480., 400., 0., 80.).flags, 8);
        assert_eq!(place(620., 700., 480., 480., 0., 80.).flags, 16);
    }
    #[test]
    fn mirrored_arms_hem_and_obstructions() {
        let map = |model, zone, below| {
            place(
                model,
                zone,
                520.,
                638.,
                Print {
                    width: 72.,
                    height: 86.,
                    offset: 0.,
                    below,
                },
            )
            .unwrap()
        };
        for model in 0..3 {
            let l = map(model, 2, 20.);
            let r = map(model, 3, 20.);
            assert!(l.matrix[4] > 900. && r.matrix[4] < 350.);
            assert_eq!(l.matrix[1], -r.matrix[1]);
            assert_eq!(l.flags | r.flags, 0);
            for sleeve in [l, r] {
                let [a, b, c, d, e, f] = sleeve.matrix;
                let (x, y) = sleeve.local(e + 32. * a + 57. * c, f + 32. * b + 57. * d);
                assert!((x - 32.).abs() < 0.001 && (y - 57.).abs() < 0.001);
                assert!(a * d - b * c > 0.);
            }
            for zone in [4, 5] {
                let hem = map(model, zone, 30.);
                assert!(
                    (hem.rect[1] + hem.rect[3] + 30. * hem.scale[1]
                        - hem.bounds[1]
                        - hem.bounds[3])
                        .abs()
                        < 0.001
                );
                assert!(map(model, zone, 0.).flags & 2 != 0);
            }
        }
        assert!(map(2, 0, 350.).flags & 32 != 0);
        assert!(map(2, 1, -20.).flags & 64 != 0);
        assert_eq!(map(2, 1, 80.).flags, 0);
    }
    #[test]
    fn hidden_rgb_does_not_bleed() {
        let ink = sample(&[255, 0, 0, 0, 0, 255, 0, 255], 2, 1, 1., 0.5, (1., 1.));
        assert_eq!(ink, [0., 127.5, 0., 0.5]);
        assert_eq!(render(&mut []), Err(1));
    }
}
