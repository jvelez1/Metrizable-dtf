//! Simulated print finishes. Positions are evaluated at pixel centers. Texture
//! pitches are in mm, while the broad reflections follow the selected bounds.
//! Use the same arithmetic on the CPU and wasm (no platform trigonometry).
use super::{noise, smooth};

pub const LAST: u8 = 13;
pub(super) const LIQUID: u32 = 7;
pub(super) const HOLO: u32 = 8;
pub(super) const GLITTER: u32 = 9;
pub(super) const PUFF: u32 = 10;
pub(super) const NEON: u32 = 11;
pub const CRACKED: u32 = 12;
pub(super) const EMBROIDERY: u32 = 13;

type Rgb = [u8; 3];
#[derive(Clone, Copy, Default)]
pub struct Options {
    pub scale: f32,
    pub(super) tint: Option<Rgb>,
}

#[derive(Clone, Copy)]
pub struct Point {
    pub index: usize,
    pub xy: [usize; 2],
    pub size: [usize; 2],
    pub mm: f32,
    pub source: Rgb,
}

pub fn needs_edges(id: u32) -> bool {
    matches!(id, LIQUID | HOLO | PUFF | NEON | EMBROIDERY)
}

// Two-pass 3-4 chamfer metric. Distances are to the nearest different
// winning layer, including the frame outside the canvas and internal holes.
// One extra u16 per pixel regardless of layer count, after the alpha pass.
pub struct Edges<'a> {
    ids: &'a [u8],
    field: Vec<u16>,
    width: usize,
}

impl<'a> Edges<'a> {
    pub fn new(ids: &'a [u8], w: usize) -> Self {
        let mut field = vec![0u16; ids.len()];
        for reverse in [false, true] {
            for j in 0..ids.len() {
                let i = if reverse { ids.len() - 1 - j } else { j };
                let id = ids[i];
                if id == 0 {
                    continue;
                }
                let x = j % w;
                let sample = |delta: usize, cost: u16| {
                    let k = if reverse { i + delta } else { i - delta };
                    if ids[k] == id {
                        field[k].saturating_add(cost)
                    } else {
                        cost
                    }
                };
                let mut d = if reverse { field[i] } else { u16::MAX };
                if x == 0 || j < w {
                    d = 3;
                } else {
                    d = d.min(sample(1, 3)).min(sample(w, 3)).min(sample(w + 1, 4));
                    if x + 1 < w {
                        d = d.min(sample(w - 1, 4));
                    }
                }
                field[i] = d;
            }
        }
        Self {
            ids,
            field,
            width: w,
        }
    }

    fn distance(&self, i: usize) -> f32 {
        self.field[i] as f32 / 3. - 0.5
    }
    // Average each side of the finite difference over three parallel
    // samples. This avoids reflecting every staircase on an antialiased edge.
    fn normal(&self, i: usize, radius: f32) -> (f32, f32) {
        let w = self.width as isize;
        let x = i as isize % w;
        let r = (radius * 0.24).round().clamp(1., 96.) as isize;
        let s = (r / 2).max(1);
        let at = |dx: isize, dy: isize| {
            let j = (i as isize + dy * w + dx) as usize;
            if (0..w).contains(&(x + dx)) && self.ids.get(j) == Some(&self.ids[i]) {
                self.distance(j)
            } else {
                0.
            }
        };
        let column = |dx| at(dx, -s) + at(dx, 0) * 2. + at(dx, s);
        let row = |dy| at(-s, dy) + at(0, dy) * 2. + at(s, dy);
        let denom = 8. * r as f32;
        ((column(r) - column(-r)) / denom, (row(r) - row(-r)) / denom)
    }
}

pub(super) fn grain(x: f32, y: f32, seed: u32) -> f32 {
    noise(x as f64, y as f64, seed)
}

pub(super) fn hash(x: i32, y: i32) -> u32 {
    let a = (x as u32).wrapping_mul(0x9e3779b1) ^ (y as u32).wrapping_mul(0x85ebca77);
    let b = (a ^ (a >> 16)).wrapping_mul(0x7feb352d);
    let c = (b ^ (b >> 15)).wrapping_mul(0x846ca68b);
    c ^ (c >> 16)
}

