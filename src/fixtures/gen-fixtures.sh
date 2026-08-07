#!/usr/bin/env bash
# Regenerates the metadata test fixtures (gps.jpg, meta.png, meta.webp) from
# scratch. Requires: exiftool, python3, and one of sips/cwebp for WebP.
# Re-runnable; self-verifies at the end (non-zero exit on failure).
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

# All tool preflights BEFORE any deletion, so a missing tool can never wipe
# existing fixtures and then die.
command -v exiftool >/dev/null || { echo "FATAL: exiftool not installed" >&2; exit 1; }
command -v python3 >/dev/null || { echo "FATAL: python3 not installed" >&2; exit 1; }
command -v sips >/dev/null || { echo "FATAL: sips not available (macOS required)" >&2; exit 1; }
# sips on macOS decodes but cannot ENCODE WebP, so cwebp is the effective
# encoder (the try-sips-first logic below is kept in case that changes).
command -v cwebp >/dev/null || { echo "FATAL: cwebp not installed (brew install webp)" >&2; exit 1; }

# Clean up the intermediate on ALL exit paths (incl. failures).
trap 'rm -f "$DIR/base.png"' EXIT

# NOTE: the COMMITTED meta.webp was produced by cwebp (sips webp encode fails
# on macOS). Regeneration yields equivalent but NOT bit-identical files
# (exiftool stamps XMPToolkit with its version) — don't regenerate casually;
# Tasks 13-16 depend on the committed bytes.
rm -f gps.jpg meta.png meta.webp base.png

# --- Base image: 8x8 solid-colour RGB PNG, built with struct+zlib (no deps) ---
python3 - <<'PY'
import struct, zlib
w = h = 8
def chunk(typ, data):
    c = typ + data
    return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c))
ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)  # 8-bit RGB
raw = b"".join(b"\x00" + b"\x80\x40\xc0" * w for _ in range(h))
png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", ihdr)
       + chunk(b"IDAT", zlib.compress(raw, 9))
       + chunk(b"IEND", b""))
open("base.png", "wb").write(png)
PY

# --- gps.jpg: JPEG with EXIF GPS + camera tags ---------------------------------
sips -s format jpeg base.png --out gps.jpg >/dev/null
exiftool -overwrite_original -q \
  -GPSLatitude=51.5074 -GPSLatitudeRef=N \
  -GPSLongitude=0.1278 -GPSLongitudeRef=W \
  -Make=TestCam -Model=T1000 \
  -DateTimeOriginal="2026:01:01 12:00:00" \
  -Orientation#=6 \
  -Artist=Test \
  gps.jpg

# --- meta.png: PNG with tEXt comment + XMP + eXIf chunk ------------------------
cp base.png meta.png
exiftool -overwrite_original -q \
  -PNG:Comment="secret note" \
  -XMP:Creator=Test \
  -EXIF:Make=TestCam \
  meta.png

# --- meta.webp: WebP with EXIF + XMP (VP8X flags set) --------------------------
if sips -s format webp base.png --out meta.webp >/dev/null 2>&1 && [ -s meta.webp ]; then
  WEBP_TOOL=sips
elif command -v cwebp >/dev/null; then
  cwebp -quiet base.png -o meta.webp
  WEBP_TOOL=cwebp
else
  echo "FATAL: no WebP encoder (sips failed, cwebp missing)" >&2; exit 1
fi
exiftool -overwrite_original -q \
  -XMP:Creator=Test \
  -EXIF:Make=TestCam \
  meta.webp

# --- Self-verification ---------------------------------------------------------
# -n = numeric tag values (Orientation 6, GPS as decimal degrees) so the
# checks don't depend on exiftool's human-readable formatting/config.
fail=0
check() { # check <file> <grep-pattern> <label>
  if exiftool -G -a -s -n "$1" | grep -q "$2"; then
    echo "ok   $1: $3"
  else
    echo "FAIL $1: $3 (pattern: $2)" >&2; fail=1
  fi
}

check gps.jpg  '\[EXIF\].*GPSLatitude .*51\.5074'     "EXIF GPSLatitude 51.5074"
check gps.jpg  '\[EXIF\].*GPSLongitude .*0\.1278'     "EXIF GPSLongitude 0.1278"
check gps.jpg  '\[EXIF\].*Make.*TestCam'              "EXIF Make"
check gps.jpg  '\[EXIF\].*Model.*T1000'               "EXIF Model"
check gps.jpg  '\[EXIF\].*DateTimeOriginal.*2026:01:01' "EXIF DateTimeOriginal"
check gps.jpg  '\[EXIF\].*Orientation.*: 6$'          "EXIF Orientation=6"
check gps.jpg  '\[EXIF\].*Artist.*Test'               "EXIF Artist"
check meta.png '\[PNG\].*Comment.*secret note'        "tEXt Comment"
check meta.png '\[XMP\].*Creator.*Test'               "XMP Creator"
check meta.png '\[EXIF\].*Make.*TestCam'              "eXIf chunk (EXIF Make)"
check meta.webp '\[XMP\].*Creator.*Test'              "XMP Creator"
check meta.webp '\[EXIF\].*Make.*TestCam'             "EXIF Make"

[ "$fail" -eq 0 ] || { echo "fixture verification FAILED" >&2; exit 1; }
echo "fixtures OK (webp encoder: $WEBP_TOOL)"
