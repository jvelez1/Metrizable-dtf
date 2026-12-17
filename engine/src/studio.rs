//! Selections always refer to the original RGBA raster. Retain the winning
//! layer index per pixel, independent of how many masks are in the design.
use super::{distance, materials, surface};

pub const MAX_PROGRAM: usize = 4 * (14 + 13 + 8 * (4 + 128 * 4));
const GOLD: u32 = 1;
const VINTAGE: u32 = 3;
const REMOVE: u32 = 4;
const PROTECT: u32 = 5;
const WEAR: u32 = 6;

#[derive(Default, Clone, Copy)]
struct Layer {
    effect: u32,
    amount: u32,
    bounds: [usize; 4],
    material: materials::Options,
    surface: Option<surface::Lighting>,
    mix: [surface::Part; 3],
}
pub struct Mask {
    bits: Vec<u8>,
    layers: [Layer; 5],
    width: usize,
    pub count: u32,
}

fn take<'a>(input: &mut &'a [u8], n: usize) -> Result<&'a [u8], u32> {
    let (a, b) = input.split_at_checked(n).ok_or(1u32)?;
    *input = b;
    Ok(a)
}
fn coord(b: &[u8]) -> usize {
    u16::from_le_bytes([b[0], b[1]]) as usize
}

// Brush strokes and closed lassos use pixel centers. Scan one row at a time
// to bound work for long strokes or self-intersecting polygons.
fn trace(
    bits: &mut [u8],
    w: usize,
    path: &[u8],
    size: u8,
    brush: bool,
    value: u8,
) -> Result<(), u32> {
    let h = bits.len() / w;
    if !(1..=100).contains(&size) || path.len() < if brush { 4 } else { 12 } || path.len() > 128 * 4
    {
        return Err(1);
    }
    let mut pts: Vec<_> = path
        .chunks_exact(4)
        .map(|p| {
            (
                (coord(p) * w) as f64 / 65535.,
                (coord(&p[2..]) * h) as f64 / 65535.,
            )
        })
        .collect();
    if !brush || pts.len() == 1 {
        pts.push(pts[0])
    }
    let r = (size as f64 * w.min(h) as f64 / 1000.).max(0.75);
    let mut spans = Vec::with_capacity(pts.len() * 3);
    let mut cuts = Vec::with_capacity(pts.len());
    for (row, line) in bits.chunks_exact_mut(w).enumerate() {
        let y = row as f64 + 0.5;
        spans.clear();
        cuts.clear();
        for pair in pts.windows(2) {
            let [(x0, y0), (x1, y1)] = [pair[0], pair[1]];
            let (dx, dy) = (x1 - x0, y1 - y0);
            if !brush {
                if (y0 > y) != (y1 > y) {
                    cuts.push(x0 + (y - y0) * dx / dy)
                }
                continue;
            }
            if y < y0.min(y1) - r || y > y0.max(y1) + r {
                continue;
            }
            // Intersect a round-ended segment with this horizontal scanline.
            for (x, cy) in pair {
                let rr = r * r - (cy - y) * (cy - y);
                if rr >= 0. {
                    let a = rr.sqrt();
                    spans.push((x - a, x + a))
                }
            }
            let len = dx.hypot(dy);
            if len == 0. {
                continue;
            }
            let (nx, ny) = (-dy * r / len, dx * r / len);
            let corners = [
                (x0 + nx, y0 + ny),
                (x1 + nx, y1 + ny),
                (x1 - nx, y1 - ny),
                (x0 - nx, y0 - ny),
                (x0 + nx, y0 + ny),
            ];
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
            for edge in corners.windows(2) {
                let ((x, a), (z, b)) = (edge[0], edge[1]);
                if (a > y) != (b > y) {
                    let t = x + (z - x) * (y - a) / (b - a);
                    lo = lo.min(t);
                    hi = hi.max(t)
                }
            }
            if hi >= lo {
                spans.push((lo, hi))
            }
        }
        if brush {
            spans.sort_unstable_by(|a, b| a.0.total_cmp(&b.0))
        } else {
            cuts.sort_unstable_by(f64::total_cmp);
            spans.extend(cuts.chunks_exact(2).map(|p| (p[0], p[1])));
        }
        let mut last = 0;
        for &(lo, hi) in &spans {
            let a = last.max(((lo - 0.5).ceil() as usize).min(w));
            let b = (((hi - 0.5).ceil() as usize).min(w)).max(a);
            line[a..b].fill(value);
            last = b
        }
    }
    Ok(())
}

