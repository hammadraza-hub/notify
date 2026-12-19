param([string]$Architectures = 'arm64-v8a,x86_64')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$cargo = Join-Path $HOME '.cargo/bin/cargo.exe'
if (!(Test-Path $cargo)) { throw 'Rust is required. Install the approved Rust toolchain and Android targets before building.' }
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $HOME 'Android/Sdk' }
$ndk = Join-Path $sdk 'ndk/27.1.12297006/toolchains/llvm/prebuilt/windows-x86_64/bin'
$map = @{
 'arm64-v8a' = @('aarch64-linux-android','aarch64-linux-android24-clang.cmd')
 'x86_64' = @('x86_64-linux-android','x86_64-linux-android24-clang.cmd')
 'armeabi-v7a' = @('armv7-linux-androideabi','armv7a-linux-androideabi24-clang.cmd')
 'x86' = @('i686-linux-android','i686-linux-android24-clang.cmd')
}
foreach ($abi in $Architectures.Split(',')) {
 if (!$map.ContainsKey($abi)) { throw "Unsupported ABI $abi" }
 $target, $compiler = $map[$abi]
 $linker = Join-Path $ndk $compiler
 if (!(Test-Path $linker)) { throw "Missing NDK compiler $linker" }
 $variable = 'CARGO_TARGET_' + $target.Replace('-','_').ToUpper() + '_LINKER'
 [Environment]::SetEnvironmentVariable($variable, $linker, 'Process')
 & $cargo build --manifest-path "$root/backend/Cargo.toml" --target $target --release
 if ($LASTEXITCODE -ne 0) { throw "Rust build failed for $abi" }
 $dest = "$root/modules/priority-alerts/android/build/rustJniLibs/$abi"
 New-Item -ItemType Directory -Force $dest | Out-Null
 Copy-Item -LiteralPath "$root/backend/target/$target/release/libpriority_backend.so" -Destination $dest
}
