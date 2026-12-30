#!/usr/bin/env bash
# 合併配音、可選背景音樂與燒錄字幕：
#   bash mux.sh <video.mp4> <voice.m4a|-> <subs.srt|-> <final.mp4>
# 背景音樂（選填）：
#   BGM=music.mp3 BGM_VOL=0.12 BGM_FADE=1.5 bash mux.sh out.mp4 voice.m4a subs.srt final.mp4
set -euo pipefail
# 配音比影片長會中止；比影片短則補靜音，成品長度等於影片。
# 燒字幕需要 libass：PATH 的 ffmpeg 沒有時，自動改用 Homebrew 的 ffmpeg-full；也可設 FFMPEG 指定。
VIDEO="$1"; VOICE="${2:--}"; SUBS="${3:--}"; OUT="$4"
BGM="${BGM:-}"
BGM_VOL="${BGM_VOL:-0.12}"
BGM_FADE="${BGM_FADE:-1.5}"
FFMPEG="${FFMPEG:-ffmpeg}"
dur() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
has_subs() { "$1" -hide_banner -h filter=subtitles 2>&1 | grep '^Filter subtitles' >/dev/null; }
if [ "$SUBS" != "-" ] && ! has_subs "$FFMPEG"; then
  for f in /opt/homebrew/opt/ffmpeg-full/bin/ffmpeg /usr/local/opt/ffmpeg-full/bin/ffmpeg; do
    if [ -x "$f" ] && has_subs "$f"; then FFMPEG="$f"; break; fi
  done
fi
if [ "$SUBS" != "-" ] && ! has_subs "$FFMPEG"; then
  echo "錯誤: 這個 ffmpeg 沒有 subtitles 濾鏡（缺 libass）。macOS: brew install ffmpeg-full" >&2
  exit 1
fi
V=$(dur "$VIDEO")
if [ "$VOICE" != "-" ]; then
  A=$(dur "$VOICE")
  if awk "BEGIN{exit !($A > $V + 0.05)}"; then
    echo "錯誤: 配音 ${A}s 比影片 ${V}s 長，結尾會被切掉。加長 CONFIG.duration 重新渲染。" >&2
    exit 1
  fi
fi
ARGS=(-y -i "$VIDEO")
IDX=1
VOICE_IDX=""
BGM_IDX=""
if [ "$VOICE" != "-" ]; then ARGS+=(-i "$VOICE"); VOICE_IDX="$IDX"; IDX=$((IDX + 1)); fi
if [ -n "$BGM" ]; then ARGS+=(-stream_loop -1 -i "$BGM"); BGM_IDX="$IDX"; IDX=$((IDX + 1)); fi

if [ "$SUBS" != "-" ]; then
  FONT="PingFang TC"
  [ "$(uname)" = "Linux" ] && FONT="Noto Sans TC"
  # 直式放在範本標題上方，也避開 Shorts 底部介面；橫式貼近底部。用 MARGINV 覆寫（畫面高 = 288）。
  IFS=, read -r W H < <(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "$VIDEO")
  if [ "$H" -gt "$W" ]; then MARGIN=100; else MARGIN=20; fi
  MARGIN="${MARGINV:-$MARGIN}"
  ARGS+=(-vf "subtitles=$SUBS:force_style='FontName=$FONT,FontSize=13,PrimaryColour=&HFFFFFF,OutlineColour=&H80000000,BorderStyle=1,Outline=2,Alignment=2,MarginV=$MARGIN'")
fi

ARGS+=(-c:v libx264 -pix_fmt yuv420p -crf 18)

FADE_OUT_START=$(awk "BEGIN{s = $V - $BGM_FADE; print (s < 0 ? 0 : s)}")
if [ -n "$VOICE_IDX" ] && [ -n "$BGM_IDX" ]; then
  ARGS+=(-filter_complex "[${VOICE_IDX}:a]apad[va];[${BGM_IDX}:a]atrim=0:${V},asetpts=PTS-STARTPTS,volume=${BGM_VOL},afade=t=in:st=0:d=${BGM_FADE},afade=t=out:st=${FADE_OUT_START}:d=${BGM_FADE}[ba];[va][ba]amix=inputs=2:duration=first:dropout_transition=2[aout]" -map 0:v -map "[aout]" -c:a aac -shortest)
elif [ -n "$VOICE_IDX" ]; then
  ARGS+=(-map 0:v -map "${VOICE_IDX}:a" -af apad -c:a aac -shortest)
elif [ -n "$BGM_IDX" ]; then
  ARGS+=(-filter_complex "[${BGM_IDX}:a]atrim=0:${V},asetpts=PTS-STARTPTS,volume=${BGM_VOL},afade=t=in:st=0:d=${BGM_FADE},afade=t=out:st=${FADE_OUT_START}:d=${BGM_FADE}[aout]" -map 0:v -map "[aout]" -c:a aac -shortest)
else
  ARGS+=(-an)
fi

ARGS+=("$OUT")
"$FFMPEG" "${ARGS[@]}"
echo "完成: $OUT"