pub(super) fn wave(t: f32) -> f32 {
    smooth(1. - 2. * ((t - t.floor()) - 0.5).abs())
}
pub(super) fn band(t: f32, center: f32, width: f32) -> f32 {
    smooth(1. - (t - center).abs() / width)
}
pub(super) fn shade(rgb: Rgb, gain: f32, offset: f32) -> Rgb {
    rgb.map(|c| (c as f32 * gain + offset).round() as u8)
}
pub(super) fn mix(a: Rgb, b: Rgb, t: f32) -> Rgb {
    std::array::from_fn(|c| (a[c] as f32 + (b[c] as f32 - a[c] as f32) * t).round() as u8)
}
pub(super) fn palette<const N: usize>(colors: &[Rgb; N], t: f32) -> Rgb {
    let f = t.clamp(0., 1.) * (N - 1) as f32;
    let i = (f as usize).min(N - 2);
    mix(colors[i], colors[i + 1], f - i as f32)
}

pub(super) struct Cell {
    pub(super) gap: f32,
    pub(super) seed: u32,
    pub(super) dx: f32,
    pub(super) dy: f32,
}

// A stratified feature point per tile. The gap between nearest distances
// approaches zero along a shared facet, useful both for foil and fissures.
pub(super) fn cell(x: f32, y: f32) -> Cell {
    let (a, b) = (x.floor() as i32, y.floor() as i32);
    let (mut closest, mut second) = (f32::MAX, f32::MAX);
    let mut result = Cell {
        gap: 0.,
        seed: 0,
        dx: 0.,
        dy: 0.,
    };
    for j in b - 1..=b + 1 {
        for i in a - 1..=a + 1 {
            let h = hash(i, j);
            let dx = x - (i as f32 + 0.16 + (h & 255) as f32 * (0.68 / 255.));
            let dy = y - (j as f32 + 0.16 + ((h >> 8) & 255) as f32 * (0.68 / 255.));
            let d = dx * dx + dy * dy;
            if d < closest {
                second = closest;
                closest = d;
                result.seed = h;
                result.dx = dx;
                result.dy = dy;
            } else {
                second = second.min(d);
            }
        }
    }
    result.gap = second.sqrt() - closest.sqrt();
    result
}

pub fn fracture(x: f32, y: f32, unit: f32) -> f32 {
    // Warp a coarse fracture network with ragged edges, then grow hairline
    // branches only in patches. Never paint the garment color into the file.
    let a = x * 0.16;
    let b = y * 0.22;
    let jag = grain(x * 2.9, y * 2.9, 14) - 0.5;
    let u = a + 0.37 * grain(a * 2.4, b * 2.4, 22) + 0.067 * jag;
    let v = b + 0.34 * grain(a * 2.9, b * 2.9, 73) - 0.055 * jag;
    let main = cell(u, v).gap;
    let stress = grain(a * 1.6, b * 1.6, 18);
    let thickness = (0.022 + 0.095 * stress + 0.057 * jag).max(0.004);
    let aa = (unit * 0.19).clamp(0.003, 0.07);
    let crack = smooth(0.5 + (thickness - main) / (2. * aa));
    if stress < 0.42 || crack >= 1. {
        return crack;
    }
    let fine = cell(u * 2.6 + 7., v * 2.4).gap;
    crack.max(smooth((stress - 0.42) * 5.) * smooth(0.5 + (0.055 + 0.07 * jag - fine) / (3. * aa)))
}

fn glitter(x: f32, y: f32, unit: f32, tint: Rgb) -> Rgb {
    // Two sizes of cut flakes, a darker seam, and rare four-point glints.
    let c = cell(x / 0.61, y / 0.61);
    let light = (c.seed >> 16) as f32 / 65535.;
    let micro = grain(x * 6.4, y * 6.4, 71);
    let angle = if c.seed & 1 == 0 { c.dx } else { c.dy };
    let seam = 0.58 + 0.42 * smooth(c.gap * 7.);
    let value = (0.23 + light * 0.98 + micro * 0.48 + angle * 0.27) * seam;
    let flash = smooth((light - 0.74) * 4.) * 0.8 + smooth((micro - 0.8) * 5.) * 0.32;
    let big = cell(x / 3.3, y / 3.3);
    let rays = if big.seed >> 28 >= 12 {
        let (u, v) = (big.dx.abs(), big.dy.abs());
        let line = (unit / 5.).clamp(0.018, 0.06);
        smooth(1. - u.min(v) / line) * smooth(1. - u.max(v) / 0.38)
            + smooth(1. - (u * u + v * v) / 0.012)
    } else {
        0.
    };
    mix(
        shade(tint, value, 0.),
        [255, 255, 255],
        (flash + rays).min(1.),
    )
}