pub fn build(
    mut input: &[u8],
    config: u32,
    objects: &[u8],
    data: &[u8],
    w: usize,
) -> Result<Mask, u32> {
    let n = data.len() / 4;
    let h = n / w;
    let active = (config & 255) as usize;
    let overlay = config & 256 != 0;
    let mut bits = vec![0u8; n];
    let mut layers = [Layer::default(); 5];
    let mut selected = 0;
    let mut layer_id = 0;
    while !input.is_empty() {
        if layer_id == 4 {
            return Err(1);
        }
        layer_id += 1;
        let head = take(&mut input, 4)?;
        let pro = head[0] & 128 != 0;
        let mixed = head[0] & 64 != 0;
        let (effect, amount, invert, steps) = (head[0] & 63, head[1], head[2], head[3]);
        if effect > materials::LAST || amount > 100 || invert > 1 || !(1..=8).contains(&steps) {
            return Err(1);
        }
        let material = if pro || effect > WEAR as u8 {
            materials::Options::read(effect, take(&mut input, 5)?)?
        } else {
            materials::Options::default()
        };
        let surface = if pro {
            Some(surface::Lighting::read(
                effect as u32,
                take(&mut input, 5)?,
            )?)
        } else {
            None
        };
        // Studio mix uses the same selection and distance field for every component.
        let mut mix = [surface::Part::default(); 3];
        if mixed {
            let count = take(&mut input, 1)?[0] as usize;
            if !pro || !(1..=mix.len()).contains(&count) {
                return Err(1);
            }
            let mut used = 1u32 << effect;
            for part in &mut mix[..count] {
                *part = surface::Part::read(take(&mut input, 4)?)?;
                let bit = 1 << part.id;
                if used & bit != 0 {
                    return Err(1);
                }
                used |= bit;
            }
        }
        let enabled = amount > 0 || effect == PROTECT as u8 || mix.iter().any(|m| m.amount > 0);
        let mut area = vec![0u8; n];
        for index in 0..steps {
            let item = take(&mut input, 4)?;
            let (kind, subtract) = (item[0], item[1]);
            if subtract > 1 || (index == 0 && subtract != 0) {
                return Err(1);
            }
            let value = 1 - subtract;
            match kind {
                0 => {
                    let rest = take(&mut input, 6)?;
                    let color = [item[3], rest[0], rest[1]];
                    let tolerance = item[2];
                    let (x, y) = (coord(&rest[2..]), coord(&rest[4..]));
                    if tolerance > 100 || (x == 0) != (y == 0) {
                        return Err(1);
                    }
                    let mut frontier = Vec::new();
                    let matches = |i: usize| {
                        let p = &data[4 * i..4 * i + 4];
                        let d = distance(p, &color) as u32;
                        p[3] != 0 && (d * (p[3] as u32) < 255 || d * 100 <= 255 * tolerance as u32)
                    };
                    // Bit 0 accumulates the selection. Bit 1 marks a visited pixel in this fill.

                    if x == 0 {
                        for (i, b) in area.iter_mut().enumerate() {
                            if matches(i) {
                                *b = value
                            }
                        }
                    } else {
                        let sx = (x - 1) * w / 65535;
                        let sy = (y - 1) * h / 65535;
                        let start = sy * w + sx;
                        if !matches(start) {
                            continue;
                        }
                        area[start] = value | 2;
                        frontier.push(start as u32);
                        while let Some(at) = frontier.pop() {
                            let i = at as usize;
                            let mut visit = |j: usize| {
                                if area[j] & 2 == 0 && matches(j) {
                                    area[j] = value | 2;
                                    frontier.push(j as u32)
                                }
                            };
                            if i % w != 0 {
                                visit(i - 1)
                            }
                            if i % w + 1 < w {
                                visit(i + 1)
                            }
                            if i >= w {
                                visit(i - w)
                            }
                            if i + w < n {
                                visit(i + w)
                            }
                        }
                        for b in &mut area {
                            *b &= 1
                        }
                    }
                }

                1 => {
                    if item[2] as u32 >= config >> 16 || item[3] != 0 || objects.len() != n {
                        return Err(1);
                    }
                    for (b, group) in area.iter_mut().zip(objects) {
                        if group & (1 << item[2]) != 0 {
                            *b = value
                        }
                    }
                }
                2 | 3 => trace(
                    &mut area,
                    w,
                    take(&mut input, item[3] as usize * 4)?,
                    item[2],
                    kind == 2,
                    value,
                )?,
                _ => return Err(1),
            }
        }
        let mut bounds = [w, h, 0, 0];
        let current = layer_id == active + 1;
        for (i, &v) in area.iter().enumerate() {
            if v == invert || data[4 * i + 3] == 0 {
                continue;
            }
            if current {
                selected += 1
            }
            if if overlay {
                current
            } else {
                effect != 0 && enabled
            } {
                bits[i] = layer_id as u8;
                let (x, y) = (i % w, i / w);
                bounds[0] = bounds[0].min(x);
                bounds[1] = bounds[1].min(y);
                bounds[2] = bounds[2].max(x);
                bounds[3] = bounds[3].max(y);
            }
        }
        layers[layer_id] = Layer {
            effect: effect as u32,
            amount: amount as u32,
            bounds,
            material,
            surface,
            mix,
        }
    }
    if active >= layer_id {
        return Err(1);
    }
    Ok(Mask {
        bits,
        layers,
        width: w,
        count: selected,
    })
}
impl Mask {
    pub fn protects(&self, i: usize) -> bool {
        self.layers[self.bits[i] as usize].effect == PROTECT
    }
    pub fn opacity(&self, i: usize, alpha: u8, patches: f64, seed: u32, mm: f32) -> u8 {
        let layer = &self.layers[self.bits[i] as usize];
        if let Some(light) = layer.surface {
            if alpha == 0 {
                return 0;
            }
            let mut result = alpha;
            let mut erode = |id, amount, scale| {
                if amount != 0 && matches!(id, WEAR | materials::CRACKED) {
                    result = light.erode(
                        id,
                        result,
                        amount,
                        (i % self.width) as f32 + 0.5,
                        (i / self.width) as f32 + 0.5,
                        mm / scale,
                    );
                }
            };
            erode(layer.effect, layer.amount, layer.material.scale);
            for part in &layer.mix {
                if part.id == 0 {
                    break;
                }
                erode(part.id, part.amount, part.scale);
            }
            return result;
        }
        match layer.effect {
            REMOVE => ((alpha as u32 * (100 - layer.amount) + 50) / 100) as u8,
            materials::CRACKED if alpha != 0 => {
                let unit = mm / layer.material.scale;
                let x = (i % self.width) as f32 + 0.5;
                let y = (i / self.width) as f32 + 0.5;
                let loss = materials::fracture(x * unit, y * unit, unit);
                (alpha as f32 * (1. - loss * (layer.amount as f32 / 100.))).round() as u8
            }
            WEAR => {
                let loss = super::wear(
                    (i % self.width) as f64 * patches,
                    (i / self.width) as f64 * patches,
                    layer.amount as f32 / 100.,
                    seed,
                );
                (alpha as f32 * (1. - loss)).round() as u8
            }
            _ => alpha,
        }
    }
    pub fn overlay(&self, data: &mut [u8]) {
        for (p, &b) in data.chunks_exact_mut(4).zip(&self.bits) {
            p.copy_from_slice(if b != 0 {
                &[42, 255, 208, 186]
            } else {
                &[6, 10, 20, 155]
            });
        }
    }
    pub fn finish(&self, data: &mut [u8], mm: f32) {
        let relief = self
            .layers
            .iter()
            .any(|l| l.surface.is_none() && materials::needs_edges(l.effect) && l.amount > 0)
            .then(|| materials::Edges::new(&self.bits, self.width));
        let height = self
            .layers
            .iter()
            .any(|l| {
                l.surface.is_some()
                    && ((l.amount > 0 && surface::uses_height(l.effect))
                        || l.mix
                            .iter()
                            .any(|m| m.amount > 0 && surface::uses_height(m.id)))
            })
            .then(|| surface::Height::new(&self.bits, self.width, mm));
        for (i, p) in data.chunks_exact_mut(4).enumerate() {
            let id = self.bits[i];
            let layer = &self.layers[id as usize];
            if p[3] == 0
                || matches!(layer.effect, 0 | PROTECT | REMOVE)
                || (matches!(layer.effect, WEAR | materials::CRACKED) && layer.mix[0].id == 0)
            {
                continue;
            }
            let [left, top, right, bottom] = layer.bounds;
            let (w, h) = (right - left + 1, bottom - top + 1);
            let radius = (w.min(h) / 100).clamp(1, 48);
            let blend = |a: u8, b: u8| {
                ((a as u32 * (100 - layer.amount) + b as u32 * layer.amount + 50) / 100) as u8
            };

            let (x, y) = (i % self.width - left, i / self.width - top);
            let luma = (54 * p[0] as i32 + 183 * p[1] as i32 + 19 * p[2] as i32) / 256;
            let rgb = if layer.surface.is_some() || layer.effect > WEAR {
                let point = materials::Point {
                    index: i,
                    xy: [x, y],
                    size: [w, h],
                    mm,
                    source: [p[0], p[1], p[2]],
                };
                if let Some(light) = layer.surface {
                    if layer.mix[0].id != 0 {
                        let color = light.compose(
                            layer.effect,
                            layer.amount,
                            point,
                            layer.material,
                            height.as_ref(),
                            &layer.mix,
                        );
                        p[..3].copy_from_slice(&color);
                        continue;
                    }
                    light.color(layer.effect, point, layer.material, height.as_ref())
                } else {
                    layer.material.color(layer.effect, point, relief.as_ref())
                }
            } else if layer.effect == VINTAGE {
                let mut hash =
                    (x as u32).wrapping_mul(0x9e3779b1) ^ (y as u32).wrapping_mul(0x85ebca77);
                hash = (hash ^ (hash >> 16)).wrapping_mul(0x7feb352d);
                let grain = (hash >> 27) as i32 - 16;
                let tone = 35 + luma * 3 / 4 + grain;
                [tone + 19, tone, tone - 24].map(|v| v.clamp(0, 255) as u8)
            } else {
                // Opposing highlights and shadows model a shallow, directional bevel.
                let light = x < radius
                    || y < radius
                    || self.bits[i - radius] != id
                    || self.bits[i - radius * self.width] != id;
                let shadow = x + radius >= w
                    || y + radius >= h
                    || self.bits[i + radius] != id
                    || self.bits[i + radius * self.width] != id;
                let bevel = if light {
                    40
                } else if shadow {
                    -50
                } else {
                    0
                };
                let u = (2 * x + 1) * 1000 / (2 * w);
                let v = (2 * y + 1) * 1000 / (2 * h);
                let t = (v * 84 + u * 16) / 100;
                let ramp = if layer.effect == GOLD {
                    &GOLD_RAMP
                } else {
                    &CHROME_RAMP
                };
                let k = ramp
                    .partition_point(|(at, _)| *at <= t)
                    .clamp(1, ramp.len() - 1);
                let (a, low) = ramp[k - 1];
                let (b, high) = ramp[k];
                std::array::from_fn(|c| {
                    let value = (low[c] * (b - t) + high[c] * (t - a)) / (b - a);
                    (value as i32 + bevel + (luma - 128) / 7).clamp(0, 255) as u8
                })
            };
            for c in 0..3 {
                p[c] = blend(p[c], rgb[c])
            }
        }
    }
}

