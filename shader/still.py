# Writes hooks/still.ts: one frame of the sky as a plain drawing, for screens that play no shader.
# python still.py <frame.jpg> <hooks/still.ts>. Rows of color with a blur over them: an aurora has no hard edge to lose.
import sys, numpy as np
from PIL import Image, ImageFilter
COLS, ROWS = 20, 40  # chosen: about 46,000 characters, well under the app's limit of 131,072
im = Image.open(sys.argv[1]).convert('RGB').filter(ImageFilter.MedianFilter(7))
a = np.asarray(im.resize((COLS, ROWS), Image.BOX))
hx = lambda c: '#%02x%02x%02x' % tuple(int(v) for v in c)
defs, rows = [], []
for j in range(ROWS):
    defs.append(f'<linearGradient id="r{j}">' + ''.join(f'<stop offset="{(i + .5) / COLS:.3f}" stop-color="{hx(a[j, i])}"/>' for i in range(COLS)) + '</linearGradient>')
    rows.append(f'<rect x="-8" y="{j * 4 - (8 if j == 0 else 0)}" width="216" height="{4.1 + (8 if j in (0, ROWS - 1) else 0)}" fill="url(#r{j})"/>')
rng = np.random.default_rng(7)
stars = ''.join(f'<circle cx="{rng.uniform(0, 200):.1f}" cy="{rng.uniform(0, 160):.1f}" r="{0.06 + 0.16 * rng.random() ** 4:.2f}" fill="#dfe8ff" opacity="{rng.uniform(.25, .8):.2f}"/>' for _ in range(110))
svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 160" preserveAspectRatio="xMidYMid slice">'
  '<style>@keyframes rise{from{opacity:0}to{opacity:1}}.sky{animation:rise 3s 5s both}</style>'
  '<defs><filter id="b" x="0" y="0" width="1" height="1"><feGaussianBlur stdDeviation="1 3"/></filter>' + ''.join(defs) + '</defs>'
  '<rect width="200" height="160" fill="#060d16"/><g class="sky"><g filter="url(#b)">' + ''.join(rows) + '</g>' + stars + '</g></svg>')
open(sys.argv[2], 'w', newline='\n').write(
  '// Written by shader/still.py from a frame of sky.ts. Shown alone under Reduce Motion, on a phone and on a card too\n'
  '// weak for the shader. It waits 5 seconds, by when the shader has taken over where there is one; with motion\n'
  '// off the app takes the animation out and shows it at once.\n'
  f"export const STILL = '{svg}'\n")
open(sys.argv[1].replace('.jpg', '.html'), 'w').write('<body style="margin:0;background:#000">' + svg.replace('<svg ', '<svg style="width:100vw;height:100vh;display:block" ').replace('3s 5s both', '0s both'))
print(len(svg))
