//! Studio finish revision 2. Distances are in raster pixels, texture pitches
//! in print mm. Only the winning region contributes to the surface normal.
//! Mirror the same floating-point operations in native and WASM builds.
use super::materials::{
    band, cell, grain, hash, mix, palette, shade, wave, Options, Point, CRACKED, EMBROIDERY,
    GLITTER, HOLO, LIQUID, NEON, PUFF,
};
use super::smooth;
use std::borrow::Cow;

type Rgb = [u8; 3];
const GOLD: u32 = 1;
const CHROME: u32 = 2;
const VINTAGE: u32 = 3;
const WEAR: u32 = 6;
pub fn uses_height(id: u32) -> bool {
    matches!(
        id,
        GOLD | CHROME | LIQUID | HOLO | PUFF | NEON | EMBROIDERY | GLITTER
    )
}

// Nearest boundary-center distance. The first pass finds the nearest
// horizontal seed, the second forms the lower envelope of parabolas in each
// column. O(width*height) work, one u16 per pixel + O(height) scratch.
// Major-axis boundaries on both sides of any layer transition are seeds.
pub struct Height<'a> {
    ids: Cow<'a, [u8]>,
    field: Vec<u16>,
    w: usize,
    spans: [f32; 5],
}

// A speck of missing ink should not turn into a crater several mm wide.
// Bridge pinholes only for shading, never for compositing. Require matching
// layer IDs on both axes. Leave long slots and wide counters open.
fn bridge_pinholes(ids: &[u8], w: usize, limit: usize) -> Cow<'_, [u8]> {
    if limit == 0 {
        return Cow::Borrowed(ids);
    }
    let mut surface = Cow::Borrowed(ids);
    for (y, row) in ids.chunks_exact(w).enumerate() {
        let mut left = 0;
        for (x, &id) in row.iter().enumerate() {
            if id == 0 {
                continue;
            }
            if x > left + 1 && x - left <= limit + 1 && row[left] == id {
                for j in left + 1..x {
                    let i = y * w + j;
                    let mut above = i;
                    let mut below = i;
                    while above >= w && ids[above] == 0 && i - above < limit * w {
                        above -= w;
                    }
                    while below + w < ids.len() && ids[below] == 0 && below - i < limit * w {
                        below += w;
                    }
                    if ids[above] == id && ids[below] == id && below - above <= (limit + 1) * w {
                        surface.to_mut()[i] = id;
                    }
                }
            }
            left = x;
        }
    }
    surface
}

impl<'a> Height<'a> {
    pub fn new(bits: &'a [u8], w: usize, mm: f32) -> Self {
        // Allow one sample of uncertainty for a rasterized SVG edge.
        let limit = ((1.25 / mm).round() as usize + 1).min(24);
        Self::from_surface(bridge_pinholes(bits, w, limit), w)
    }
    fn from_surface(ids: Cow<'a, [u8]>, w: usize) -> Self {
        let n = ids.len();
        let h = n / w;
        let mut field = vec![0u16; n];
        let mut area = [0u32; 5];
        let mut boundary = [0u32; 5];
        for y in 0..h {
            let start = y * w;
            let row = &mut field[start..start + w];
            let mut last = 0;
            for (x, p) in row.iter_mut().enumerate() {
                let i = start + x;
                let id = ids[i];
                area[id as usize] += 1;
                if id == 0
                    || x == 0
                    || x + 1 == w
                    || y == 0
                    || y + 1 == h
                    || ids[i - 1] != id
                    || ids[i + 1] != id
                    || ids[i - w] != id
                    || ids[i + w] != id
                {
                    last = x;
                    boundary[id as usize] += 1;
                }
                *p = (x - last) as u16;
            }
            let mut next = 0u16;
            for p in row.iter_mut().rev() {
                *p = (*p).min(next + 1);
                next = *p;
            }
        }
        let mut hull = Vec::<(i32, i32, i32)>::with_capacity(h);
        for x in 0..w {
            hull.clear();
            for y in 0..h as i32 {
                let dx = field[y as usize * w + x] as i32;
                let mut from = 0;
                while let Some(&(prev, cost, begin)) = hull.last() {
                    let delta = dx * dx + y * y - cost - prev * prev;
                    let den = 2 * (y - prev);
                    from = delta.div_euclid(den) + 1;
                    if from > begin {
                        break;
                    }
                    hull.pop();
                }
                if hull.is_empty() {
                    from = 0
                }
                hull.push((y, dx * dx, from));
            }
            let mut j = 0;
            for y in 0..h as i32 {
                if j + 1 < hull.len() && hull[j + 1].2 <= y {
                    j += 1
                }
                let (at, cost, _) = hull[j];
                let i = y as usize * w + x;
                if ids[i] != 0 {
                    let d = ((cost + (at - y) * (at - y)) as f32).sqrt();
                    field[i] = ((d + 0.5) * 8.).round() as u16;
                }
            }
        }
        // Stroke width estimate. A group of small letters can have a very
        // large bounding box. Keep their counters and flat faces readable.
        let spans = std::array::from_fn(|i| (2. * area[i] as f32) / boundary[i].max(1) as f32);
        Self {
            ids,
            field,
            w,
            spans,
        }
    }
    fn at(&self, i: usize) -> f32 {
        self.field[i] as f32 * 0.125
    }

