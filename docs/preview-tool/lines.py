# usage: python lines.py picture.png ...   counts ruled straight lines, 140 pixels or longer, in full-window pictures.
# Fails above 15 a picture on average: version 1.0.2, whose rays its owner saw as ruled lines, has about 50, and the sky
# as it is now 3. The limit lies between the two; every other figure here was set by eye on those same pictures.
import sys
import cv2
import numpy as np

counts = []
for name in sys.argv[1:]:
    grey = cv2.cvtColor(cv2.imread(name), cv2.COLOR_BGR2GRAY).astype(np.float32)
    # What is brighter or darker than both its sides over a few pixels.
    ridge = cv2.GaussianBlur(grey, (0, 0), 1.6) - cv2.GaussianBlur(grey, (0, 0), 6)
    edge = cv2.morphologyEx(((np.abs(ridge) > 1.1) * 255).astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((2, 2), np.uint8))
    found = cv2.HoughLinesP(edge, 1, np.pi / 720, 90, minLineLength=140, maxLineGap=5)
    lines = [] if found is None else [np.hypot(c - a, d - b) for a, b, c, d in found.reshape(-1, 4)]
    counts.append(len(lines))
    print(name, 'lines', len(lines), 'longest', int(max(lines, default=0)))
mean = sum(counts) / len(counts)
print('mean', round(mean, 1), 'too many' if mean > 15 else 'fine')
sys.exit(mean > 15)
