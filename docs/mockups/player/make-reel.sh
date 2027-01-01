#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/media"
imgs=(l129 l602 l325 l550 l718 l399 l669 l65)
inputs=()
fc=""
for i in $(seq 0 7); do
  inputs+=(-loop 1 -t 6 -framerate 25 -i "${imgs[$i]}.jpg")
  if [ $((i % 2)) -eq 0 ]; then z="1.0+0.0009*on"; x="(iw-iw/zoom)*0.3"; else z="1.12-0.0009*on"; x="(iw-iw/zoom)*0.7"; fi
  fc+="[$i]scale=2560:-2,crop=2560:1440,zoompan=z='$z':d=1:x='$x':y='(ih-ih/zoom)/2':s=1280x720:fps=25,format=yuv420p,setsar=1[c$i];"
done
prev=c0
for k in $(seq 1 7); do
  off=$((5 * k))
  fc+="[$prev][c$k]xfade=transition=fade:duration=1:offset=$off[x$k];"
  prev=x$k
done
fc="${fc%;}"
ffmpeg -v error -y "${inputs[@]}" -f lavfi -t 41 -i anullsrc=r=48000:cl=stereo \
  -filter_complex "$fc" -map "[x7]" -map 8:a -c:v libx264 -preset medium -crf 31 \
  -movflags +faststart -c:a aac -b:a 32k -shortest reel.mp4
ffmpeg -v error -y -i reel.mp4 -vf "fps=1/2,scale=192:108,tile=21x1" -frames:v 1 -q:v 5 reel-sprite.jpg
ffmpeg -v error -y -ss 17 -i reel.mp4 -frames:v 1 -q:v 4 reel-poster.jpg
