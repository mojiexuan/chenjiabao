//! One worker compiles one module, then serves synchronous render calls.
//! Transport errors invalidate the stream. A sandbox error is a complete
//! reply with a numeric status and no payload.
use super::{Guest, MAX_INPUT_BYTES, MAX_OUTPUT_BYTES, MAX_WASM_BYTES};
use crate::{Error, Result};
use std::{
    io::{self, BufRead, BufWriter, Read, Write},
    sync::atomic::{AtomicU64, Ordering},
};

const COMPILE: u8 = 1;
const RENDER: u8 = 2;
const REPLY: u8 = 0x80;
const INTERNAL: u8 = 0xff;
const HEADER: usize = 16;
const MAGIC: [u8; 2] = [b'M', 1];
static NEXT: AtomicU64 = AtomicU64::new(1);

const BAD_MODULE: &str = "仅支持不超过 64 KiB 的 Wasm 二进制模块";
const LONG_INPUT: &str = "插件输入超过 4096 字节";

// Explicit wire ID, allowed operations and host-owned message. Unknown local
// errors become INTERNAL. An unknown wire ID is a protocol violation.
const ERRORS: &[(u8, u8, &str)] = &[
    (1, COMPILE | RENDER, "Wasm 模块格式无效或超出沙箱限制"),
    (2, COMPILE, BAD_MODULE),
    (3, COMPILE, "沙箱不允许 Wasm 导入外部功能或资源"),
    (4, COMPILE, "沙箱不允许 Wasm 启动函数"),
    (5, COMPILE | RENDER, "插件需要导出至少一页的 memory"),
    (6, COMPILE | RENDER, "插件需要导出 render(i32, i32) -> i64"),
    (7, RENDER, LONG_INPUT),
    (8, RENDER, "插件超出执行预算"),
    (9, RENDER, "插件执行失败或超出沙箱限制"),
    (10, RENDER, "插件输出超过 2048 字节"),
    (11, RENDER, "插件输出超出内存范围"),
    (12, RENDER, "插件输出需要使用 UTF-8"),
    (13, RENDER, "插件输出包含控制字符"),
];

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "插件进程通信格式无效")
}

struct Frame {
    op: u8,
    status: u8,
    id: u64,
    len: usize,
}

impl Frame {
    fn read(reader: &mut impl Read, op: u8) -> io::Result<Self> {
        let mut header = [0; HEADER];
        reader.read_exact(&mut header)?;
        let id = u64::from_le_bytes(header[4..12].try_into().unwrap());
        if header[..2] != MAGIC || header[2] != op || id == 0 {
            return Err(invalid());
        }
        Ok(Self {
            op,
            status: header[3],
            id,
            len: u32::from_le_bytes(header[12..].try_into().unwrap()) as usize,
        })
    }

    fn reply(&self, writer: &mut impl Write, result: Result<&str>) -> io::Result<()> {
        match result {
            Ok(text) if text.len() <= MAX_OUTPUT_BYTES => {
                send(writer, self.op | REPLY, 0, self.id, text.as_bytes())
            }
            Ok(_) => Err(invalid()),
            Err(error) => {
                let status = ERRORS
                    .iter()
                    .find(|&&(_, ops, text)| ops & self.op != 0 && text == error.message)
                    .map_or(INTERNAL, |&(id, _, _)| id);
                send(writer, self.op | REPLY, status, self.id, &[])
            }
        }
    }
}

fn send(writer: &mut impl Write, op: u8, status: u8, id: u64, payload: &[u8]) -> io::Result<()> {
    let mut header = [0; HEADER];
    header[..2].copy_from_slice(&MAGIC);
    header[2] = op;
    header[3] = status;
    header[4..12].copy_from_slice(&id.to_le_bytes());
    header[12..].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    writer.write_all(&header)?;
    writer.write_all(payload)?;
    writer.flush()
}

