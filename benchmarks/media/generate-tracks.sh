#!/bin/bash
# Extend generate.sh's clip with two tone tracks and WebVTT subtitles.
set -euo pipefail
cd "${1:-$(dirname "$0")/../../.local/media-fixture}"
test -s clip.mp4
test ! -e missing.mp4
mkdir tracks
cd tracks
hls=(-f hls -hls_time 6 -hls_playlist_type vod -hls_flags independent_segments)
ffmpeg -nostdin -v error -i ../clip.mp4 -map 0:v -c copy "${hls[@]}" video.m3u8
for frequency in 440 880; do
 ffmpeg -nostdin -v error -f lavfi -i "sine=frequency=$frequency:sample_rate=48000:duration=60" \
   -ac 2 -c:a aac -b:a 128k "${hls[@]}" "tone$frequency.m3u8"
done
start=$(ffprobe -v error -select_streams v:0 -show_entries stream=start_pts -of csv=p=0 video0.ts | head -1 | tr -dc '0-9')
test -n "$start"
cat > captions.vtt <<EOF
WEBVTT
X-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:$start

00:00:00.000 --> 00:00:06.000
First cue

00:00:06.000 --> 00:00:12.000
Second cue

00:00:12.000 --> 00:00:58.000
Third cue
EOF
cat > captions.m3u8 <<'EOF'
#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:60
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-PLAYLIST-TYPE:VOD
#EXTINF:60.000,
captions.vtt
#EXT-X-ENDLIST
EOF
cat > master.m3u8 <<'EOF'
#EXTM3U
#EXT-X-VERSION:6
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Tone A",LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES,URI="tone440.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Tone B",LANGUAGE="es",DEFAULT=NO,AUTOSELECT=YES,URI="tone880.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="cc",NAME="Cues",LANGUAGE="en",DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,URI="captions.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640029,mp4a.40.2",AUDIO="audio",SUBTITLES="cc"
video.m3u8
EOF
