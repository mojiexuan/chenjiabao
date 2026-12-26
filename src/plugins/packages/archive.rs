//! Strict allowlisted ZIP32 reader. Verify the complete layout *before* allocating
//! any output. No directory enumeration, path normalization or disk writes.
use super::{MAX_PACKAGE_BYTES, MAX_WASM_BYTES};
use crate::{Error, Result};
use flate2::{Decompress, FlushDecompress, Status};

const MANIFEST: &[u8] = b"manifest.json";
const MODULE: &[u8] = b"plugin.wasm";
const MAX_MANIFEST_BYTES: usize = 8192;
const DESCRIPTOR: u16 = 1 << 3;
const UTF8: u16 = 1 << 11;

fn invalid() -> Error {
    Error::bad_request(
        "ZIP 格式无效，压缩包根目录只能包含 manifest.json 和 plugin.wasm 两个普通文件",
    )
}

fn take<'a>(bytes: &mut &'a [u8], len: usize) -> Result<&'a [u8]> {
    let (head, tail) = bytes.split_at_checked(len).ok_or_else(invalid)?;
    *bytes = tail;
    Ok(head)
}

// All offsets are constants within fixed-size headers checked by take().
fn word(header: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([header[offset], header[offset + 1]])
}

fn dword(header: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(header[offset..offset + 4].try_into().unwrap())
}

// Discard common timestamp and ownership metadata. In particular never accept
// extra fields for alternate filenames, links, ZIP64 or encryption.
fn metadata(mut extra: &[u8]) -> Result<()> {
    let mut seen = 0;
    while !extra.is_empty() {
        let header = take(&mut extra, 4)?;
        let mut value = take(&mut extra, word(header, 2) as usize)?;
        let bit = match word(header, 0) {
            0x5455 if matches!(value.len(), 1 | 5 | 9 | 13) && value[0] & !7 == 0 => 1,
            0x7875 if value.first() == Some(&1) => {
                take(&mut value, 1)?;
                for _ in 0..2 {
                    let size = take(&mut value, 1)?[0];
                    if !(1..=8).contains(&size) {
                        return Err(invalid());
                    }
                    take(&mut value, size.into())?;
                }
                if !value.is_empty() {
                    return Err(invalid());
                }
                2
            }
            0x000a if value.len() == 32 && value[..8] == [0, 0, 0, 0, 1, 0, 24, 0] => 4,
            _ => return Err(invalid()),
        };
        if seen & bit != 0 {
            return Err(invalid());
        }
        seen |= bit;
    }
    Ok(())
}

struct Entry<'a> {
    header: &'a [u8],
    name: &'a [u8],
    offset: usize,
    size: usize,
    packed: usize,
}

impl<'a> Entry<'a> {
    fn read(directory: &mut &'a [u8], theme: bool) -> Result<Self> {
        let header = take(directory, 46)?;
        let method = word(header, 10);
        let flags = word(header, 8);
        let attrs = dword(header, 38);
        if &header[..4] != b"PK\x01\x02"
            || word(header, 6) > 20
            || !matches!(method, 0 | 8)
            || flags & !(UTF8 | DESCRIPTOR | 6) != 0
            || (method == 0 && flags & 6 != 0)
            || header[32..36] != [0; 4] // No member comments or split volumes.
            || attrs & 0x458 != 0 // DOS volume, directory, device or reparse point.
            || !matches!((attrs >> 16) & 0o170000, 0 | 0o100000)
        {
            return Err(invalid());
        }
        let name = take(directory, word(header, 28) as usize)?;
        let size = dword(header, 24) as usize;
        let packed = dword(header, 20) as usize;
        match name {
            b"theme.json" if theme && size <= MAX_MANIFEST_BYTES => (),
            _ if theme => return Err(invalid()),
            MANIFEST if size > MAX_MANIFEST_BYTES => {
                return Err(Error::bad_request("插件清单超过 8 KiB"));
            }
            MODULE if size > MAX_WASM_BYTES => {
                return Err(Error::bad_request("插件模块超过 64 KiB"));
            }
            MANIFEST | MODULE => (),
            _ => return Err(invalid()),
        }
        if size == 0 || packed == 0 || (method == 0 && packed != size) {
            return Err(invalid());
        }
        metadata(take(directory, word(header, 30) as usize)?)?;
        Ok(Self {
            header,
            name,
            offset: dword(header, 42) as usize,
            size,
            packed,
        })
    }

