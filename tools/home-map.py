#!/usr/bin/env python3
"""產生首頁的路線圖 site/skins/metro/{art,art-dark,still,still-dark}.svg。圖是程式畫的，沒有用到別人的素材。
   python3 tools/home-map.py
一站是一章，一條線是 OUTLINE.md 的一部；兩條線共用的站，是內容接得起來的章（例如 Ch8 中斷接到 Ch18 收封包）。
增加章或分部時，改下面的 AT 和 LINES。tutor/test/skin.test.js 會核對章數和分部。
讀者開了「減少動態效果」時，skin.css 改用不會動的 still。"""
import os, re
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../site/skins/metro')
AT = {1: (50, 70), 2: (140, 70), 3: (230, 70), 4: (320, 70), 5: (320, 170), 6: (320, 270), 7: (320, 370), 8: (225, 170), 9: (145, 250), 10: (145, 330),
      11: (420, 170), 12: (520, 170), 13: (600, 250), 14: (600, 345), 15: (600, 430), 16: (520, 510), 17: (420, 510), 18: (120, 170), 19: (50, 280), 20: (50, 390),
      21: (200, 450), 22: (400, 450), 23: (430, 70), 24: (560, 70), 25: (310, 510), 26: (200, 510)}
LINES = [  # (顏色, 路線, 這一部的章, 接到別條線的站)
    ('#d9232e', 'M50 70H320', [1, 2, 3], [4]),
    ('#0a6ed1', 'M320 70V370', [4, 5, 6, 7], []),
    ('#00843d', 'M320 170H225L145 250V330L185 370H320', [8, 9, 10], [5, 7]),
    ('#f5a800', 'M320 170H520L600 250V345', [11, 12, 13], [5, 14]),
    ('#8b3fa8', 'M600 345V430L520 510H420', [14, 15, 16, 17], []),
    ('#c84b08', 'M225 170H120L50 240V390', [18, 19, 20], [8]),
    ('#0a7f88', 'M50 390L110 450H495L600 345', [21, 22], [20, 14]),
    ('#b0307a', 'M320 70H560', [23, 24], [4]),
    ('#7a5c3a', 'M420 510H200', [25, 26], [17]),
]
DARK = {'#BG': '#101317', '#INK': '#f3f5f4', '#RIV': '#1b2a38', '#0a6ed1': '#3d94ff', '#8b3fa8': '#b466d2', '#00843d': '#1fa65a', '#0a7f88': '#22b5c0', '#c84b08': '#f0762e', '#b0307a': '#de5aa8', '#7a5c3a': '#b08d62'}
LIGHT = {'#BG': '#ffffff', '#INK': '#14181f', '#RIV': '#dce9f3'}

s = ['<style>text{font:700 17px Overpass,"Helvetica Neue",Arial,sans-serif;fill:#INK;text-anchor:middle}@media(max-width:420px){text{font-size:20px}}</style>',
     '<path d="M-20 300C90 200 210 330 360 300S480 90 690 130" fill="none" stroke="#RIV" stroke-width="46" stroke-linecap="round"/>']
s += [f'<path d="{d}" fill="none" stroke="{c}" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"/>' for c, d, _, _ in LINES]
change = {n for *_, x in LINES for n in x}
for n, (x, y) in AT.items():
    s.append(f'<circle cx="{x}" cy="{y}" r="{21 if n in change else 17}" fill="#BG" stroke="#INK" stroke-width="{6 if n in change else 4}"/><text x="{x}" y="{y + 6}">{n}</text>')
for i, (c, d, _, _) in enumerate(LINES):
    s.append(f'<g data-run="1"><rect x="-15" y="-5" width="30" height="10" rx="5" fill="#BG" stroke="#INK" stroke-width="2.5"><animateMotion dur="{8 + i * 1.3:.1f}s" begin="{-i * 2.3:.1f}s" repeatCount="indefinite" rotate="auto" keyPoints="0;1;0" keyTimes="0;.5;1" calcMode="spline" keySplines=".4 0 .6 1;.4 0 .6 1" path="{d}"/></rect></g>')
# 車要從站的下面開過去，站號才不會被蓋住
trains = [x for x in s if 'data-run' in x]; rest = [x for x in s if 'data-run' not in x]; at = next(i for i, x in enumerate(rest) if x.startswith('<circle'))
body = '\n'.join(rest[:at] + trains + rest[at:])
for name, colors in (('', LIGHT), ('-dark', DARK)):
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 30 630 520">\n{body}\n</svg>\n'
    for a, b in colors.items(): svg = svg.replace(a, b)
    open(f'{OUT}/art{name}.svg', 'w').write(svg)
    open(f'{OUT}/still{name}.svg', 'w').write(re.sub(r'<g data-run="1">.*?</g>\n', '', svg))