    // Central differences of a hemispherical profile. Multiple sampling radii
    // soften the medial ridges of strokes without blurring the actual mask.
    fn normal(&self, i: usize, radius: f32) -> [f32; 2] {
        let w = self.w as isize;
        let x = i as isize % w;
        let sample = |dx: isize, dy: isize| {
            let j = (i as isize + dx + dy * w) as usize;
            if (0..w).contains(&(x + dx)) && self.ids.get(j) == Some(&self.ids[i]) {
                let z = (self.at(j) / radius).min(1.);
                // Round the lip of the profile as well as the crown. A
                // vertical tangent at zero aliases on oblique contours.
                let cap = z * (2. - z);
                ((cap + 0.16).sqrt() - 0.4) * 1.477
            } else {
                0.
            }
        };
        let grad = |r: isize| {
            let [a, b, c, d] = [sample(-r, -r), sample(r, -r), sample(-r, r), sample(r, r)];
            let f = radius / (8. * r as f32);
            [
                (a + c - b - d + 2. * (sample(-r, 0) - sample(r, 0))) * f,
                (a + b - c - d + 2. * (sample(0, -r) - sample(0, r))) * f,
            ]
        };
        let k = (radius * 0.19).round().clamp(1., 128.) as isize;
        let [a, b] = grad(k);
        let [c, d] = grad(k * 2);
        if k <= 2 {
            return [a * 0.42 + c * 0.58, b * 0.42 + d * 0.58];
        }
        let [e, f] = grad(k * 3 / 2);
        [
            a * 0.26 + e * 0.39 + c * 0.35,
            b * 0.26 + f * 0.39 + d * 0.35,
        ]
    }
}

#[derive(Clone, Copy, Default)]
pub struct Part {
    pub id: u32,
    pub amount: u32,
    pub scale: f32,
    alloy: u8,
}

impl Part {
    pub fn read(data: &[u8]) -> Result<Self, u32> {
        let [id, amount, scale, alloy] = *data else {
            return Err(1);
        };
        if !matches!(id, 1..=3 | 6..=super::materials::LAST)
            || amount > 100
            || !(25..=200).contains(&scale)
            || alloy > 6
            || (alloy != 0 && id as u32 != GOLD)
        {
            return Err(1);
        }
        Ok(Self {
            id: id as u32,
            amount: amount as u32,
            scale: scale as f32 * 0.01,
            alloy,
        })
    }
}

#[derive(Clone, Copy)]
pub struct Lighting {
    key: [f32; 2],
    depth: f32,
    rough: f32,
    alloy: u8,
}

fn sat(x: f32) -> f32 {
    x.clamp(0., 1.)
}
fn sq(x: f32) -> f32 {
    x * x
}
fn fract(x: f32) -> f32 {
    x - x.floor()
}
fn streak(x: f32, width: f32) -> f32 {
    1. / (1. + sq(x / width))
}
fn luminance(c: Rgb) -> f32 {
    (0.2126 * c[0] as f32 + 0.7152 * c[1] as f32 + 0.0722 * c[2] as f32) / 255.
}

// A polynomial on a quadrant, instead of platform-specific trig intrinsics.
fn direction(deg: u16) -> [f32; 2] {
    let a = (deg % 90) as f32 * (std::f32::consts::PI / 180.);
    let sine = |x: f32| {
        let a = x * x;
        x * (1. + a * (-1. / 6. + a * (1. / 120. + a * (-1. / 5040. + a / 362880.))))
    };
    let (x, y) = (sine(std::f32::consts::FRAC_PI_2 - a), sine(a));
    match deg / 90 {
        0 => [x, y],
        1 => [-y, x],
        2 => [-x, -y],
        _ => [y, -x],
    }
}

