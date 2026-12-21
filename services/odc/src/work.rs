//! The screening workload. Real computation on generated imagery: the same
//! run and tile always produce the same bytes, on any node.
use sha2::{Digest, Sha256};

const SIDE: usize = 512;
const REDUCED: usize = 128;
pub const TILES: u32 = 120;

/// Edge-filter a 512 x 512 tile, then reduce it to 16 KiB for downlink.
pub fn screen(run: &str, tile: u32) -> Vec<u8> {
    let seed = Sha256::digest(format!("{run}/{tile}"));
    let mut state = u64::from_le_bytes(seed[..8].try_into().unwrap()) | 1;
    let mut image = vec![0i32; SIDE * SIDE];
    for (i, pixel) in image.iter_mut().enumerate() {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        let (x, y) = ((i % SIDE) as i32, (i / SIDE) as i32);
        let terrain = ((x * tile as i32 / 9) ^ (y * 3)) & 127;
        *pixel = terrain + (state & 63) as i32;
    }
    let scale = SIDE / REDUCED;
    let mut out = vec![0u8; REDUCED * REDUCED];
    for (i, value) in out.iter_mut().enumerate() {
        let (left, top) = ((i % REDUCED) * scale, (i / REDUCED) * scale);
        let mut sum = 0;
        for y in top.max(1)..(top + scale).min(SIDE - 1) {
            for x in left.max(1)..(left + scale).min(SIDE - 1) {
                let at = y * SIDE + x;
                let dx = image[at + 1] - image[at - 1];
                let dy = image[at + SIDE] - image[at - SIDE];
                sum += dx.abs() + dy.abs();
            }
        }
        *value = (sum / (scale * scale) as i32).min(255) as u8;
    }
    out
}

pub fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn output_is_reproducible_and_specific_to_its_tile() {
        assert_eq!(screen("r", 7), screen("r", 7));
        assert_ne!(screen("r", 7), screen("r", 8));
        assert_ne!(screen("r", 7), screen("s", 7));
        assert_eq!(screen("r", 7).len(), 16 * 1024);
    }
}
