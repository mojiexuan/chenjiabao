use std::process::Command;
fn main() {
    for path in [
        "assets",
        "src",
        "templates",
        "themes",
        "ui/themes.mjs",
        "ui/build.mjs",
        "ui/editor.js",
        "ui/package.json",
        "ui/package-lock.json",
    ] {
        println!("cargo:rerun-if-changed={path}");
    }
    let out = std::env::var("OUT_DIR").unwrap();
    let result = Command::new("node")
        .arg("ui/build.mjs")
        .env("OUT_DIR", out)
        .status()
        .expect("构建 UI 需要 Node.js");
    assert!(
        result.success(),
        "UI 资源编译失败，请先执行 npm --prefix ui ci"
    );
}