impl Lighting {
    pub fn read(effect: u32, bytes: &[u8]) -> Result<Self, u32> {
        let [lo, hi, depth, rough, alloy] = *bytes else {
            return Err(1);
        };
        let angle = u16::from_le_bytes([lo, hi]);
        if !matches!(
            effect,
            GOLD | CHROME
                | VINTAGE
                | WEAR
                | LIQUID
                | HOLO
                | PUFF
                | NEON
                | EMBROIDERY
                | GLITTER
                | CRACKED
        ) || angle >= 360
            || depth > 100
            || rough > 100
            || alloy > 6
            || (alloy != 0 && effect != GOLD)
        {
            return Err(1);
        }
        Ok(Self {
            key: direction(angle),
            depth: depth as f32 / 100.,
            rough: rough as f32 / 100.,
            alloy,
        })
    }

    pub fn erode(&self, id: u32, alpha: u8, amount: u32, x: f32, y: f32, unit: f32) -> u8 {
        let (x, y) = (x * unit, y * unit);
        let r = self.rough;
        let strength = amount as f32 / 100.;
        let grit = grain(x * 3.7, y * 3.7, 316);
        let warp = grain(x * 0.58, y * 0.67, 734) - 0.5;
        let loss = if id == WEAR {
            // Patchy pigment loss, finer speckle and broken weave, all
            // anchored to print coordinates so regenerated film is stable.
            let field = 0.43 * grain(x * 0.25, y * 0.34, 77)
                + 0.23 * grain(x * 0.81, y * 0.93, 52)
                + 0.19 * grit
                + 0.15 * grain(x * 6.2, y * 4.8, 24);
            let slub = (grain(x * 0.6, y * 6.7, 911) - 0.5) * r * 0.45;
            let t = field + slub + (grit - 0.5) * 0.46 * r;
            smooth((0.105 + 0.755 * strength - t) * 8.) * (strength * 4.).min(1.)
        } else {
            // Two correlated fracture scales and gaps along low-stress
            // regions break up the regular Voronoi polygons.
            let u = x * 0.137 + 0.32 * warp + (grit - 0.5) * r * 0.104;
            let v = y * 0.185 + 0.34 * grain(x * 0.28, y * 0.39, 50) + r * 0.095 * (0.5 - grit);
            let main = cell(u, v).gap;
            let stress = grain(x * 0.22, y * 0.17, 116);
            let width = (0.008 + 0.083 * stress + 0.044 * r * (grit - 0.5)).max(0.004);
            let aa = (unit * 0.155).clamp(0.003, 0.07);
            let cut = smooth(0.5 + (width - main) / (2. * aa)) * smooth(stress / 0.24);
            let fine = cell(u * 2.85 + 1.6, v * 2.18 + 0.31).gap;
            let branch = smooth(0.5 + (0.042 + 0.06 * r * (grit - 0.5) - fine) / (3. * aa))
                * smooth((stress + 0.32 * warp + r * 0.23 - 0.51) * 5.);
            strength * cut.max(branch)
        };
        (alpha as f32 * (1. - sat(loss))).round() as u8
    }

    // Each pass consumes the previous RGB, sharing the mask, normals and key light.
    // Ink loss is independent of RGB and is accounted for in Mask::opacity.
    pub fn compose(
        &self,
        id: u32,
        amount: u32,
        mut point: Point,
        options: Options,
        field: Option<&Height>,
        parts: &[Part; 3],
    ) -> Rgb {
        let mut rgb = point.source;
        let relief = parts
            .iter()
            .find(|p| p.id == PUFF)
            .map_or(0., |p| p.amount as f32 / 100.);
        if amount > 0 && !matches!(id, CRACKED | WEAR) {
            let base = self.shade_surface(id, point, options, field, relief);
            rgb = std::array::from_fn(|c| {
                ((rgb[c] as u32 * (100 - amount) + base[c] as u32 * amount + 50) / 100) as u8
            });
        }
        for part in parts {
            if part.id == 0 {
                break;
            }
            if part.amount == 0 || matches!(part.id, CRACKED | WEAR) {
                continue;
            }
            point.source = rgb;
            let light = Self {
                alloy: part.alloy,
                ..*self
            };
            let opts = Options {
                scale: part.scale,
                tint: (part.id == GLITTER).then_some(rgb),
            };
            let finish = light.shade_surface(part.id, point, opts, field, relief);
            let weight = part.amount as f32 / 100.;
            let luma = luminance(rgb);
            let result = match part.id {
                // Add a luminous rim, leaving the central material visible.
                NEON => std::array::from_fn(|c| {
                    let light = (finish[c] as f32 - 14.).max(0.) / 241.;
                    (rgb[c] as f32 + (255 - rgb[c]) as f32 * light).round() as u8
                }),
                // Print the spectrum in the reflected light. Keep the dark horizon and white glints.
                HOLO => {
                    let tint = shade(finish, 0.19 + 1.14 * luma, 0.);
                    mix(tint, rgb, 0.82 * smooth((luma - 0.72) * 3.6))
                }
                GOLD | CHROME | LIQUID => {
                    // Conform the reflection to stitch valleys, raised edges and other prior texture.
                    shade(finish, 0.42 + 0.94 * luma, 10. * luma)
                }
                _ => finish,
            };
            rgb = mix(rgb, result, weight);
        }
        rgb
    }

