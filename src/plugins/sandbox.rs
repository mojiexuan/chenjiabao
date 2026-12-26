//! Pure wasm32 rendering. Each module owns its engine, so dropping the last
//! compiled copy also releases its code. Guest memory never crosses calls.
pub(in crate::plugins) mod platform;
mod process;
mod protocol;
pub(crate) use process::Program;

pub(crate) fn serve() -> std::io::Result<()> {
    platform::restrict()?;
    protocol::serve()
}

use crate::{Error, Result};
use wasmi::{
    CompilationMode, Config, EnforcedLimits, Engine, Instance, Memory, Module, Store, StoreLimits,
    StoreLimitsBuilder, TrapCode, TypedFunc,
};
use wasmparser::{Parser, Payload};

pub(crate) const MAX_WASM_BYTES: usize = 64 * 1024;
pub(crate) const MAX_INPUT_BYTES: usize = 4096;
const INPUT_OFFSET: usize = 32768;
const MAX_OUTPUT_BYTES: usize = 2048;
const MEMORY_BYTES: usize = 1 << 20;
const TABLE_ELEMENTS: usize = 1024;
const FUEL: u64 = 200_000;

fn invalid() -> Error {
    Error::bad_request("Wasm 模块格式无效或超出沙箱限制")
}

// Fuel covers guest execution. Bound work before eager translation too, since
// a short declaration can describe many locals or a large initial allocation.
fn preflight(bytes: &[u8]) -> Result<()> {
    if bytes.len() > MAX_WASM_BYTES || !bytes.starts_with(b"\0asm\x01\0\0\0") {
        return Err(Error::bad_request("仅支持不超过 64 KiB 的 Wasm 二进制模块"));
    }
    let mut remaining_locals = 8192_u32;
    for section in Parser::new(0).parse_all(bytes) {
        match section.map_err(|_| invalid())? {
            Payload::ImportSection(s) if s.count() != 0 => {
                return Err(Error::bad_request("沙箱不允许 Wasm 导入外部功能或资源"));
            }
            Payload::StartSection { .. } => {
                return Err(Error::bad_request("沙箱不允许 Wasm 启动函数"));
            }
            Payload::TypeSection(s) if s.count() > 256 => return Err(invalid()),
            Payload::FunctionSection(s) if s.count() > 512 => return Err(invalid()),
            Payload::ExportSection(s) if s.count() > 64 => return Err(invalid()),
            Payload::TableSection(s) if s.count() > 1 => return Err(invalid()),
            Payload::CodeSectionEntry(body) => {
                for local in body.get_locals_reader().map_err(|_| invalid())? {
                    let (count, _) = local.map_err(|_| invalid())?;
                    remaining_locals = remaining_locals.checked_sub(count).ok_or_else(invalid)?;
                }
            }
            _ => {}
        }
    }
    Ok(())
}

#[derive(Clone)]
struct Guest(Module);

struct Invocation {
    store: Store<StoreLimits>,
    memory: Memory,
    render: TypedFunc<(i32, i32), i64>,
}

impl Guest {
    fn compile(bytes: &[u8]) -> Result<Self> {
        preflight(bytes)?;
        let mut config = Config::default();
        config
            .consume_fuel(true)
            .allow_start_fn(false)
            .wasm_multi_memory(false)
            .wasm_reference_types(false)
            .wasm_tail_call(false)
            .ignore_custom_sections(true)
            .compilation_mode(CompilationMode::Eager)
            .enforced_limits(EnforcedLimits::strict())
            .set_max_stack_height(64 * 1024)
            .set_max_recursion_depth(64);
        let module = Module::new(&Engine::new(&config), bytes).map_err(|_| invalid())?;
        let program = Self(module);
        // Validate initialization and ABI without calling untrusted functions.
        program.instantiate()?;
        Ok(program)
    }

    fn instantiate(&self) -> Result<Invocation> {
        let limits = StoreLimitsBuilder::new()
            .instances(1)
            .memories(1)
            .memory_size(MEMORY_BYTES)
            .tables(1)
            .table_elements(TABLE_ELEMENTS)
            .trap_on_grow_failure(true)
            .build();
        let mut store = Store::new(self.0.engine(), limits);
        store.limiter(|limits| limits);
        store.set_fuel(FUEL).map_err(|_| Error::internal())?;
        // Supply no host functions, imported memory, WASI handles or callbacks.
        let instance = Instance::new(&mut store, &self.0, &[]).map_err(|_| invalid())?;
        let memory = instance
            .get_memory(&store, "memory")
            .filter(|m| m.data_size(&store) >= 65536)
            .ok_or_else(|| Error::bad_request("插件需要导出至少一页的 memory"))?;
        let render = instance
            .get_typed_func::<(i32, i32), i64>(&store, "render")
            .map_err(|_| Error::bad_request("插件需要导出 render(i32, i32) -> i64"))?;
        Ok(Invocation {
            store,
            memory,
            render,
        })
    }