fn response(reader: &mut impl Read, op: u8, id: u64) -> io::Result<Result<String>> {
    let frame = Frame::read(reader, op | REPLY)?;
    if frame.id != id
        || frame.len > MAX_OUTPUT_BYTES
        || (frame.len != 0 && (op == COMPILE || frame.status != 0))
    {
        return Err(invalid());
    }
    if frame.status == INTERNAL {
        return Ok(Err(Error::internal()));
    }
    if frame.status != 0 {
        let &(_, _, text) = ERRORS
            .iter()
            .find(|&&(code, ops, _)| code == frame.status && ops & op != 0)
            .ok_or_else(invalid)?;
        return Ok(Err(Error::bad_request(text)));
    }
    let mut bytes = vec![0; frame.len];
    reader.read_exact(&mut bytes)?;
    let text = String::from_utf8(bytes).map_err(|_| invalid())?;
    if text
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
    {
        return Err(invalid());
    }
    Ok(Ok(text))
}

pub(super) fn compile(
    writer: &mut impl Write,
    reader: &mut impl Read,
    bytes: &[u8],
) -> io::Result<Result<()>> {
    if bytes.is_empty() || bytes.len() > MAX_WASM_BYTES {
        return Ok(Err(Error::bad_request(BAD_MODULE)));
    }
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    send(writer, COMPILE, 0, id, bytes)?;
    Ok(response(reader, COMPILE, id)?.map(drop))
}

pub(super) fn render(
    writer: &mut impl Write,
    reader: &mut impl Read,
    input: &str,
) -> io::Result<Result<String>> {
    if input.len() > MAX_INPUT_BYTES {
        return Ok(Err(Error::bad_request(LONG_INPUT)));
    }
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    send(writer, RENDER, 0, id, input.as_bytes())?;
    response(reader, RENDER, id)
}

fn session(reader: &mut impl BufRead, writer: &mut impl Write) -> io::Result<()> {
    let first = Frame::read(reader, COMPILE)?;
    if first.status != 0 || !(1..=MAX_WASM_BYTES).contains(&first.len) {
        return Err(invalid());
    }
    let mut bytes = vec![0; first.len];
    reader.read_exact(&mut bytes)?;
    let guest = match Guest::compile(&bytes) {
        Ok(guest) => guest,
        Err(error) => return first.reply(writer, Err(error)),
    };
    drop(bytes);
    first.reply(writer, Ok(""))?;

    let mut previous = first.id;
    let mut input = [0; MAX_INPUT_BYTES];
    // Only EOF between requests is a graceful shutdown. A partial header
    // or body must surface as UnexpectedEof, even after a successful call.
    while !reader.fill_buf()?.is_empty() {
        let frame = Frame::read(reader, RENDER)?;
        if frame.status != 0 || frame.id <= previous || frame.len > MAX_INPUT_BYTES {
            return Err(invalid());
        }
        previous = frame.id;
        let bytes = &mut input[..frame.len];
        reader.read_exact(bytes)?;
        let text = std::str::from_utf8(bytes).map_err(|_| invalid())?;
        match guest.render(text) {
            Ok(output) => frame.reply(writer, Ok(&output))?,
            Err(error) => frame.reply(writer, Err(error))?,
        }
    }
    Ok(())
}

