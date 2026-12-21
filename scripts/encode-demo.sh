#!/bin/sh
# Encodes the mixed recordings (record-demo.js, then mix-demo.js). Site: 1080p WebM + MP4 + poster. Social: vertical MP4.
set -e
T=$(node -e "console.log(require('os').tmpdir())")
OUT=$(dirname "$0")/../assets/video
W="$T/importoro-demo-wide-mixed.webm"
ffmpeg -v error -y -i "$W" -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart "$OUT/importoro-demo.mp4"
ffmpeg -v error -y -i "$W" -c:v libvpx-vp9 -b:v 0 -crf 40 -row-mt 1 -c:a libopus -b:a 80k "$OUT/importoro-demo.webm"
ffmpeg -v error -y -ss 10 -i "$W" -frames:v 1 -vf scale=1280:-1 -q:v 4 "$OUT/importoro-demo-poster.jpg"
ffmpeg -v error -y -i "$T/importoro-demo-tall-mixed.webm" -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart "$T/importoro-demo-vertical.mp4"
echo "Vertical cut for social: $T/importoro-demo-vertical.mp4"
