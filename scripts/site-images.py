# Site images from the README screenshots: the app window cut out of each
# docs/screenshots/*.png (made by scripts/screenshots.mjs), as JPEG for the web.
# The site's deploy runs this, so the site always shows the current screenshots.
#
#   python3 scripts/site-images.py      (needs Pillow)

from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent
shots = root / 'docs' / 'screenshots'
out = root / 'site' / 'assets' / 'img'

# The window sits at (90, 90), 1600 x 1000, on a 1780 x 1180 sky.
names = {'agents': 'app-window', 'usage': 'usage', 'vault': 'vault', 'settings': 'settings'}
for src, dst in names.items():
    for sfx in ('', '-tr'):
        im = Image.open(shots / f'{src}{sfx}.png').convert('RGB')
        k = im.width / 1780
        box = tuple(round(v * k) for v in (90, 90, 1690, 1090))
        im.crop(box).resize((1600, 1000), Image.LANCZOS).save(out / f'{dst}{sfx}.jpg', quality=86, optimize=True, progressive=True)
        print('wrote', f'site/assets/img/{dst}{sfx}.jpg')