pub(super) fn serve() -> io::Result<()> {
    let mut writer = BufWriter::with_capacity(HEADER + MAX_OUTPUT_BYTES, io::stdout().lock());
    session(&mut io::stdin().lock(), &mut writer)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(op: u8, status: u8, id: u64, bytes: &[u8]) -> Vec<u8> {
        let mut data = Vec::new();
        send(&mut data, op, status, id, bytes).unwrap();
        data
    }

    fn echo() -> Vec<u8> {
        let module = wat::parse_str(
            r#"(module (memory (export "memory") 1)
            (func (export "render") (param i32 i32) (result i64)
                local.get 0 i64.extend_i32_u i64.const 32 i64.shl
                local.get 1 i64.extend_i32_u i64.or))"#,
        )
        .unwrap();
        frame(COMPILE, 0, 1, &module)
    }

    #[test]
    fn empty_render_is_not_eof_and_sandbox_errors_keep_framing() {
        let mut requests = echo();
        requests.extend(frame(RENDER, 0, 2, b""));
        requests.extend(frame(RENDER, 0, 3, &[0; MAX_INPUT_BYTES]));
        requests.extend(frame(RENDER, 0, 4, "世界\n\t".as_bytes()));
        let mut output = Vec::new();
        session(&mut requests.as_slice(), &mut output).unwrap();
        let mut reader = output.as_slice();
        response(&mut reader, COMPILE, 1).unwrap().unwrap();
        assert_eq!(response(&mut reader, RENDER, 2).unwrap().unwrap(), "");
        assert_eq!(
            response(&mut reader, RENDER, 3)
                .unwrap()
                .unwrap_err()
                .message,
            "插件输出超过 2048 字节"
        );
        assert_eq!(
            response(&mut reader, RENDER, 4).unwrap().unwrap(),
            "世界\n\t"
        );
        assert_eq!(
            response(&mut reader, RENDER, 5).unwrap_err().kind(),
            io::ErrorKind::UnexpectedEof
        );
    }

    #[test]
    fn malformed_replies_are_transport_errors() {
        let mut bad_length = frame(RENDER | REPLY, 0, 2, b"");
        bad_length[12..].fill(255);
        let mut bad_magic = frame(RENDER | REPLY, 0, 2, b"");
        bad_magic[0] ^= 1;
        for bad in [
            bad_length,
            bad_magic,
            frame(RENDER | REPLY, 0, 1, b"stale"),
            frame(COMPILE | REPLY, 0, 2, b""),
            frame(RENDER | REPLY, 8, 2, b"arbitrary error"),
            frame(RENDER | REPLY, 77, 2, b""),
            frame(RENDER | REPLY, 0, 2, b"\xff"),
            frame(RENDER | REPLY, 0, 2, b"bad\0"),
        ] {
            assert_eq!(
                response(&mut bad.as_slice(), RENDER, 2).unwrap_err().kind(),
                io::ErrorKind::InvalidData
            );
        }
        let data = frame(RENDER | REPLY, 0, 2, b"ok");
        for end in 0..data.len() {
            assert_eq!(
                response(&mut &data[..end], RENDER, 2).unwrap_err().kind(),
                io::ErrorKind::UnexpectedEof
            );
        }
        let extra = frame(COMPILE | REPLY, 0, 1, b"x");
        assert!(response(&mut extra.as_slice(), COMPILE, 1).is_err());
    }

    #[test]
    fn worker_rejects_wrong_order_duplicate_ids_and_oversized_frames() {
        let mut oversized = frame(COMPILE, 0, 1, b"x");
        oversized[12..16].fill(255);
        let mut reader = oversized.as_slice();
        assert!(session(&mut reader, &mut Vec::new()).is_err());
        assert_eq!(reader, b"x");
        let mut writer = Vec::new();
        assert!(
            compile(&mut writer, &mut &[][..], &vec![0; MAX_WASM_BYTES + 1])
                .unwrap()
                .is_err()
        );
        assert!(
            render(&mut writer, &mut &[][..], &"x".repeat(MAX_INPUT_BYTES + 1))
                .unwrap()
                .is_err()
        );
        assert!(writer.is_empty());
        for invalid in [
            echo(),
            frame(RENDER, 0, 1, b""),
            frame(RENDER, 1, 2, b""),
            frame(RENDER, 0, 2, b"\xff"),
            frame(RENDER, 0, 2, &[0; MAX_INPUT_BYTES + 1]),
        ] {
            let input = [echo(), invalid].concat();
            assert!(session(&mut input.as_slice(), &mut Vec::new()).is_err());
        }
    }

    #[test]
    fn only_host_error_codes_cross_the_pipe() {
        let request = frame(COMPILE, 0, 3, b"bad wasm");
        let mut output = Vec::new();
        session(&mut request.as_slice(), &mut output).unwrap();
        assert_eq!(output.len(), HEADER);
        assert_eq!(
            response(&mut output.as_slice(), COMPILE, 3)
                .unwrap()
                .unwrap_err()
                .message,
            BAD_MODULE
        );
        output.clear();
        Frame::read(&mut request.as_slice(), COMPILE)
            .unwrap()
            .reply(&mut output, Err(Error::bad_request("sensitive details")))
            .unwrap();
        assert_eq!(output.len(), HEADER);
        assert_eq!(
            response(&mut output.as_slice(), COMPILE, 3)
                .unwrap()
                .unwrap_err()
                .message,
            Error::internal().message
        );
    }
}