    /// Untrusted UTF-8. The host validates the selected API and escapes output.
    fn render(&self, input: &str) -> Result<String> {
        if input.len() > MAX_INPUT_BYTES {
            return Err(Error::bad_request("插件输入超过 4096 字节"));
        }
        let Invocation {
            mut store,
            memory,
            render,
        } = self.instantiate()?;
        memory
            .write(&mut store, INPUT_OFFSET, input.as_bytes())
            .map_err(|_| invalid())?;
        let result = render
            .call(&mut store, (INPUT_OFFSET as i32, input.len() as i32))
            .map_err(|e| match e.as_trap_code() {
                Some(TrapCode::OutOfFuel) => Error::bad_request("插件超出执行预算"),
                _ => Error::bad_request("插件执行失败或超出沙箱限制"),
            })? as u64;

        // High 32 bits = pointer, low 32 bits = byte count. Consult the
        // current memory after the call, before allocating any host output.
        let offset = (result >> 32) as usize;
        let len = result as u32 as usize;
        if len > MAX_OUTPUT_BYTES {
            return Err(Error::bad_request("插件输出超过 2048 字节"));
        }
        let bytes = memory
            .data(&store)
            .get(offset..)
            .and_then(|s| s.get(..len))
            .ok_or_else(|| Error::bad_request("插件输出超出内存范围"))?;
        let text =
            std::str::from_utf8(bytes).map_err(|_| Error::bad_request("插件输出需要使用 UTF-8"))?;
        if text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\t' | '\n'))
        {
            return Err(Error::bad_request("插件输出包含控制字符"));
        }
        Ok(text.to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn compile(source: &str) -> Result<Guest> {
        Guest::compile(&wat::parse_str(source).unwrap())
    }

    fn renderer(declarations: &str, body: &str) -> Guest {
        compile(&format!(
            r#"(module (memory (export "memory") 1)
                {declarations}
                (func (export "render") (param i32 i32) (result i64) {body}))"#
        ))
        .unwrap()
    }

    #[test]
    fn accepts_only_bounded_modules_without_host_access_or_start() {
        assert!(Guest::compile(b"(module)").is_err());
        let mut oversized = wat::parse_str("(module)").unwrap();
        oversized.resize(MAX_WASM_BYTES + 1, 0);
        assert!(Guest::compile(&oversized).is_err());
        for declaration in [
            r#"(import "wasi_snapshot_preview1" "fd_write" (func))"#,
            r#"(import "host" "now" (global i32))"#,
            r#"(func $init) (start $init)"#,
            r#"(table 1025 funcref)"#,
            r#"(memory 1)"#,
        ] {
            let source = format!(
                r#"(module {declaration} (memory (export "memory") 1)
                    (func (export "render") (param i32 i32) (result i64) i64.const 0))"#
            );
            assert!(compile(&source).is_err(), "{declaration}");
        }
        for pages in [0, 17] {
            assert!(
                compile(&format!(
                    r#"(module (memory (export "memory") {pages})
                    (func (export "render") (param i32 i32) (result i64) i64.const 0))"#
                ))
                .is_err()
            );
        }
        assert!(
            compile(
                r#"(module (memory (export "memory") 1)
            (func (export "render") (result i64) i64.const 0))"#
            )
            .is_err()
        );
    }

    #[test]
    fn declaration_budget_counts_expanded_locals_across_functions() {
        let locals = "i32 ".repeat(4096);
        let bytes = wat::parse_str(format!(
            r#"(module (memory (export "memory") 1)
                (func (local {locals}))
                (func (export "render") (param i32 i32) (result i64)
                    (local {locals} i32) i64.const 0))"#
        ))
        .unwrap();
        assert!(bytes.len() < MAX_WASM_BYTES);
        assert!(preflight(&bytes).is_err());
    }

    #[test]
    fn each_render_has_a_private_store_and_fresh_fuel() {
        fn assert_send_sync<T: Send + Sync>() {}
        assert_send_sync::<Guest>();
        let p = renderer(
            r#"(data (i32.const 0) "a")"#,
            "i32.const 0 i32.const 0 i32.load8_u i32.const 1 i32.add i32.store8 i64.const 1",
        );
        for _ in 0..2 {
            assert_eq!(p.render("").unwrap(), "b");
        }
        let echo = renderer(
            "",
            "local.get 0 i64.extend_i32_u i64.const 32 i64.shl
            local.get 1 i64.extend_i32_u i64.or",
        );
        assert_eq!(echo.render("世界\n\t").unwrap(), "世界\n\t");
        assert_eq!(echo.render("").unwrap(), "");
        assert!(echo.render(&"x".repeat(MAX_INPUT_BYTES + 1)).is_err());
        assert!(echo.render(&"x".repeat(MAX_OUTPUT_BYTES + 1)).is_err());
        assert!(echo.render("\0").is_err());
    }

    #[test]
    fn traps_and_bad_results_are_local_errors() {
        let looping = renderer("", "(loop br 0) i64.const 0");
        assert_eq!(looping.render("").unwrap_err().message, "插件超出执行预算");
        let recursive = renderer("(func $recurse call $recurse)", "call $recurse i64.const 0");
        assert!(recursive.render("").is_err());
        let grow = renderer("", "i32.const 16 memory.grow drop i64.const 0");
        assert!(grow.render("").is_err());
        let outside = renderer("", "i64.const 0xffffffff00000001");
        assert!(outside.render("").is_err());
        let invalid_utf8 = renderer(r#"(data (i32.const 0) "\ff")"#, "i64.const 1");
        assert!(invalid_utf8.render("").is_err());
    }
}
