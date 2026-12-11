#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source_root=$PWD
output=${1:?Provide an absolute output file or a path relative to the repository}
output=$(realpath -m "$output")
zig=${ZIG:-zig}
node_version=24.24.0
work=$(mktemp -d "${TMPDIR:-/tmp}/rainy-installer.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/payload" "$(dirname "$output")"
cp -R migrations public src "$work/payload/"
cp package*.json "$work/payload/"
cp windows/desktop.ps1 "$work/payload/"
npm ci --prefix "$work/payload" --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund
npm pack "node-win-x64@$node_version" --pack-destination "$work" --silent
tar -xOzf "$work/node-win-x64-$node_version.tgz" package/bin/node.exe > "$work/payload/node.exe"
curl -fsSL "https://raw.githubusercontent.com/nodejs/node/v$node_version/LICENSE" -o "$work/payload/NODE-LICENSE.txt"

encode() {
    python3 - "$1" "$work/command.h" <<'PY'
from pathlib import Path
import base64,sys
src,path = map(Path,sys.argv[1:])
value=base64.b64encode(src.read_text(encoding='utf-8').encode('utf-16le')).decode()
lines='\n'.join('    L"'+value[i:i+100]+'"' for i in range(0,len(value),100))
path.write_text('static const wchar_t encoded_command[] =\n'+lines+';\n')
PY
}
compile() {
    "$zig" cc -target x86_64-windows-gnu -Os -s -Wl,--subsystem,windows -I "$work" \
       "$source_root/windows/bootstrap.c" -luser32 "$@"
}
encode "$source_root/windows/launch.ps1"
compile -o "$work/payload/RainyQR.exe"
(
  cd "$work/payload"
  zip -q -r "$work/payload.zip" .
)
cat > "$work/payload.S" <<ASM
.section .rdata,"dr"
.globl payload_start
.globl payload_end
payload_start:
.incbin "$work/payload.zip"
payload_end:
ASM
encode "$source_root/windows/setup.ps1"
compile -DINSTALLER "$work/payload.S" -o "$output"
file "$output"