fn thread(x: f32, y: f32, unit: f32, edge: f32, tint: Rgb) -> Rgb {
    // Stagger the stitch ends. A tight perimeter of darker binding thread
    // separates the satin fill from the edge, with a bright twist on each run.
    let u = (x * 0.8 - y * 0.6) / 0.51;
    let v = (y * 0.8 + x * 0.6) / 3.8;
    let row = u.floor() as i32;
    let shift = (hash(row, 17) & 255) as f32 / 256.;
    let along = v + 0.5 * (row & 1) as f32 + 0.25 * shift;
    let rib = wave(u + 0.025 * wave(along * 4.));
    let end = smooth(wave(along) * 6.);
    let twist = wave(u * 1.6 + v * 13.);
    let coverage = (1. - smooth((unit - 0.18) / 0.42)).max(0.18);
    let shine = (0.25 + 0.75 * wave(along + 0.12)) * rib;
    let stitch = 0.53 + 0.32 * rib + 0.16 * end + 0.1 * twist + 0.11 * shift;
    let body = shade(
        tint,
        0.8 + coverage * (stitch - 0.94),
        63. * shine + 8. * twist,
    );
    let hem = shade(
        tint,
        0.38 + 0.44 * wave(edge * 1.38),
        46. * wave((x + y) * 2.1),
    );
    mix(hem, body, smooth((edge - 0.75) / 0.31))
}

// Polished steel reflects long strips of light above a dark horizon. The
// height gradient bends the environment around the outline, even in holes.
fn chrome(u: f32, v: f32, depth: f32, nx: f32, ny: f32, scale: f32) -> Rgb {
    const STEEL: [Rgb; 12] = [
        [16, 21, 44],
        [70, 92, 136],
        [180, 212, 247],
        [254, 255, 255],
        [115, 147, 192],
        [231, 248, 255],
        [31, 39, 70],
        [6, 9, 24],
        [80, 109, 153],
        [238, 251, 255],
        [142, 166, 205],
        [25, 33, 67],
    ];
    let curve = 1. - smooth(depth);
    let a = u + 0.21 * nx * curve;
    let b = v + 0.21 * ny * curve;
    let ripple = 0.17 * wave(1.43 * a + 0.87 * b) + 0.066 * wave(2.4 * b - 0.9 * a);
    let t = (b * 0.82 + a * 0.14 + ripple - 0.11) / scale + 0.15 * curve;
    let reflected = wave(t * 0.64 + 0.09);
    let color = palette(&STEEL, reflected);
    let specular = band(reflected, 0.46, 0.035) + 0.72 * band(depth, 0.115, 0.078);
    let rim = 0.32 * band(depth, 0.28, 0.16);
    shade(color, 1. - rim, 90. * specular + 20. * curve * (nx + ny))
}

fn holographic(u: f32, v: f32, depth: f32, xy: [f32; 2], scale: f32) -> Rgb {
    const FOIL: [Rgb; 9] = [
        [116, 97, 245],
        [96, 191, 255],
        [95, 255, 229],
        [211, 253, 141],
        [255, 213, 122],
        [255, 145, 185],
        [233, 141, 255],
        [169, 147, 255],
        [116, 97, 245],
    ];
    let fold = 0.22 * wave(v * 0.94 + u * 1.13) + 0.14 * wave(u * 1.76 - v * 0.37);
    let phase = (u * 1.34 - v * 0.63 + fold) / scale + 0.29 * (1. - smooth(depth));
    let light = wave((v * 1.8 + u * 0.7 + fold) * 1.3);
    let grain = grain(xy[0] * 2.3, xy[1] * 2.3, 311);
    let shine =
        0.045 + 0.4 * light + 0.5 * band(light, 0.86, 0.13) + 0.38 * band(depth, 0.28, 0.22);
    shade(
        mix(
            palette(&FOIL, phase - phase.floor()),
            [255, 255, 255],
            shine.min(1.),
        ),
        0.79 + 0.18 * light + 0.045 * grain,
        0.,
    )
}

impl Options {
    // Studio and Classic 7–13 carry scale percent, tint flag, then sRGB.
    // Classic 0–6 and hidden layers carry no material settings.
    pub fn read(effect: u8, bytes: &[u8]) -> Result<Self, u32> {
        let [scale, custom, r, g, b] = *bytes else {
            return Err(1);
        };
        let tint = match custom {
            0 if [r, g, b] == [0; 3] => None,
            1 if matches!(effect as u32, GLITTER | PUFF | NEON | EMBROIDERY) => Some([r, g, b]),
            _ => return Err(1),
        };
        if !(25..=200).contains(&scale) {
            return Err(1);
        }
        Ok(Self {
            scale: scale as f32 * 0.01,
            tint,
        })
    }

