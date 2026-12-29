//! Pictures as plain RGBA: shrinking, stacking, comparing, PNG. No Windows calls.

#[derive(Clone)]
pub struct Picture {
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
}

impl Picture {
    pub fn blank(width: usize, height: usize) -> Self {
        Self { width, height, rgba: vec![0; width * height * 4] }
    }

    /// Puts `other` on top, cut to this picture's edges.
    pub fn stack(&mut self, other: &Picture, left: i32, top: i32) {
        for row in 0..other.height {
            let y = top + row as i32;
            if y < 0 || y as usize >= self.height {
                continue;
            }
            let from_x = (-left).max(0) as usize;
            let to_x = other.width.min((self.width as i32 - left).max(0) as usize);
            if from_x >= to_x {
                return;
            }
            let source = (row * other.width + from_x) * 4..(row * other.width + to_x) * 4;
            let start = (y as usize * self.width + (left + from_x as i32) as usize) * 4;
            self.rgba[start..start + source.len()].copy_from_slice(&other.rgba[source]);
        }
    }

    /// Averages, so small text stays readable. Never enlarges.
    pub fn shrink(&self, longest: usize) -> Picture {
        let edge = self.width.max(self.height);
        if edge <= longest || longest == 0 {
            return self.clone();
        }
        let width = (self.width * longest / edge).max(1);
        let height = (self.height * longest / edge).max(1);
        let mut out = Picture::blank(width, height);
        for y in 0..height {
            let (y0, y1) = (y * self.height / height, ((y + 1) * self.height).div_ceil(height));
            for x in 0..width {
                let (x0, x1) = (x * self.width / width, ((x + 1) * self.width).div_ceil(width));
                let mut sum = [0u32; 4];
                for sy in y0..y1 {
                    for px in self.rgba[(sy * self.width + x0) * 4..(sy * self.width + x1) * 4].as_chunks::<4>().0.iter() {
                        for (total, value) in sum.iter_mut().zip(px) {
                            *total += u32::from(*value);
                        }
                    }
                }
                let count = ((y1 - y0) * (x1 - x0)) as u32;
                for (i, total) in sum.iter().enumerate() {
                    out.rgba[(y * width + x) * 4 + i] = (total / count) as u8;
                }
            }
        }
        out
    }

    /// Whether the square around a point looks different now. A blinking cursor or a hover shade is not a change.
    pub fn changed_near(&self, now: &Picture, x: usize, y: usize) -> bool {
        if self.width != now.width || self.height != now.height {
            return true;
        }
        const REACH: usize = 24;
        let (mut different, mut total) = (0usize, 0usize);
        for py in y.saturating_sub(REACH)..(y + REACH).min(self.height) {
            for px in x.saturating_sub(REACH)..(x + REACH).min(self.width) {
                let i = (py * self.width + px) * 4;
                total += 1;
                if (0..3).any(|c| self.rgba[i + c].abs_diff(now.rgba[i + c]) > 48) {
                    different += 1;
                }
            }
        }
        different * 100 > total * 8
    }

    pub fn png(&self) -> Result<Vec<u8>, String> {
        let mut out = Vec::new();
        let mut encoder = png::Encoder::new(&mut out, self.width as u32, self.height as u32);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let rgb: Vec<u8> = self.rgba.as_chunks::<4>().0.iter().flat_map(|p| [p[0], p[1], p[2]]).collect();
        encoder.write_header().and_then(|mut w| w.write_image_data(&rgb)).map_err(|e| e.to_string())?;
        Ok(out)
    }
}

/// A picture point to a screen point, at the middle of the screen pixels that picture pixel stands for.
pub fn to_screen(at: (f64, f64), picture: (usize, usize), window: (i32, i32, i32, i32)) -> (i32, i32) {
    let (left, top, width, height) = window;
    let place = |v: f64, size: usize, start: i32, length: i32| {
        start + (((v + 0.5) * f64::from(length) / size as f64) as i32).clamp(0, (length - 1).max(0))
    };
    (place(at.0, picture.0, left, width), place(at.1, picture.1, top, height))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn filled(width: usize, height: usize, value: u8) -> Picture {
        Picture { width, height, rgba: vec![value; width * height * 4] }
    }

    #[test]
    fn shrinks_by_averaging_and_never_enlarges() {
        let mut p = filled(4, 2, 0);
        p.rgba[0..4].copy_from_slice(&[200; 4]);
        let small = p.shrink(2);
        assert_eq!((small.width, small.height), (2, 1));
        assert_eq!(small.rgba[0], 50);
        assert_eq!(p.shrink(100).width, 4);
    }

    #[test]
    fn stacks_a_menu_that_hangs_over_the_edge() {
        let mut p = filled(4, 4, 1);
        p.stack(&filled(3, 3, 9), 2, -1);
        assert_eq!(p.rgba[2 * 4], 9);
        assert_eq!(p.rgba[4], 1);
        assert_eq!(p.rgba[(2 * 4 + 2) * 4], 1);
        p.stack(&filled(2, 2, 7), 40, 40);
        p.stack(&filled(2, 2, 7), -40, 0);
        assert!(!p.rgba.contains(&7));
    }

    #[test]
    fn sees_a_new_button_but_not_a_cursor() {
        let before = filled(200, 200, 30);
        let mut cursor = before.clone();
        for y in 90..110 {
            cursor.rgba[(y * 200 + 100) * 4] = 255;
        }
        assert!(!before.changed_near(&cursor, 100, 100));
        let mut dialog = before.clone();
        dialog.stack(&filled(30, 30, 250), 90, 90);
        assert!(before.changed_near(&dialog, 100, 100));
        assert!(!before.changed_near(&dialog, 20, 20));
        assert!(before.changed_near(&filled(201, 200, 30), 0, 0));
    }

    #[test]
    fn maps_points_on_scaled_and_second_screens() {
        assert_eq!(to_screen((0.0, 0.0), (100, 100), (-1920, 50, 100, 100)), (-1920, 50));
        assert_eq!(to_screen((99.0, 99.0), (100, 100), (0, 0, 150, 150)), (149, 149));
        assert_eq!(to_screen((640.0, 400.0), (1280, 800), (10, 10, 2560, 1600)), (1291, 811));
    }
}
