#!/bin/sh
# generate.sh [OUT_DIR]: the 60 s test clip the video journey plays, as a fast-start
# MP4 and an HLS VOD stream cut from it (default OUT_DIR: .local/media-fixture).
# 1920x1080, 30 fps, H.264 High@4.1 yuv420p, AAC-LC 48 kHz stereo, a keyframe every
# 2 s and a large burned-in media time, so a screenshot shows which time is on screen.
set -eu
out=${1:-$(dirname "$0")/../../.local/media-fixture}
mkdir -p "$out/hls"
cd "$out"
font=/System/Library/Fonts/Menlo.ttc
[ -f "$font" ] || font=/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf
ffmpeg -hide_banner -loglevel error -y \
  -f lavfi -i "testsrc2=size=1920x1080:rate=30:duration=60" \
  -f lavfi -i "sine=frequency=440:sample_rate=48000:duration=60" \
  -filter_complex "[0:v]drawtext=fontfile=$font:text='%{pts\:hms}':fontsize=200:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=24:x=(w-text_w)/2:y=(h-text_h)/2,format=yuv420p[v];[1:a]aformat=channel_layouts=stereo[a]" \
  -map "[v]" -map "[a]" \
  -c:v libx264 -profile:v high -level:v 4.1 -pix_fmt yuv420p -preset medium \
  -b:v 3500k -maxrate 4000k -bufsize 8000k -g 60 -keyint_min 60 -sc_threshold 0 \
  -c:a aac -b:a 128k -ar 48000 -ac 2 -t 60 -movflags +faststart clip.mp4
ffmpeg -hide_banner -loglevel error -y -i clip.mp4 -c copy -f hls \
  -hls_time 6 -hls_playlist_type vod -hls_flags independent_segments \
  -hls_segment_type mpegts -hls_segment_filename 'hls/seg_%03d.ts' hls/index.m3u8
echo "media in $(pwd): clip.mp4 and hls/index.m3u8"
