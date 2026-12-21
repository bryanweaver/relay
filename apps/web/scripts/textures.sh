#!/bin/sh
# Rebuild the globe textures from the 8K Solar System Scope maps (CC BY 4.0).
# usage: textures.sh <dir with daymap.jpg nightmap.jpg clouds.jpg>
# Needs ffmpeg, cwebp and network access for npx (sharp-cli). earth-data packs R = city lights, G = clouds, B = water.
set -e
out="$(cd "$(dirname "$0")/../public" && pwd)"
cd "$1"
water='255*clip((b(X,Y)-1.25*r(X,Y)-4)/14,0,1)*lt(r(X,Y),60)'
make_maps() {
  size="scale=$1:$2:flags=lanczos"
  ffmpeg -v error -y -i nightmap.jpg -i clouds.jpg -i daymap.jpg -filter_complex \
    "[0:v]$size,format=gray[r];[1:v]$size,format=gray[g];[2:v]$size,format=gbrp,geq=r='$water':g='$water':b='$water',format=gray[b];[g][b][r]mergeplanes=0x001020:gbrp" \
    -frames:v 1 "data$3.png"
  ffmpeg -v error -y -i daymap.jpg -vf "$size" "day$3.png"
  cwebp -quiet -q 80 -m 6 "day$3.png" -o "$out/earth$3.webp"
}
make_maps 4096 2048 ''
make_maps 1024 512 -low
# Channels hold unrelated data, so both encoders keep full chroma resolution.
# JPEG blocks show up close; the startup level stays JPEG for decode speed.
npx --yes sharp-cli@5 -i data.png -o "$out/earth-data.avif" -f avif -q 48 --chromaSubsampling 4:4:4
ffmpeg -v error -y -i data-low.png -pix_fmt yuvj444p -q:v 12 "$out/earth-data-low.jpg"
