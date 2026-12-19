#!/bin/sh
# Encodes the mixed recordings (record-demo.js, then mix-demo.js). Site: 1080p WebM + MP4 + poster. Social: vertical MP4.
set -e
T=$(node -e "console.log(require('os').tmpdir())")
OUT=$(dirname "$0")/../assets/video
W="$T/cleansheet-demo-wide-mixed.webm"
ffmpeg -v error -y -i "$W" -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart "$OUT/cleansheet-demo.mp4"
ffmpeg -v error -y -i "$W" -c:v libvpx-vp9 -b:v 0 -crf 40 -row-mt 1 -c:a libopus -b:a 80k "$OUT/cleansheet-demo.webm"
ffmpeg -v error -y -ss 20 -i "$W" -frames:v 1 -vf scale=1280:-1 -q:v 4 "$OUT/cleansheet-demo-poster.jpg"
ffmpeg -v error -y -i "$T/cleansheet-demo-tall-mixed.webm" -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart "$T/cleansheet-demo-vertical.mp4"
echo "Vertical cut for social: $T/cleansheet-demo-vertical.mp4"