    pub fn color(&self, id: u32, p: Point, options: Options, field: Option<&Height>) -> Rgb {
        self.shade_surface(id, p, options, field, 0.)
    }

    fn shade_surface(
        &self,
        id: u32,
        p: Point,
        options: Options,
        field: Option<&Height>,
        puff: f32,
    ) -> Rgb {
        let [w, h] = p.size;
        let [x, y] = p.xy.map(|z| z as f32 + 0.5);
        let unit = p.mm / options.scale;
        let (sx, sy) = (x * unit, y * unit);
        let luma = luminance(p.source);
        if id == VINTAGE {
            return vintage(sx, sy, unit, p.source, luma, self.rough);
        }
        let Some(field) = field else { return p.source };
        let distance = field.at(p.index);
        let stroke = field.spans[field.ids[p.index] as usize];
        let short = (w.min(h) as f32).min(stroke * 4.8);
        let u = x / w as f32 - 0.5;
        let v = y / h as f32 - 0.5;
        // Puff broadens the bevel of reflective finishes before evaluating the reflection.
        let lift = if matches!(id, GOLD | CHROME | LIQUID | HOLO) {
            puff
        } else {
            0.
        };
        let radius = (short
            * (1. + 1.8 * lift)
            * options.scale
            * match id {
                GOLD if self.alloy == 4 => 0.145,
                GOLD | CHROME => 0.043,
                LIQUID => 0.158,
                PUFF => 0.123,
                NEON => 0.092,
                EMBROIDERY => 0.056,
                _ => 0.037,
            })
        .max(2.);
        let z = distance / radius;
        let [lx, ly] = self.key;
        let across = u * ly - v * lx;
        let along = -u * lx - v * ly;
        let tint = options.tint.unwrap_or(p.source);
        if id == NEON {
            let tube = options.tint.unwrap_or([17, 240, 255]);
            let rim = (radius * (0.133 + 0.18 * self.depth)).max(0.65);
            let d = (distance - rim).abs();
            let wire = band(d, 0., (radius * 0.095).max(1.05));
            let light =
                streak(d, radius * 0.169) + 0.4 * streak(d, radius * (0.3 + 1.12 * self.rough));
            let glass = shade(tube, 0.038 + (1.1 + 0.42 * luma) * light, 3. + 17. * light);
            let highlight = 0.76 + 0.19 * wave(along * 1.6) + 0.05 * wave(across * 2.7);
            return mix(glass, [255; 3], wire * highlight);
        }
        let [dx, dy] = if z < 1.46 || (id == EMBROIDERY && distance * unit < 1.3) {
            field.normal(p.index, radius)
        } else {
            [0., 0.]
        };
        let dome = self.depth
            * (1. + 0.5 * lift)
            * match id {
                PUFF => 1.35,
                LIQUID => 1.26,
                EMBROIDERY => 0.88,
                _ => 0.82,
            };
        let swell = if id == LIQUID || (id == GOLD && self.alloy == 4) {
            0.6
        } else {
            0.09
        };
        let ax = dome * (dx + u * swell);
        let ay = dome * (dy + v * swell);
        let nz = 1. / (1. + ax * ax + ay * ay).sqrt();
        let nx = nz * ax;
        let ny = nz * ay;
        let key = nx * lx + ny * ly;
        let tangent = nx * ly - ny * lx;
        let direct = sat(0.63 * nz + 0.77 * key);
        let ao = 1. - 0.28 * self.depth * (1. - smooth(z * 3.));
        let surface = Frame {
            along,
            across,
            sx,
            sy,
            unit,
            z,
            light: direct,
            key,
            tangent,
            nz,
            luma,
            ao,
        };
        match id {
            GOLD | CHROME | LIQUID => self.metal(id, &surface),
            HOLO => self.foil(&surface, options.scale),
            GLITTER => self.flakes(&surface, options.tint.unwrap_or([245, 168, 59])),
            PUFF => {
                let pore = grain(sx * 3.9, sy * 3.9, 224);
                let fuzz = grain(sx * 7.4, sy * 7.4, 513);
                let soft = 0.41 + 0.62 * direct + 0.058 * wave(along * 0.86 + 0.58);
                let sheen = sq(sq(sat(nz * 0.89 + 0.45 * key)));
                let velvet = (0.6 * pore + 0.4 * fuzz - 0.5) * self.rough;
                let gain = (soft + 0.19 * velvet) * ao;
                let raised = shade(
                    tint,
                    gain,
                    5. + 12. * velvet + 24. * sheen * sheen + 9. * key,
                );
                mix(raised, [255, 249, 245], 0.12 * sheen * sheen)
            }
            EMBROIDERY => self.stitches(&surface, dx, dy, distance * unit, tint),
            _ => p.source,
        }
    }

