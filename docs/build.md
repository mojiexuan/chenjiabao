# 单文件构建与发布前检查

目标平台只需复制对应的可执行文件。模板、脚本、样式、字体、迁移和工作进程均随程序内嵌。校验文件用于核对复制是否完整。数据库、媒体、密钥、站点数据和已安装插件均由站点另行管理。

## 本地准备

从同一 Git 提交分别在原生 x64 Windows 和 Linux 上构建。以下命令在仓库根目录执行。与[工作流](../.github/workflows/build.yml)一致的工具版本为 Rust 1.101.0、Node.js 24.22.1。使用 Node 附带的 npm。安装 UI 和 SDK 的依赖时分别使用对应的 lockfile。

```sh
rustup toolchain install 1.101.0 --profile minimal --component clippy --component rustfmt
npm --prefix ui ci --replace-registry-host=always --registry=https://registry.npmjs.org/
npm --prefix sdk ci --ignore-scripts
npm --prefix ui run build
node tests/theme-build.mjs
npm --prefix sdk test
```

只生成主程序时，仅需 UI 依赖。SDK 测试还会从源码重建示例 ZIP 并逐字节比对。保留 `Cargo.lock`、`ui/package-lock.json` 和 `sdk/package-lock.json`，不要在打包时更新依赖。

**Windows x64** 需要 Visual Studio 2022 C++ 构建工具、MSVC 与 Windows SDK。请在 PowerShell 中执行

```powershell
$env:RUSTUP_TOOLCHAIN = "1.101.0"
rustup target add x86_64-pc-windows-msvc
```

**Linux x86-64** 需要 C 工具链和 musl-gcc。以下针对 Ubuntu 24.04，PostgreSQL 工具只用于集成测试。

```sh
export RUSTUP_TOOLCHAIN=1.101.0
sudo apt-get install -y build-essential musl-tools postgresql-16
rustup target add x86_64-unknown-linux-musl
export TEST_PG_BIN=/usr/lib/postgresql/16/bin
```

## 检查和打包

```sh
cargo fmt --all --check
cargo check --locked --all-targets
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
node tests/run.mjs
node scripts/package.mjs build
node scripts/package.mjs verify
node scripts/package-test.mjs
```

集成测试需要 `TEST_PG_BIN` 指向含 `initdb` 和 `pg_ctl` 的目录，Windows 在 PowerShell 中设置 `$env:TEST_PG_BIN`。使用能运行 initdb 的普通用户。测试会新建临时目录、随机端口和隔离数据库，结束后清理。安装 Chrome 后设置 `TEST_BROWSER=chrome` 可另行运行浏览器回归。

打包脚本使用 `cargo build --locked --release --target ...`，Windows 对 MSVC 目标设置 `-C target-feature=+crt-static`，Linux 使用 musl 目标和 `musl-gcc`。脚本只为子进程设置编译选项。它检查 PE 导入表中的动态 VC 运行库或 ELF 动态解释器和外部依赖，再在空工作目录中运行 `--version`、`--list-themes`、`--list-plugins`。这些命令不启动 HTTP 服务、连接数据库或执行迁移。Windows 仍使用随操作系统提供的系统 DLL。

程序从 `Cargo.toml` 读取稳定版本号。以 2.0.0 为例，在 `dist/packages/` 下生成

| 平台 | 目录内的两个文件 |
| --- | --- |
| Windows | `chenjiabao-v2.0.0-x86_64-pc-windows-msvc.exe` 和 `chenjiabao-v2.0.0-x86_64-pc-windows-msvc.sha256` |
| Linux | `chenjiabao-v2.0.0-x86_64-unknown-linux-musl` 和 `chenjiabao-v2.0.0-x86_64-unknown-linux-musl.sha256` |

子目录名与去掉扩展名的程序名相同，可用 `node scripts/package.mjs name` 查看。打包只写新目录。想保留同版本的不同构建，可执行 `node scripts/package.mjs build dist/candidate-b`，再执行 `node scripts/package.mjs verify dist/candidate-b`。已有可信的同平台程序时可用 `node scripts/package.mjs stage 程序路径 dist/candidate-c`。首次打包与重复打包同一个程序会得到相同的 SHA-256 文件。`stage` 会实际执行该程序，只应用于可信本地产物。

`verify` 只读取当前平台和版本对应的两个文件，检查目录、格式和摘要。下载后请从可信渠道核对摘要。Linux 下在文件所在目录可执行 `sha256sum -c *.sha256`，必要时对程序执行 `chmod +x`。Windows 可用 `Get-FileHash -Algorithm SHA256 -LiteralPath 程序路径` 比对摘要。摘要无法单独证明发布者身份。

保留提交号及 `rustc -Vv`、`node --version`、`npm --version`、系统镜像与链接器版本，便于复现同一套构建步骤。系统工具链、文件路径和链接时间戳可能使两次独立编译的字节不同。

## 自动化边界

- 拉取请求运行格式、检查、Clippy、单元测试、UI、SDK 和 Linux 临时 PostgreSQL 集成测试。工作流不在推送或创建标签时执行。
- 手动运行还会在 Linux 和 Windows 各自构建并验证目标程序，对打包后的 musl 程序再次运行隔离数据库测试。可选勾选 Chrome 回归。
- 工作流只有仓库内容读取权限。手动运行成功后，每个平台仅将程序和校验文件存为该次 Actions 运行的构建产物，保留 7 天。工作流不创建标签或 GitHub Release，不提交代码、不推送、不部署，也不改动站点数据库。

完成检查后仍需按[站点部署说明](../README.md)独立决定是否发布和迁移。
