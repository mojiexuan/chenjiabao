//! Fixed-size Ed25519 envelope in the ZIP end comment. The signed message
//! includes every byte of the original, comment-free archive, in order.
use super::{Error, MAX_PACKAGE_BYTES, Result};
use ring::signature::{ED25519, UnparsedPublicKey};
use std::{borrow::Cow, env};

const PREFIX: &[u8] = b"mjx-ed25519-v1:";
const DOMAIN: &[u8] = b"chenjiabao/plugin/v1\0";
const LEN: usize = PREFIX.len() + 128;

pub(super) fn required() -> bool {
    !matches!(
        env::var("CMS_REQUIRE_SIGNED_PLUGINS")
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase()
            .as_str(),
        "" | "0" | "false" | "off"
    )
}

pub(super) fn verify(raw: &[u8]) -> Result<(Cow<'_, [u8]>, Option<String>)> {
    if raw.len() > MAX_PACKAGE_BYTES {
        return Err(Error::bad_request("插件包超过 96 KiB"));
    }
    let Some(at) = raw.len().checked_sub(LEN).filter(|at| {
        *at >= 22 && raw[*at..].starts_with(PREFIX) && &raw[*at - 22..*at - 18] == b"PK\x05\x06"
    }) else {
        if required() {
            return Err(Error::bad_request("站点仅接受受信任的签名插件包"));
        }
        return Ok((Cow::Borrowed(raw), None));
    };
    let invalid = || Error::bad_request("插件签名无效或签名公钥未受信任");
    if raw[at - 2..at] != (LEN as u16).to_le_bytes() {
        return Err(invalid());
    }
    let sig = hex::decode(&raw[at + PREFIX.len()..]).map_err(|_| invalid())?;
    let mut unsigned = raw[..at].to_vec();
    unsigned[at - 2..].fill(0);
    let msg = [DOMAIN, &unsigned].concat();
    let keys = env::var("CMS_PLUGIN_PUBLIC_KEYS").unwrap_or_default();
    for key in keys.split(',').take(32).map(str::trim) {
        let Ok(public) = hex::decode(key) else {
            continue;
        };
        if public.len() == 32
            && UnparsedPublicKey::new(&ED25519, public)
                .verify(&msg, &sig)
                .is_ok()
        {
            return Ok((Cow::Owned(unsigned), Some(key.to_ascii_lowercase())));
        }
    }
    Err(invalid())
}