    fn metal(&self, id: u32, p: &Frame) -> Rgb {
        // Reflect the view ray into a synthetic studio. Large softboxes,
        // two edge strips and a dark floor give a coherent horizon. The
        // narrow light sources broaden with surface roughness.
        let gold = id == GOLD;
        let liquid = id == LIQUID || (gold && self.alloy == 4);
        let brushed = gold && self.alloy == 3;
        let foil = gold && self.alloy == 6;
        let antique = gold && self.alloy == 5;
        let rough = if brushed || antique {
            0.62 + 0.36 * self.rough
        } else {
            self.rough
        };
        let x = p.across + 2. * p.nz * p.tangent;
        let y = p.along - 2. * p.nz * p.key;
        let bend = if liquid {
            0.23 * wave(x * 0.89 + y * 0.47 + 0.13) + 0.19 * wave(y * 0.97 - 0.52 * x) - 0.19
        } else {
            0.041 * wave(x * 0.8 + y * 0.3) - 0.02
        };
        let fleck = grain(p.sx * 5.7, p.sy * 5.7, 99) - 0.5;
        let scratch = grain(p.sx * 0.17, p.sy * 6.8, 203) - 0.5;
        let wrinkle = if foil {
            0.085 * (grain(p.sx * 0.46, p.sy * 0.53, 21) - 0.5)
                + 0.067 * (cell(p.sx / 4., p.sy / 4.).gap - 0.5)
                + 0.038 * fleck
        } else {
            0.
        };
        let t = 0.5 + y * 0.86 + bend + wrinkle + fleck * 0.009 * rough;
        let env = 1. - (fract(t * 0.5) * 2. - 1.).abs();
        let floor = smooth(0.5 + (env - 0.526) / (0.02 + 0.155 * rough));
        let sky = 0.24 + 0.43 * smooth(env * 1.94) + 0.11 * wave(x * 0.8);
        let ground = 0.061 + 0.43 * smooth((env - 0.58) * 2.65);
        let panel = 0.55 * streak(env - 0.283, 0.037 + 0.066 * rough);
        let horizon = 0.36 * streak(env - 0.467, 0.012 + 0.031 * rough);
        let bounce = 0.52 * streak(env - 0.836, 0.033 + 0.056 * rough);
        let strip = streak(
            fract(0.67 * x + 0.13 * y + 0.08) - 0.49,
            0.036 + rough * 0.04,
        );
        let spec = (panel + horizon + bounce + 0.46 * strip) * (1. - rough * 0.34);
        let rim = (1. - p.nz) * (0.49 + 0.31 * p.key) + 0.24 * band(p.z, 0.15, 0.085);
        let micro = if brushed {
            0.29 * scratch + 0.04 * fleck
        } else if foil {
            0.13 * fleck + 0.11 * scratch
        } else {
            rough * (0.08 * fleck + 0.043 * scratch)
        };
        let patina = if antique {
            let cloud = grain(p.sx * 0.68, p.sy * 0.68, 398);
            0.29 * smooth((cloud + 0.55 * fleck - 0.35) * 2.) + 0.18 * (1. - smooth(p.z))
        } else {
            0.
        };
        let light = (sky + (ground - sky) * floor + spec + rim + micro - patina) * p.ao;
        // Soft shoulder retains gradients where two softboxes overlap.
        let high = (light - 0.73).max(0.);
        let mapped = light.min(0.73) + high / (1. + 2.92 * high);
        let amount = sat((mapped - 0.035) * 0.97 + 0.09 * (p.luma - 0.5));
        let colors = if !gold {
            &STEEL
        } else {
            match self.alloy {
                1 => &PALE_GOLD,
                2 => &ROSE,
                5 => &BRONZE,
                _ => &YELLOW,
            }
        };
        let metal = palette(colors, amount);
        // Keep tonal modeling on multicolor artwork and reserve white for glints.
        let glint = smooth((light - 1.02) * 2.9) * (1. - rough * 0.5);
        mix(
            shade(metal, 0.77 + 0.24 * p.luma, 0.),
            [255, 255, 255],
            glint * 0.83,
        )
    }

