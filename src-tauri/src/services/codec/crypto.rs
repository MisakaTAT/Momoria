use super::CodecError;
use aes::Aes256 as RustCryptoAes256;
use aes::cipher::{BlockDecrypt, KeyInit, generic_array::GenericArray};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use sha1::{Digest, Sha1};

#[cfg(test)]
use aes::cipher::BlockEncrypt;

pub const JPEG_EOI: [u8; 2] = [0xFF, 0xD9];
const KEY_SUFFIX: &[u8; 12] = b"_PAPER_GAMES";

pub const CAMERA_KEY: [u8; 32] = [
    0xb5, 0xb1, 0x5b, 0x2f, 0xe3, 0x9d, 0x90, 0xf0, 0x6f, 0x62, 0x45, 0xc6, 0xad, 0x8c, 0x2c, 0x9b, 0xec, 0xe3, 0xb7,
    0xf4, 0x5f, 0x50, 0x41, 0x50, 0x45, 0x52, 0x5f, 0x47, 0x41, 0x4d, 0x45, 0x53,
];

pub struct Aes256(RustCryptoAes256);

impl Aes256 {
    pub fn new(key: &[u8; 32]) -> Self {
        Self(RustCryptoAes256::new(GenericArray::from_slice(key)))
    }

    #[cfg(test)]
    pub fn encrypt_block(&self, block: &mut [u8; 16]) {
        self.0.encrypt_block(GenericArray::from_mut_slice(block));
    }

    #[cfg(test)]
    pub fn decrypt_block(&self, block: &mut [u8; 16]) {
        self.0.decrypt_block(GenericArray::from_mut_slice(block));
    }

    #[cfg(test)]
    pub fn encrypt_ecb_zero_padded(&self, plain: &[u8]) -> Vec<u8> {
        let padded_len = if plain.is_empty() { 16 } else { (plain.len() + 15) & !15 };
        let mut buf = vec![0u8; padded_len];
        buf[..plain.len()].copy_from_slice(plain);
        for chunk in buf.chunks_exact_mut(16) {
            self.0.encrypt_block(GenericArray::from_mut_slice(chunk));
        }
        buf
    }

    pub fn decrypt_ecb(&self, cipher: &[u8]) -> Result<Vec<u8>, CodecError> {
        if cipher.is_empty() || !cipher.len().is_multiple_of(16) {
            return Err(CodecError::NotBlockAligned);
        }
        let mut buf = cipher.to_vec();
        for chunk in buf.chunks_exact_mut(16) {
            self.0.decrypt_block(GenericArray::from_mut_slice(chunk));
        }
        Ok(buf)
    }
}

pub fn sha1(data: &[u8]) -> [u8; 20] {
    Sha1::digest(data).into()
}

#[cfg(test)]
pub fn b64_encode(data: &[u8]) -> String {
    BASE64.encode(data)
}

pub fn b64_decode(input: &[u8]) -> Result<Vec<u8>, CodecError> {
    let clean: Vec<u8> = input.iter().copied().filter(|b| !b.is_ascii_whitespace()).collect();
    BASE64.decode(clean).map_err(|_| CodecError::Base64)
}

pub fn uid_key(uid: &str) -> [u8; 32] {
    let mut utf16le = Vec::with_capacity(uid.len() * 2);
    for unit in uid.encode_utf16() {
        utf16le.extend_from_slice(&unit.to_le_bytes());
    }
    let digest = sha1(&utf16le);
    let mut key = [0u8; 32];
    key[..20].copy_from_slice(&digest);
    key[20..].copy_from_slice(KEY_SUFFIX);
    key
}

fn has_unexpected_control_chars(s: &str) -> bool {
    s.bytes()
        .any(|b| (b < 0x20 && !matches!(b, b'\t' | b'\n' | b'\r')) || b == 0x7F)
}

