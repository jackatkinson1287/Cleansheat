#!/bin/sh
# Encodes the recordings from scripts/record-demo.js. Site: 1080p WebM + MP4 + poster. Social: vertical MP4.
set -e
T=$(node -e "console.log(require('os').tmpdir())")
OUT=$(dirname "$0")/../assets/video
ffmpeg -v error -y -i "$T/cleansheet-demo-wide.webm" -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -movflags +faststart -an "$OUT/cleansheet-demo.mp4"
ffmpeg -v error -y -i "$T/cleansheet-demo-wide.webm" -c:v libvpx-vp9 -b:v 0 -crf 40 -row-mt 1 -an "$OUT/cleansheet-demo.webm"
ffmpeg -v error -y -ss 17 -i "$T/cleansheet-demo-wide.webm" -frames:v 1 -vf scale=1280:-1 -q:v 4 "$OUT/cleansheet-demo-poster.jpg"
ffmpeg -v error -y -i "$T/cleansheet-demo-tall.webm" -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p -movflags +faststart -an "$T/cleansheet-demo-vertical.mp4"
echo "Vertical cut for social: $T/cleansheet-demo-vertical.mp4"