    fn foil(&self, p: &Frame, scale: f32) -> Rgb {
        let bend = 0.105 * wave(p.across * 1.35 + p.along * 1.9) + 0.14 * wave(p.along * 1.11);
        let turn = 0.48 * p.key + 0.22 * p.tangent;
        let t = (1.32 * p.across + 0.84 * p.along + bend + turn) / scale;
        let phase = fract(t + 0.39);
        let tint = palette(&IRIDESCENT, phase);
        let pearl = palette(&IRIDESCENT, fract(0.78 - t * 1.13));
        let secondary = 0.25 * wave(p.along * 1.81 - p.across * 1.2 + turn);
        let gloss = wave(1.9 * p.along + 0.28 * p.across + bend + turn);
        let line = streak(gloss - 0.70, 0.039 + 0.068 * self.rough);
        let sheen = streak(fract(2.1 * t + 0.13) - 0.3, 0.08);
        let fiber = grain(p.sx * 4.2, p.sy * 4.2, 38) - 0.5;
        let foil = mix(tint, pearl, secondary);
        // Narrow diffraction streaks break the broad spectrum without
        // changing opacity or depending on the garment background.
        let film = wave(3.3 * p.across + 2.7 * p.along + turn + 1.4 * bend);
        let spark = streak(film - 0.4, 0.034 + 0.044 * self.rough);
        let light = 0.01
            + 0.26 * gloss
            + 0.76 * line
            + 0.22 * sheen
            + 0.15 * p.key
            + 0.4 * spark * gloss
            + 0.19 * band(p.z, 0.26, 0.16);
        let color = mix(
            foil,
            [251, 255, 255],
            sat(light + fiber * 0.14 * self.rough),
        );
        shade(
            color,
            (0.78 + 0.24 * p.luma) * p.ao * (0.91 + 0.14 * p.light),
            0.,
        )
    }

    fn flakes(&self, p: &Frame, tint: Rgb) -> Rgb {
        let (x, y) = (p.sx, p.sy);
        let u = x * 0.88 - y * 0.48;
        let v = y * 0.88 + x * 0.48;
        let flake = cell(u / 0.55, v / 0.47);
        let [ax, ay] = self.key;
        let orientation = ((flake.seed >> 16) & 255) as f32 / 127.5 - 1.;
        let slope = (flake.seed >> 24) as f32 / 127.5 - 1.;
        let reflection = orientation * ax + slope * ay;
        let dust = grain(x * 5.4, y * 5.4, 74) - 0.5;
        let plane = flake.dx * orientation + flake.dy * slope;
        let seam = smooth(flake.gap * 6.);
        let sparkle = streak(reflection - 0.58 + 0.12 * p.key, 0.10 + self.rough * 0.13);
        let glow = wave(p.along * 1.2 + 0.2 * p.across + 0.67);
        let tone = 0.59 + 0.25 * reflection + 0.23 * plane + 0.29 * glow + 0.42 * dust;
        let glint = cell(x / 3.2, y / 3.2);
        let rays = if glint.seed >> 28 >= 12 {
            let (a, b) = (glint.dx.abs(), glint.dy.abs());
            let half = (0.016 + p.unit * 0.15).min(0.075);
            1.24 * streak(a.min(b), half) * smooth(1. - a.max(b) / 0.42)
                + 0.82 * streak(a * a + b * b, 0.004)
        } else {
            0.
        };
        let gain = tone * (0.82 + p.luma * 0.19) * p.ao * (0.66 + 0.38 * seam);
        let flash = 0.84 * sparkle + smooth((dust - 0.25) * 5.) * 0.4 + rays;
        mix(shade(tint, gain, 0.), [255, 255, 255], sat(flash))
    }