// Simulated ink colors. All interpolation uses integers for native/WASM parity.
type Ramp = [(usize, [usize; 3]); 10];
const GOLD_RAMP: Ramp = [
    (0, [117, 61, 11]),
    (160, [242, 182, 53]),
    (285, [255, 249, 189]),
    (350, [250, 211, 95]),
    (490, [164, 90, 11]),
    (520, [99, 49, 6]),
    (630, [220, 149, 32]),
    (805, [255, 235, 142]),
    (900, [240, 185, 51]),
    (1000, [126, 66, 8]),
];
const CHROME_RAMP: Ramp = [
    (0, [45, 60, 85]),
    (160, [135, 166, 200]),
    (285, [240, 251, 255]),
    (410, [177, 200, 225]),
    (485, [252, 255, 255]),
    (505, [22, 28, 47]),
    (630, [69, 88, 117]),
    (805, [221, 236, 255]),
    (900, [249, 255, 255]),
    (1000, [79, 96, 123]),
];

#[cfg(test)]
mod tests {
    use super::*;
    const SEED: [u8; 10] = [0, 0, 0, 255, 0, 0, 1, 0, 1, 0];
    const ALL: [u8; 10] = [0, 0, 0, 255, 0, 0, 0, 0, 0, 0];
    fn fill(steps: &[[u8; 10]], data: &[u8], width: usize, invert: u8) -> Result<Mask, u32> {
        let mut program = vec![1, 100, invert, steps.len() as u8];
        program.extend(steps.concat());
        build(&program, 0, &[], data, width)
    }
    #[test]
    fn connected_barriers_subtraction_and_invalid_frames() {
        let r = [255, 0, 0, 255];
        let c = [255, 0, 0, 0];
        let b = [0, 0, 255, 255];
        let data = [r, r, c, r, b, b, r, b].concat();
        assert_eq!(
            fill(&[SEED], &data, 4, 0).unwrap().bits,
            [1, 1, 0, 0, 0, 0, 0, 0]
        );
        assert_eq!(
            fill(&[ALL], &data, 4, 1).unwrap().bits,
            [0, 0, 0, 0, 1, 1, 0, 1]
        );
        let mut sub = SEED;
        sub[1] = 1;
        assert_eq!(
            fill(&[ALL, sub], &data, 4, 0).unwrap().bits,
            [0, 0, 0, 1, 0, 0, 1, 0]
        );
        assert!(fill(&[sub], &data, 4, 0).is_err());
        let mut bad = SEED;
        bad[6] = 0;
        assert!(fill(&[bad], &data, 4, 0).is_err());
        for cut in 0..14 {
            assert!(build(
                &[&[1, 100, 0, 1][..], &ALL].concat()[..cut],
                0,
                &[],
                &data,
                4
            )
            .is_err())
        }
    }
    #[test]
    fn fill_is_bounded_and_tolerance_is_inclusive() {
        let data = [255, 0, 0, 255].repeat(512 * 512);
        assert_eq!(fill(&[SEED], &data, 512, 0).unwrap().count, 512 * 512);
        let mut range = ALL;
        range[2] = 20;
        let pixels = [
            [255, 0, 0, 255],
            [204, 0, 0, 255],
            [203, 0, 0, 255],
            [255, 0, 0, 0],
        ]
        .concat();
        assert_eq!(fill(&[range], &pixels, 4, 0).unwrap().bits, [1, 1, 0, 0]);
    }
}