    // Each local record must occupy its entire disjoint slice exactly.
    fn payload(&self, mut record: &'a [u8]) -> Result<&'a [u8]> {
        let local = take(&mut record, 30)?;
        if &local[..4] != b"PK\x03\x04"
            || local[4..14] != self.header[6..16] // version, flags, method and timestamps
            || take(&mut record, word(local, 26) as usize)? != self.name
        {
            return Err(invalid());
        }
        metadata(take(&mut record, word(local, 28) as usize)?)?;
        let data = take(&mut record, self.packed)?;
        let checks = &self.header[16..28]; // CRC, compressed and uncompressed sizes
        if word(local, 6) & DESCRIPTOR != 0 {
            if record.len() == 16 && take(&mut record, 4)? != b"PK\x07\x08" {
                return Err(invalid());
            }
            if record != checks || !(local[14..26] == [0; 12] || &local[14..26] == checks) {
                return Err(invalid());
            }
        } else if !record.is_empty() || &local[14..26] != checks {
            return Err(invalid());
        }
        Ok(data)
    }

    fn extract(&self, data: &[u8]) -> Result<Vec<u8>> {
        let output = if word(self.header, 10) == 0 {
            data.to_vec()
        } else {
            // One sentinel byte lets the decoder finish a full-sized stream.
            // A false length can never cause a growing output allocation.
            let mut output = vec![0; self.size + 1];
            let mut stream = Decompress::new(false);
            let status = stream
                .decompress(data, &mut output, FlushDecompress::Finish)
                .map_err(|_| invalid())?;
            if status != Status::StreamEnd
                || stream.total_in() != self.packed as u64
                || stream.total_out() != self.size as u64
            {
                return Err(invalid());
            }
            output.truncate(self.size);
            output
        };
        if crc32fast::hash(&output) != dword(self.header, 16) {
            return Err(Error::bad_request("ZIP 文件 CRC 校验失败"));
        }
        Ok(output)
    }
}

fn directory(bytes: &[u8], entries: u16) -> Result<(&[u8], &[u8])> {
    if bytes.len() > MAX_PACKAGE_BYTES {
        return Err(Error::bad_request("插件包超过 96 KiB"));
    }
    // The end record is fixed in this profile. Do not scan a comment or
    // believe a claimed entry count when sizing memory.
    let (body, end) = bytes.split_last_chunk::<22>().ok_or_else(invalid)?;
    if &end[..4] != b"PK\x05\x06"
        || end[4..8] != [0; 4]
        || word(end, 8) != entries
        || word(end, 10) != entries
        || word(end, 20) != 0
    {
        return Err(invalid());
    }
    let (records, directory) = body
        .split_at_checked(dword(end, 16) as usize)
        .ok_or_else(invalid)?;
    if directory.len() != dword(end, 12) as usize {
        return Err(invalid());
    }
    Ok((records, directory))
}

pub(crate) fn unpack_theme(bytes: &[u8]) -> Result<Vec<u8>> {
    let (records, mut directory) = directory(bytes, 1)?;
    let entry = Entry::read(&mut directory, true)?;
    if !directory.is_empty() || entry.offset != 0 {
        return Err(invalid());
    }
    entry.extract(entry.payload(records)?)
}

pub(super) fn unpack(bytes: &[u8]) -> Result<(Vec<u8>, Vec<u8>)> {
    let (records, mut directory) = directory(bytes, 2)?;
    let mut first = Entry::read(&mut directory, false)?;
    let mut second = Entry::read(&mut directory, false)?;
    if first.offset > second.offset {
        std::mem::swap(&mut first, &mut second);
    }
    if !directory.is_empty() || first.name == second.name || first.offset != 0 {
        return Err(invalid());
    }
    let (a, b) = records
        .split_at_checked(second.offset)
        .ok_or_else(invalid)?;
    let a = first.payload(a)?;
    let b = second.payload(b)?;
    let a = first.extract(a)?;
    let b = second.extract(b)?;
    Ok(if first.name == MANIFEST {
        (a, b)
    } else {
        (b, a)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{Compression, write::DeflateEncoder};
    use std::io::Write;

    const FILES: &[(&[u8], &[u8])] = &[(MANIFEST, b"{}"), (MODULE, b"\0asm")];

    fn zip(files: &[(&[u8], &[u8])], method: u16, stream: bool, extra: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut directory = Vec::new();
        for &(name, bytes) in files {
            let data = if method == 8 {
                let mut encoder = DeflateEncoder::new(Vec::new(), Compression::fast());
                encoder.write_all(bytes).unwrap();
                encoder.finish().unwrap()
            } else {
                bytes.to_vec()
            };
            let mut local = [0; 30];
            local[..4].copy_from_slice(b"PK\x03\x04");
            local[4] = 20;
            local[6..8]
                .copy_from_slice(&(UTF8 | if stream { DESCRIPTOR } else { 0 }).to_le_bytes());
            local[8..10].copy_from_slice(&method.to_le_bytes());
            local[14..18].copy_from_slice(&crc32fast::hash(bytes).to_le_bytes());
            local[18..22].copy_from_slice(&(data.len() as u32).to_le_bytes());
            local[22..26].copy_from_slice(&(bytes.len() as u32).to_le_bytes());
            local[26..28].copy_from_slice(&(name.len() as u16).to_le_bytes());
            local[28..30].copy_from_slice(&(extra.len() as u16).to_le_bytes());
            let mut entry = [0; 46];
            entry[..4].copy_from_slice(b"PK\x01\x02");
            entry[4..6].copy_from_slice(&[20, 3]);
            entry[6..32].copy_from_slice(&local[4..30]);
            entry[40..42].copy_from_slice(&0o100644u16.to_le_bytes());
            entry[42..46].copy_from_slice(&(out.len() as u32).to_le_bytes());
            directory.extend_from_slice(&entry);
            directory.extend_from_slice(name);
            directory.extend_from_slice(extra);
            if stream {
                local[14..26].fill(0);
            }
            out.extend_from_slice(&local);
            out.extend_from_slice(name);
            out.extend_from_slice(extra);
            out.extend_from_slice(&data);
            if stream {
                out.extend_from_slice(b"PK\x07\x08");
                out.extend_from_slice(&entry[16..28]);
            }
        }
        let count = files.len() as u16;
        let mut end = [0; 22];
        end[..4].copy_from_slice(b"PK\x05\x06");
        end[8..10].copy_from_slice(&count.to_le_bytes());
        end[10..12].copy_from_slice(&count.to_le_bytes());
        end[12..16].copy_from_slice(&(directory.len() as u32).to_le_bytes());
        end[16..20].copy_from_slice(&(out.len() as u32).to_le_bytes());
        out.extend(directory);
        out.extend(end);
        out
    }

    fn directory(bytes: &[u8]) -> usize {
        dword(bytes, bytes.len() - 6) as usize
    }

    #[test]
    fn standard_archives_in_either_order_and_at_size_limits() {
        let manifest = vec![b' '; MAX_MANIFEST_BYTES];
        let wasm = vec![0; MAX_WASM_BYTES];
        let extra = b"UT\x05\0\x01\0\0\0\0ux\x0b\0\x01\x04\0\0\0\0\x04\0\0\0\0";
        for method in [0, 8] {
            for streamed in [false, true] {
                let bytes = zip(
                    &[(MODULE, &wasm), (MANIFEST, &manifest)],
                    method,
                    streamed,
                    extra,
                );
                let (a, b) = unpack(&bytes).unwrap();
                assert_eq!(a, manifest);
                assert_eq!(b, wasm);
            }
        }
        let mut bytes = zip(FILES, 0, false, &[]);
        let dir = directory(&bytes);
        let end = bytes.len() - 22;
        bytes[dir..end].rotate_left(46 + MANIFEST.len());
        assert_eq!(unpack(&bytes).unwrap(), (b"{}".to_vec(), b"\0asm".to_vec()));
    }

    #[test]
    fn reject_other_names_duplicates_extra_files_and_path_metadata() {
        for name in [
            MANIFEST,
            b"/plugin.wasm",
            b"../plugin.wasm",
            b".\\plugin.wasm",
            b"plugin.wasm\0",
            b"PLUGIN.WASM",
        ] {
            assert!(unpack(&zip(&[FILES[0], (name, b"x")], 0, false, &[])).is_err());
        }
        assert!(unpack(&zip(&FILES[..1], 0, false, &[])).is_err());
        assert!(unpack(&zip(&[FILES[0], FILES[1], (b"extra", b"x")], 0, false, &[])).is_err());
        for extra in [
            b"up\x01\0x".as_slice(),
            b"UT\xff\xff",
            b"ux\x02\0\x01\0",
            b"\x01\0\0\0",
        ] {
            assert!(unpack(&zip(FILES, 0, false, extra)).is_err());
        }
    }

    #[test]
    fn reject_truncation_trailers_encryption_links_and_overlaps() {
        let bytes = zip(FILES, 0, false, &[]);
        let dir = directory(&bytes);
        let second = dir + 46 + MANIFEST.len();
        for end in 0..bytes.len() {
            assert!(unpack(&bytes[..end]).is_err());
        }
        assert!(unpack(&[&bytes[..], b"trailer"].concat()).is_err());
        assert!(unpack(&vec![0; MAX_PACKAGE_BYTES + 1]).is_err());
        for (offset, value) in [
            (30, b'M'),
            (dir + 41, 0xa0),
            (dir + 38, 0x10),
            (second + 42, 0),
            (second + 42, 1),
            (dir + 42, 1),
            (dir + 34, 1),
            (dir + 32, 1),
            (bytes.len() - 3, 0xff),
            (30 + MANIFEST.len(), b'x'),
        ] {
            let mut bad = bytes.clone();
            bad[offset] = value;
            assert!(unpack(&bad).is_err(), "offset {offset}");
        }
        let mut encrypted = bytes;
        encrypted[6] |= 1;
        encrypted[dir + 8] |= 1;
        assert!(unpack(&encrypted).is_err());
        assert!(unpack(&zip(FILES, 99, false, &[])).is_err());
    }

    #[test]
    fn reject_bad_descriptors_forged_deflate_lengths_and_surplus_bytes() {
        let mut streamed = zip(FILES, 8, true, &[]);
        let last = directory(&streamed) - 1;
        streamed[last] ^= 1;
        assert!(unpack(&streamed).is_err());

        let bomb = vec![0; MAX_WASM_BYTES * 4];
        for (name, limit, other) in [
            (MANIFEST, MAX_MANIFEST_BYTES, FILES[1]),
            (MODULE, MAX_WASM_BYTES, FILES[0]),
        ] {
            let mut bytes = zip(&[(name, &bomb), other], 8, false, &[]);
            assert!(unpack(&bytes).is_err());
            let dir = directory(&bytes);
            for offset in [14, dir + 16] {
                bytes[offset..offset + 4]
                    .copy_from_slice(&crc32fast::hash(&bomb[..limit]).to_le_bytes());
                bytes[offset + 8..offset + 12].copy_from_slice(&(limit as u32).to_le_bytes());
            }
            assert!(unpack(&bytes).is_err());
        }

        let mut bytes = zip(FILES, 8, false, &[]);
        let dir = directory(&bytes);
        let second = dir + 46 + MANIFEST.len();
        let local = dword(&bytes, second + 42) as usize;
        bytes[local + 18] += 1;
        bytes[second + 20] += 1;
        let end = bytes.len() - 6;
        bytes[end] += 1;
        bytes.insert(dir, 0);
        assert!(unpack(&bytes).is_err());
    }
}