    fn stitches(&self, p: &Frame, dx: f32, dy: f32, edge: f32, tint: Rgb) -> Rgb {
        let (x, y) = (p.sx, p.sy);
        let [lx, ly] = self.key;
        // The contour binding uses the tangent of the closest edge. Lock
        // stitch phase to a dominant axis instead of multiplying the local
        // normal by a large position (which would magnify small changes).
        let tangent_blend = smooth((dx.abs() - dy.abs()) * 4. + 0.5);
        let hem = 0.76 + 0.33 * self.depth;
        let border = 1. - smooth((edge - hem + 0.12) / 0.28);
        let resolution = 1. - smooth((p.unit - 0.114) / 0.32);
        let loose = (grain(x * 3.2, y * 3.2, 414) - 0.5) * self.rough;
        let strand_at = |t: f32| wave(t / 0.395 + 0.055 * loose);
        let rim = strand_at(x) * (1. - tangent_blend) + strand_at(y) * tangent_blend;
        let stitch = wave(edge / (hem + 0.13));
        let hem_light = 0.44 + 0.37 * rim + 0.17 * stitch + 0.22 * p.key;
        let satin = shade(tint, hem_light, 60. * stitch * rim + 10. * loose);
        // A continuous tatami fill avoids a seam on the medial axis.
        // Needle entries are offset on adjacent rows. Glints run along
        // each twisted strand, independently of the visible stitch length.
        let a = (x * 0.813 - y * 0.582) / 0.465;
        let b = (y * 0.813 + x * 0.582) / 3.45;
        let row = a.floor() as i32;
        let jitter = (hash(row, 27) & 255) as f32 / 255.;
        let run = b + 0.5 * (row & 1) as f32 + 0.18 * jitter + 0.019 * loose;
        let t = fract(run);
        let groove = smooth(t.min(1. - t) * 9.);
        let strand = wave(a + 0.039 * wave(run * 2.) + 0.04 * loose);
        let twist = wave(2. * a - run * 14. + jitter);
        let loft = wave(run + 0.038 * wave(a));
        let direction = (lx * 0.582 + ly * 0.813).abs();
        let spec = strand * loft * (0.39 + 0.61 * direction);
        let diffuse =
            0.38 + 0.35 * strand + 0.19 * groove + 0.095 * twist + 0.1 * jitter + loose * 0.15;
        let thread = shade(
            tint,
            (0.83 + (diffuse - 0.88) * resolution) * (0.86 + 0.22 * p.light),
            3. + (spec * 72. + twist * 10.) * resolution,
        );
        let crease = 1. - 0.39 * band(edge, hem, 0.2) * resolution;
        shade(mix(thread, satin, border), crease * p.ao, 0.)
    }
}

struct Frame {
    along: f32,
    across: f32,
    sx: f32,
    sy: f32,
    unit: f32,
    z: f32,
    light: f32,
    key: f32,
    tangent: f32,
    nz: f32,
    luma: f32,
    ao: f32,
}

fn vintage(x: f32, y: f32, unit: f32, source: Rgb, luma: f32, rough: f32) -> Rgb {
    let stains = grain(x * 0.116, y * 0.128, 137);
    let pigment = grain(x * 1.14, y * 1.08, 261);
    let nap = grain(x * 5.2, y * 4.2, 325);
    let weave = wave(x * 2.7 + 0.11 * wave(y * 2.2)) * wave(y * 2.2);
    let fiber = grain(x * 0.67, y * 8., 177);
    let fade = sat(0.13 + 0.45 * stains + 0.16 * pigment + rough * (nap - 0.5) * 0.45);
    let base = palette(&AGED, luma);
    let dye = mix(source, base, 0.4 + 0.39 * fade);
    let grain = (nap - 0.5) * 0.35
        + (fiber - 0.5) * 0.19
        + 0.19 * (weave - 0.25) * (1. - smooth(unit * 3.));
    let scuff = smooth((stains + pigment + nap - 2.04) * 4.);
    let faded = shade(dye, 0.94 + rough * grain + 0.09 * (pigment - 0.5), 4.);
    mix(
        faded,
        [255, 231, 185],
        sat(fade * 0.31 + scuff * 0.69 * rough),
    )
}

