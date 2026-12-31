fn main() {
    println!("cargo:rerun-if-changed=../package.json"); // the version is in there
    tauri_build::build()
}
