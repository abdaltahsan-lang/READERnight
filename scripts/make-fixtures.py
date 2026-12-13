from pathlib import Path
from PIL import Image, ImageDraw

out = Path("tests/fixtures")
out.mkdir(parents=True, exist_ok=True)

for i in range(1, 6):
    im = Image.new("RGB", (900, 1300), "white")
    d = ImageDraw.Draw(im)
    d.rectangle((60, 60, 840, 390), outline="black", width=8)
    d.rectangle((60, 430, 410, 810), outline="black", width=8)
    d.rectangle((450, 430, 840, 810), outline="black", width=8)
    d.rectangle((60, 850, 840, 1240), outline="black", width=8)
    d.text((95, 110), f"Fixture comic page {i}", fill="black")
    d.text((95, 500), "Speech bubble text", fill="black")
    d.text((485, 500), "Another panel", fill="black")
    d.text((95, 920), "Bottom narration", fill="black")
    im.save(out / f"comic-{i:03}.png")
print("Created image fixtures in tests/fixtures.")