#!/usr/bin/env bash
# Builds the snow simulation (snow/, Rust) to WebAssembly and copies it to
# src/snow/snow.wasm, the file the app loads. The .wasm is committed, so CI
# needs no WebAssembly toolchain; run this after changing snow/src/lib.rs.
# Needs: rustup target add wasm32-unknown-unknown
set -euo pipefail
cd "$(dirname "$0")/../snow"
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/tobevpn_snow.wasm ../src/snow/snow.wasm
ls -l ../src/snow/snow.wasm
