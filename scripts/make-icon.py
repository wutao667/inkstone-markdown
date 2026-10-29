from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1]
image = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((8, 8, 248, 248), radius=52, fill='#3d705d')
draw.polygon([(53, 64), (113, 64), (128, 76), (143, 64), (203, 64), (203, 188), (145, 188), (128, 200), (111, 188), (53, 188)], fill='#f4f5e9')
draw.line([(128, 79), (128, 189)], fill='#3d705d', width=7)
for y in (96, 119, 142):
    draw.line([(70, y), (108, y)], fill='#a9bcaa', width=5)
    draw.line([(148, y), (186, y)], fill='#a9bcaa', width=5)
image.save(root / 'electron' / 'app.ico', sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
image.save(root / 'electron' / 'app.png')
