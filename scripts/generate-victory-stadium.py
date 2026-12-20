# Generates public/victory-cup/stadium.svg (Victory Cup – Season 2 presentation background).
# Run: python3 scripts/generate-victory-stadium.py public/victory-cup/stadium.svg
import math, random, sys
random.seed(7)
W, H = 1600, 900
o = []
a = o.append
a(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">')
a('''<defs>
<radialGradient id="sky" cx="800" cy="160" r="1050" gradientUnits="userSpaceOnUse">
 <stop offset="0" stop-color="#3a2810"/><stop offset=".28" stop-color="#1c140b"/><stop offset=".62" stop-color="#0c0907"/><stop offset="1" stop-color="#040304"/></radialGradient>
<linearGradient id="canopy" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17120c"/><stop offset="1" stop-color="#0a0807"/></linearGradient>
<linearGradient id="rim" x1="0" x2="1"><stop offset="0" stop-color="#6b4d18" stop-opacity="0"/><stop offset=".2" stop-color="#d9a441"/><stop offset=".5" stop-color="#ffe3a0"/><stop offset=".8" stop-color="#d9a441"/><stop offset="1" stop-color="#6b4d18" stop-opacity="0"/></linearGradient>
<linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe2a6" stop-opacity=".16"/><stop offset=".5" stop-color="#f0b860" stop-opacity=".045"/><stop offset="1" stop-color="#f0b860" stop-opacity="0"/></linearGradient>
<linearGradient id="beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffcf78" stop-opacity=".16"/><stop offset=".55" stop-color="#e9a94a" stop-opacity=".04"/><stop offset="1" stop-color="#e9a94a" stop-opacity="0"/></linearGradient>
<radialGradient id="field" cx="800" cy="700" r="900" gradientUnits="userSpaceOnUse" gradientTransform="matrix(1 0 0 .36 0 448)">
 <stop offset="0" stop-color="#3b3216"/><stop offset=".35" stop-color="#211d0e"/><stop offset=".75" stop-color="#110f09"/><stop offset="1" stop-color="#070605"/></radialGradient>
<linearGradient id="pitch" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a6a32" stop-opacity=".14"/><stop offset="1" stop-color="#b98d45" stop-opacity=".36"/></linearGradient>
<linearGradient id="troph" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffd98a" stop-opacity=".22"/><stop offset=".25" stop-color="#e8b65a" stop-opacity=".38"/><stop offset=".5" stop-color="#fff0c8" stop-opacity=".62"/><stop offset=".75" stop-color="#e8b65a" stop-opacity=".38"/><stop offset="1" stop-color="#ffd98a" stop-opacity=".22"/></linearGradient>
<radialGradient id="lamp" r=".5"><stop offset="0" stop-color="#fffaf0"/><stop offset=".25" stop-color="#ffe6b0" stop-opacity=".85"/><stop offset="1" stop-color="#f0b050" stop-opacity="0"/></radialGradient>
<radialGradient id="halo" cx="800" cy="330" r="420" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffcf7a" stop-opacity=".30"/><stop offset=".45" stop-color="#d8962f" stop-opacity=".08"/><stop offset="1" stop-color="#d8962f" stop-opacity="0"/></radialGradient>
<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter>
<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>''')
a(f'<rect width="{W}" height="{H}" fill="url(#sky)"/>')
# light haze behind trophy
a('<rect width="1600" height="900" fill="url(#halo)"/>')

# --- stand bowl: terraced tiers as concentric arcs (seat rows dashed) ---
cx, cy = 800, 700
def arc(rx, ry, y0):
    # upper half ellipse from left to right
    return f'M{cx-rx} {cy} A{rx} {ry} 0 0 1 {cx+rx} {cy}'
tiers = [(1180, 470), (1120, 430), (1060, 392), (1000, 356)]
# solid stand mass
a(f'<path d="{arc(1240,520,0)} L{cx+1240} {H} L{cx-1240} {H}Z" fill="#0e0b08"/>')
for i, (rx, ry) in enumerate(tiers):
    a(f'<path d="{arc(rx,ry,0)} L{cx+rx} {H} L{cx-rx} {H}Z" fill="{["#120e0a","#0f0c09","#130f0a","#0e0b08"][i]}"/>')
# seat rows
rx, ry = 1235, 515
n = 0
while ry > 300:
    dash = "5 4" if n % 2 else "3 5"
    op = 0.10 + 0.10 * (1 - (ry - 300) / 215)
    a(f'<path d="{arc(rx,ry,0)}" fill="none" stroke="#c48a33" stroke-opacity="{op:.2f}" stroke-width="2.2" stroke-dasharray="{dash}"/>')
    rx -= 8.4; ry -= 7.2; n += 1
# tier edges (gold lip lines)
for rx, ry in tiers:
    a(f'<path d="{arc(rx,ry,0)}" fill="none" stroke="#e3ad55" stroke-opacity=".35" stroke-width="1.6"/>')
# vomitories (entrance gaps) as darker radial wedges
for ang in [-62, -38, -14, 14, 38, 62]:
    t = math.radians(90 + ang)
    x1, y1 = cx + 1180 * math.cos(t), cy - 470 * math.sin(t)
    x2, y2 = cx + 1000 * math.cos(t), cy - 356 * math.sin(t)
    a(f'<path d="M{x1:.0f} {y1:.0f} L{x2:.0f} {y2:.0f}" stroke="#050403" stroke-width="14" stroke-linecap="square" opacity=".85"/>')
# crowd lights: sparse warm dots inside the bowl band
for _ in range(260):
    t = random.uniform(0.08, math.pi - 0.08)
    k = random.uniform(0, 1)
    rxx, ryy = 1000 + 230 * k, 356 + 160 * k
    x, y = cx + rxx * math.cos(t), cy - ryy * math.sin(t)
    if y > 700: continue
    r = random.choice([0.9, 1.1, 1.4])
    col = random.choice(["#ffe7b5", "#ffd27a", "#fff6e0", "#f3a94a"])
    a(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r}" fill="{col}" opacity="{random.uniform(.25,.7):.2f}"/>')

# --- trophy silhouette, centred, behind the field (subtle) ---
tx, ty = 800, 205
SC = 0.82  # top of cup
cup = (f'M{tx-118} {ty} L{tx+118} {ty} C{tx+118} {ty+120} {tx+70} {ty+190} {tx+22} {ty+212} '
       f'L{tx+16} {ty+262} C{tx+16} {ty+282} {tx+46} {ty+292} {tx+62} {ty+300} L{tx+62} {ty+318} '
       f'L{tx+92} {ty+318} L{tx+92} {ty+360} L{tx-92} {ty+360} L{tx-92} {ty+318} L{tx-62} {ty+318} L{tx-62} {ty+300} '
       f'C{tx-46} {ty+292} {tx-16} {ty+282} {tx-16} {ty+262} L{tx-22} {ty+212} C{tx-70} {ty+190} {tx-118} {ty+120} {tx-118} {ty} Z')
handles = (f'M{tx-114} {ty+30} C{tx-196} {ty+26} {tx-196} {ty+128} {tx-84} {ty+150} '
           f'M{tx+114} {ty+30} C{tx+196} {ty+26} {tx+196} {ty+128} {tx+84} {ty+150}')
a(f'<g transform="translate({tx} {ty}) scale({SC}) translate({-tx} {-ty})" filter="url(#glow)" opacity=".6"><path d="{cup}" fill="#24190b" fill-opacity=".7" stroke="url(#troph)" stroke-width="3.5"/>'
  f'<path d="{handles}" fill="none" stroke="url(#troph)" stroke-width="9" stroke-linecap="round"/>'
  f'<path d="M{tx-104} {ty+18} L{tx+104} {ty+18}" stroke="#ffe3a0" stroke-opacity=".22" stroke-width="2"/>'
  f'<path d="M{tx-40} {ty+30} C{tx-44} {ty+110} {tx-24} {ty+170} {tx-6} {ty+196}" fill="none" stroke="#fff1cc" stroke-opacity=".18" stroke-width="6" stroke-linecap="round"/></g>')

# --- the ground: dark amber field with concentric mowing rings, gold boundary ---
a('<ellipse cx="800" cy="905" rx="1120" ry="330" fill="url(#field)"/>')
for i, (rx, ry) in enumerate([(1040, 300), (920, 262), (800, 226), (680, 190), (560, 154), (440, 118)]):
    a(f'<ellipse cx="800" cy="905" rx="{rx}" ry="{ry}" fill="none" stroke="#e8c070" stroke-opacity="{.025 if i % 2 else .045}" stroke-width="{34 - i*3}"/>')
a('<ellipse cx="800" cy="905" rx="1075" ry="314" fill="none" stroke="#f2c46c" stroke-opacity=".55" stroke-width="2.4" stroke-dasharray="10 7"/>')
a('<ellipse cx="800" cy="905" rx="380" ry="104" fill="none" stroke="#fff3d8" stroke-opacity=".12" stroke-width="1.4"/>')
# pitch in perspective
a('<path d="M776 640 L824 640 L878 900 L722 900 Z" fill="url(#pitch)"/>')
for y, hw in [(858, 82)]:
    a(f'<path d="M{800-hw} {y} L{800+hw} {y}" stroke="#fff6e2" stroke-opacity=".55" stroke-width="2"/>')

# --- floodlight beams: from the roof bank, fanning down onto the centre ---
a('<g filter="url(#soft)">')
for x0 in [260, 560, 1040, 1340]:
    tgt = 800 + (x0 - 800) * 0.25
    a(f'<path d="M{x0-26} 118 L{x0+26} 118 L{tgt+170} 900 L{tgt-170} 900 Z" fill="url(#cone)"/>')
# searchlights from the lower corners crossing above the trophy
a('<path d="M40 900 L120 900 L980 -40 L880 -40 Z" fill="url(#beam)"/>')
a('<path d="M1480 900 L1560 900 L720 -40 L620 -40 Z" fill="url(#beam)"/>')
a('</g>')

# --- cantilever roof canopy across the top with a continuous lamp bank ---
a('<path d="M-40 120 Q800 -20 1640 120 L1640 150 Q800 18 -40 150 Z" fill="url(#canopy)"/>')
a('<path d="M-40 150 Q800 18 1640 150" fill="none" stroke="url(#rim)" stroke-width="2.6"/>')
a('<path d="M-40 0 L1640 0 L1640 124 Q800 -16 -40 124 Z" fill="#050405"/>')
# truss struts under the roof

def q(t):
    x = (1-t)**2*-40 + 2*(1-t)*t*800 + t*t*1640
    y = (1-t)**2*150 + 2*(1-t)*t*18 + t*t*150
    return x, y
for i in range(36):
    x, y = q((i + 0.5) / 36)
    a(f'<circle cx="{x:.1f}" cy="{y+6:.1f}" r="30" fill="url(#lamp)" opacity=".45"/>')
    a(f'<rect x="{x-8:.1f}" y="{y+2:.1f}" width="16" height="6" rx="2" fill="#fff4dc"/>')
# --- floating gold dust ---
for _ in range(90):
    x, y = random.uniform(0, W), random.uniform(160, 760)
    a(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{random.choice([0.8,1.2,1.6,2.2])}" fill="#ffd98a" opacity="{random.uniform(.08,.45):.2f}"/>')
a('</svg>')
open(sys.argv[1], "w").write("\n".join(o))