pub fn decrypt_camera_cipher(cipher_b64: &str) -> Result<String, CodecError> {
    let ct = b64_decode(cipher_b64.trim().as_bytes())?;
    let mut pt = Aes256::new(&CAMERA_KEY).decrypt_ecb(&ct)?;
    while pt.last() == Some(&0) {
        pt.pop();
    }
    let text = String::from_utf8(pt).map_err(|_| CodecError::WrongKey)?;
    let trimmed = text.trim();
    if trimmed.is_empty() || has_unexpected_control_chars(trimmed) {
        return Err(CodecError::WrongKey);
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
pub fn encrypt_camera_plain(plain: &str) -> String {
    let ct = Aes256::new(&CAMERA_KEY).encrypt_ecb_zero_padded(plain.as_bytes());
    b64_encode(&ct)
}

fn try_decode_aligned_b64(slice: &[u8]) -> Option<Vec<u8>> {
    if slice.is_empty() {
        return None;
    }
    let ct = b64_decode(slice).ok()?;
    if ct.is_empty() || !ct.len().is_multiple_of(16) {
        return None;
    }
    Some(ct)
}

pub fn extract_jpeg_ciphertext_candidates(file: &[u8]) -> Vec<Vec<u8>> {
    if file.len() < 4 {
        return Vec::new();
    }

    let mut candidates = Vec::new();
    let mut right = file.len();
    let mut prev_eoi: Option<usize> = None;
    let mut last_eoi: Option<usize> = None;

    // 策略 1（主路径）：提取位于两个 JPEG EOI 标记（FF D9 ... FF D9）之间的 Base64 密文，
    // 从右向左扫描以跳过内嵌 EXIF 缩略图的 EOI 标记。
    while let Some(pos) = file[..right].windows(2).rposition(|w| w == JPEG_EOI) {
        if last_eoi.is_none() {
            last_eoi = Some(pos);
        }
        if let Some(end) = prev_eoi
            && let Some(ct) = try_decode_aligned_b64(&file[pos + 2..end])
            && !candidates.contains(&ct)
        {
            candidates.push(ct);
        }
        prev_eoi = Some(pos);
        if pos == 0 {
            break;
        }
        right = pos;
    }

    // 策略 2（回退路径）：提取最后一个 EOI 标记之后直到文件末尾（EOF）的 Base64 密文，
    // 兼容后续游戏版本可能去掉末尾冗余 FF D9 标记的情况。
    if let Some(last) = last_eoi {
        let tail = &file[last + 2..];
        let trimmed_tail = match tail.iter().rposition(|&b| b != 0) {
            Some(idx) => &tail[..=idx],
            None => &[],
        };
        if let Some(ct) = try_decode_aligned_b64(trimmed_tail)
            && !candidates.contains(&ct)
        {
            candidates.push(ct);
        }
    }

    candidates
}

pub fn extract_jpeg_ciphertext(file: &[u8]) -> Result<Vec<u8>, CodecError> {
    extract_jpeg_ciphertext_candidates(file)
        .into_iter()
        .next()
        .ok_or(CodecError::NoPayload)
}

pub fn decrypt_jpeg_ciphertext(ciphertext: &[u8], key: &[u8; 32]) -> Result<String, CodecError> {
    let mut pt = Aes256::new(key).decrypt_ecb(ciphertext)?;
    while pt.last() == Some(&0) {
        pt.pop();
    }
    let text = String::from_utf8(pt).map_err(|_| CodecError::WrongKey)?;
    let trimmed = text.trim();
    if trimmed.is_empty()
        || (!trimmed.starts_with('{') && !trimmed.starts_with('['))
        || has_unexpected_control_chars(trimmed)
    {
        return Err(CodecError::WrongKey);
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex_decode(s: &str) -> Vec<u8> {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect()
    }

    fn hex_encode(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    #[test]
    fn fips197_aes256_vector() {
        let key: [u8; 32] = hex_decode("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")
            .try_into()
            .unwrap();
        let mut block: [u8; 16] = hex_decode("00112233445566778899aabbccddeeff").try_into().unwrap();
        let orig = block;
        let aes = Aes256::new(&key);
        aes.encrypt_block(&mut block);
        assert_eq!(hex_encode(&block), "8ea2b7ca516745bfeafc49904b496089");
        aes.decrypt_block(&mut block);
        assert_eq!(block, orig);
    }

    #[test]
    fn rfc3174_sha1_vectors() {
        assert_eq!(hex_encode(&sha1(b"abc")), "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert_eq!(hex_encode(&sha1(b"")), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
    }

    #[test]
    fn rfc4648_base64_vectors() {
        for (plain, enc) in [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="),
            ("foobar", "Zm9vYmFy"),
        ] {
            assert_eq!(b64_encode(plain.as_bytes()), enc);
            assert_eq!(b64_decode(enc.as_bytes()).unwrap(), plain.as_bytes());
        }
    }

    #[test]
    fn uid_key_derivation() {
        assert_eq!(
            hex_encode(&uid_key("1")),
            "e91fe173f59b063d620a934ce1a010f2b114c1f35f50415045525f47414d4553"
        );
        assert_eq!(
            hex_encode(&uid_key("100000001")),
            "9f6c4a9c0a410d909b254851281ebc90eea5311e5f50415045525f47414d4553"
        );
    }

    #[test]
    fn jpeg_extraction_skips_exif_thumbnail_eoi_and_validates_key() {
        let uid = "100000001";
        let plain = r#"{"SocialPhoto":{"WeatherType":0}}"#;
        let ct = Aes256::new(&uid_key(uid)).encrypt_ecb_zero_padded(plain.as_bytes());

        let mut file = Vec::new();
        file.extend_from_slice(b"\xFF\xD8\xFF\xE1thumb\xFF\xD9main-image-bytes\xFF\xD9");
        file.extend_from_slice(b64_encode(&ct).as_bytes());
        file.extend_from_slice(b"\xFF\xD9trailing-hash");

        let extracted = extract_jpeg_ciphertext(&file).unwrap();
        assert_eq!(decrypt_jpeg_ciphertext(&extracted, &uid_key(uid)).unwrap(), plain);
        assert_eq!(
            decrypt_jpeg_ciphertext(&extracted, &uid_key("999999999")),
            Err(CodecError::WrongKey)
        );
    }

    #[test]
    fn jpeg_extraction_supports_eof_fallback_and_prioritizes_eoi_bounded_payload() {
        let uid = "100000001";
        let plain = r#"{"SocialPhoto":{"WeatherType":2}}"#;
        let ct = Aes256::new(&uid_key(uid)).encrypt_ecb_zero_padded(plain.as_bytes());
        let b64 = b64_encode(&ct);

        // 场景 A：密文后没有末尾 FF D9 标记（密文直接延续到 EOF）
        let mut eof_only = b"\xFF\xD8main-image\xFF\xD9".to_vec();
        eof_only.extend_from_slice(b64.as_bytes());
        let extracted = extract_jpeg_ciphertext(&eof_only).unwrap();
        assert_eq!(decrypt_jpeg_ciphertext(&extracted, &uid_key(uid)).unwrap(), plain);

        // 场景 B：双 EOI 后附带 64 位十六进制哈希（该哈希本身恰好也是合法且 16 字节对齐的 Base64）
        let mut with_hex_hash = b"\xFF\xD8main-image\xFF\xD9".to_vec();
        with_hex_hash.extend_from_slice(b64.as_bytes());
        with_hex_hash.extend_from_slice(b"\xFF\xD9");
        with_hex_hash.extend_from_slice(b"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
        let candidates = extract_jpeg_ciphertext_candidates(&with_hex_hash);
        assert!(candidates.len() >= 2);
        // 优先候选必须是双 EOI 夹带的真实密文，而不是末尾的十六进制哈希
        assert_eq!(decrypt_jpeg_ciphertext(&candidates[0], &uid_key(uid)).unwrap(), plain);
    }
}
