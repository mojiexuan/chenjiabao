//! 保持旧站评论邮箱的 enc:v1 布局及精确搜索摘要不变。
use aes_gcm::{Aes256Gcm, KeyInit, Nonce, aead::Aead};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, Mac};
use rand::{RngCore, rngs::OsRng};
use sha2::{Digest, Sha256};
use std::sync::LazyLock;

const PREFIX: &str = "enc:v1:";
static SECRET: LazyLock<String> = LazyLock::new(|| {
    std::env::var("NUXT_SESSION_PASSWORD").expect("需要配置 NUXT_SESSION_PASSWORD")
});
static EMAIL_CIPHER: LazyLock<Aes256Gcm> = LazyLock::new(|| cipher(&SECRET));

fn cipher(secret: &str) -> Aes256Gcm {
    Aes256Gcm::new(&Sha256::digest(format!("comment-email:{secret}")))
}

pub(super) fn hmac(secret: &[u8], text: &str) -> [u8; 32] {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(secret).expect("HMAC key");
    mac.update(text.as_bytes());
    mac.finalize().into_bytes().into()
}

pub(super) fn digest(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}

pub(super) fn ip_hash(client: &str, secret: &str) -> String {
    digest(&format!("{client}{secret}"))
}

pub(super) fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0u8; N];
    OsRng.fill_bytes(&mut bytes);
    bytes
}

pub fn email_hash(email: &str) -> String {
    hex::encode(hmac(SECRET.as_bytes(), &email.trim().to_lowercase()))
}

pub fn encrypt_email(email: &str) -> String {
    if email.is_empty() {
        return String::new();
    }
    let iv = random::<12>();
    let sealed = EMAIL_CIPHER
        .encrypt(Nonce::from_slice(&iv), email.as_bytes())
        .expect("AES-GCM email size is bounded");
    format!(
        "{PREFIX}{}",
        URL_SAFE_NO_PAD.encode([iv.as_slice(), &sealed].concat())
    )
}

fn open(cipher: &Aes256Gcm, value: &str) -> Option<String> {
    let raw = URL_SAFE_NO_PAD.decode(value).ok()?;
    if raw.len() < 28 {
        return None;
    }
    let (iv, data) = raw.split_at(12);
    let text = cipher.decrypt(Nonce::from_slice(iv), data).ok()?;
    String::from_utf8(text).ok()
}

pub fn decrypt_email(email: &str) -> String {
    match email.strip_prefix(PREFIX) {
        Some(data) => open(&EMAIL_CIPHER, data).unwrap_or_else(|| "[无法解密]".to_owned()),
        None => email.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_legacy_node_gcm_record() {
        let secret = "synthetic-test-key-NOT-REAL-000000000";
        let data = "AQEBAQEBAQEBAQEBMar_gddzqbM7ZwGzKZVB9YN4yTUrTuc68P8T2bW6hC6O";
        assert_eq!(
            open(&cipher(secret), data).as_deref(),
            Some("alice@example.org")
        );
        assert!(open(&cipher("other"), data).is_none());
        assert!(open(&cipher(secret), "AAAA").is_none());
        assert_eq!(
            hex::encode(hmac(secret.as_bytes(), "alice@example.org")),
            "730a33206cead80d3f58ac9e50a7dc7f273cc5e50aa1faa109bd23dcfa8c140d"
        );
    }
}