const STEEL: [Rgb; 8] = [
    [5, 9, 23],
    [16, 23, 44],
    [38, 54, 78],
    [74, 94, 124],
    [138, 161, 188],
    [192, 211, 235],
    [235, 246, 255],
    [255; 3],
];
const YELLOW: [Rgb; 8] = [
    [42, 17, 5],
    [81, 37, 8],
    [143, 76, 15],
    [192, 119, 24],
    [232, 164, 50],
    [255, 205, 87],
    [255, 232, 146],
    [255, 252, 219],
];
const PALE_GOLD: [Rgb; 8] = [
    [46, 31, 16],
    [91, 60, 31],
    [135, 93, 48],
    [183, 142, 88],
    [222, 184, 121],
    [245, 216, 167],
    [255, 238, 202],
    [255, 250, 231],
];
const ROSE: [Rgb; 8] = [
    [47, 14, 16],
    [94, 42, 38],
    [143, 67, 61],
    [192, 109, 91],
    [221, 147, 130],
    [244, 177, 157],
    [255, 213, 194],
    [255, 243, 235],
];
const BRONZE: [Rgb; 8] = [
    [31, 23, 16],
    [65, 43, 23],
    [100, 66, 33],
    [143, 96, 44],
    [171, 131, 69],
    [211, 164, 98],
    [232, 207, 146],
    [255, 241, 199],
];
const IRIDESCENT: [Rgb; 10] = [
    [98, 68, 242],
    [61, 143, 251],
    [21, 244, 255],
    [71, 251, 172],
    [243, 249, 136],
    [255, 187, 115],
    [255, 102, 171],
    [238, 85, 251],
    [170, 110, 253],
    [98, 68, 242],
];
const AGED: [Rgb; 5] = [
    [35, 39, 45],
    [93, 69, 55],
    [161, 120, 87],
    [206, 173, 120],
    [247, 222, 171],
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn small_voids_are_bridged_only_for_lighting() {
        let mut ids = vec![1u8; 100];
        for i in [31, 32, 41, 42, 55, 56, 57, 58, 8, 66, 79, 78] {
            ids[i] = 0;
        }
        ids[65] = 2;
        let surface = bridge_pinholes(&ids, 10, 2);
        for i in 0..100 {
            if matches!(i, 31 | 32 | 41 | 42) {
                assert_eq!(ids[i], 0);
                assert_eq!(surface[i], 1);
            } else {
                assert_eq!(surface[i], ids[i]);
            }
        }
        assert!(matches!(bridge_pinholes(&ids, 10, 0), Cow::Borrowed(_)));
    }

    #[test]
    fn height_matches_nearest_outline_with_holes_and_neighbors() {
        for (w, h) in [(1usize, 1usize), (1, 21), (28, 1), (17, 26), (31, 25)] {
            let ids: Vec<_> = (0..w * h)
                .map(|i| {
                    let (x, y) = (i % w, i / w);
                    if (x == 4 && y == 5) || (x + y > 32 && x < 17) {
                        0
                    } else if x > 12 && y > 16 {
                        2
                    } else {
                        1
                    }
                })
                .collect();
            let edges: Vec<_> = (0..w * h)
                .filter(|&i| {
                    i % w == 0
                        || i % w == w - 1
                        || i < w
                        || i + w >= ids.len()
                        || [i - w, i + w, i - 1, i + 1]
                            .iter()
                            .any(|&j| ids[j] != ids[i])
                })
                .collect();
            let height = Height::from_surface(Cow::Borrowed(&ids), w);
            for (i, &id) in ids.iter().enumerate() {
                if id == 0 {
                    continue;
                }
                let d = edges
                    .iter()
                    .filter(|&&j| ids[j] == id)
                    .map(|&j| (i % w).abs_diff(j % w).pow(2) + (i / w).abs_diff(j / w).pow(2))
                    .min()
                    .unwrap();
                assert!((height.at(i) - (d as f32).sqrt() - 0.5).abs() <= 0.06251);
                assert!(height.normal(i, 23.).iter().all(|v| v.is_finite()));
            }
        }
    }

    #[test]
    fn lighting_rejects_bad_options_and_only_allows_gold_alloys() {
        for frame in [
            &[104, 1, 60, 10, 0][..],
            &[0, 0, 101, 10, 0],
            &[1, 0, 15, 101, 0],
            &[0, 0, 1, 1, 7],
            &[30, 1, 5, 8],
        ] {
            assert!(Lighting::read(GOLD, frame).is_err());
        }
        for id in [0, 4, 5, 14, 255] {
            assert!(Lighting::read(id, &[0; 5]).is_err());
        }
        assert!(Lighting::read(CHROME, &[103, 1, 100, 100, 6]).is_err());
        assert!(Lighting::read(GOLD, &[103, 1, 100, 100, 6]).is_ok());
        for angle in 0..360 {
            let [x, y] = direction(angle);
            assert!((x * x + y * y - 1.).abs() < 0.00001);
        }
    }
}