    pub fn color(&self, effect: u32, p: Point, edges: Option<&Edges>) -> Rgb {
        let [w, h] = p.size;
        let [x, y] = p.xy.map(|z| z as f32 + 0.5);
        let unit = p.mm / self.scale;
        let (sx, sy) = (x * unit, y * unit);
        let u = x / w as f32;
        let v = y / h as f32;
        let tone = (0.2126 * p.source[0] as f32
            + 0.7152 * p.source[1] as f32
            + 0.0722 * p.source[2] as f32)
            / 255.;
        let tint = self.tint.unwrap_or(p.source);
        if effect == GLITTER {
            return shade(
                glitter(sx, sy, unit, self.tint.unwrap_or([245, 168, 59])),
                0.85 + 0.19 * tone,
                0.,
            );
        }
        let Some(edges) = edges else { return p.source };
        let d = edges.distance(p.index);
        let short = w.min(h) as f32;
        let radius = (short
            * match effect {
                LIQUID => 0.125,
                NEON => 0.106,
                PUFF => 0.086,
                _ => 0.042,
            }
            * self.scale)
            .max(1.5);
        let z = d / radius;
        let (nx, ny) = if matches!(effect, LIQUID | PUFF) && z < 1. {
            edges.normal(p.index, radius)
        } else {
            (0., 0.)
        };
        match effect {
            LIQUID => shade(chrome(u, v, z, nx, ny, self.scale), 0.84 + 0.18 * tone, 0.),
            HOLO => shade(
                holographic(u, v, z, [sx, sy], self.scale),
                0.68 + 0.32 * tone,
                0.,
            ),
            PUFF => {
                let bevel = 1. - smooth(z);
                let key = (nx * 0.55 + ny * 0.84) * bevel;
                let pore = grain(sx * 3.1, sy * 3.1, 79) - 0.5;
                let body = 0.89 + 0.07 * (1. - v) - 0.33 * bevel + 0.31 * key;
                let specular = band(z, 0.44, 0.46) * (0.35 + 0.65 * (nx + ny).max(0.));
                shade(tint, body, 15. + 60. * specular + 24. * key + 15. * pore)
            }
            NEON => {
                // Inward glow only. No expansion into knockout, transparent
                // pixels or neighboring objects, even at full strength.
                let tube = self.tint.unwrap_or([17, 240, 255]);
                let rim = (0.19 * radius).max(0.65);
                let distance = (d - rim).abs();
                let core = smooth(1. - distance / (radius * 0.105).max(1.1));
                let glow = 1. / (1. + distance * 5.6 / radius);
                let glass = shade(
                    tube,
                    (0.045 + 1.6 * glow) * (0.72 + 0.28 * tone),
                    4. + 22. * glow,
                );
                mix(glass, [255, 255, 255], core * 0.98)
            }
            EMBROIDERY => thread(sx, sy, unit, d * unit, tint),
            _ => p.source,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn relief_follows_edges_holes_and_other_layers() {
        let mut ids = vec![1; 81];
        assert_eq!(Edges::new(&ids, 9).distance(40), 4.5);
        ids[40] = 0;
        ids[47] = 2;
        let edge = Edges::new(&ids, 9);
        assert_eq!(edge.distance(4), 0.5);
        assert_eq!(edge.distance(41), 0.5);
        assert_eq!(edge.distance(46), 0.5);
        assert_eq!(edge.distance(47), 0.5);
        assert_eq!(edge.distance(42), 1.5);
        assert!(edge.normal(41, 1.).0 > 0.);
        assert!(edge.normal(39, 1.).0 < 0.);
        for w in [1, 81] {
            let field = Edges::new(&ids, w);
            for i in [0, 1, 79, 80] {
                assert_eq!(field.distance(i), 0.5);
                assert!(field.normal(i, 1000.).0.is_finite())
            }
        }
    }

    #[test]
    fn rejects_bad_material_parameters_and_opcodes() {
        let pixel = [121, 45, 36, 255];
        let parse = |op, params: &[u8]| {
            let bytes = [
                &[op, 100, 0, 1][..],
                params,
                &[0, 0, 100, 0, 0, 0, 0, 0, 0, 0],
            ]
            .concat();
            crate::studio::build(&bytes, 0, &[], &pixel, 1)
        };
        for op in 7..=LAST {
            assert!(parse(op, &[100, 0, 0, 0, 0]).is_ok());
            for b in [
                &[0, 0, 0, 0, 0][..],
                &[201, 0, 0, 0, 0],
                &[100, 0, 0, 0, 1],
                &[100, 2, 0, 0, 0],
                &[100, 0],
            ] {
                assert!(parse(op, b).is_err());
            }
        }
        assert!(parse(LAST + 1, &[100, 0, 0, 0, 0]).is_err());
        assert!(parse(LIQUID as u8, &[100, 1, 55, 55, 55]).is_err());
        assert!(parse(NEON as u8, &[100, 1, 55, 55, 55]).is_ok());
    }
}
