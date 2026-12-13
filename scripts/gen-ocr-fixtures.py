#!/usr/bin/env python3
"""Generate fictional OCR benchmark fixtures (Phase 20).

Renders synthetic NID/passport-style documents with the OFL-licensed Noto
Sans Bengali + Noto Sans fonts, across five controlled variants per template:
clean, rotation (±6°), low contrast, noise, and crop. Output:
tests/fixtures/ocr-images/{set}/{case}.png + manifest.json with expected
field values. Split by TEMPLATE (not transform): templates 0–1 dev,
2–3 test — variants of the same template never cross the split.
All content is fictional (SYNTHETIC watermark on every image).
"""
import json
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tests" / "fixtures" / "ocr-images"
# v2.6.2 FINDING (Prompt 09): regenerated fixtures depend on the exact font
# BUILD available locally — a different Noto Sans Bengali build produces
# different rasterizations and therefore a DIFFERENT benchmark (measured:
# name 19/20 → 9/20 with a substituted build). The committed fixtures are
# therefore FROZEN BENCHMARK INPUTS (like the challenge-200 set); `npm run
# test:ocr` evaluates the frozen set only, and regeneration is an explicit
# maintenance action (`npm run gen:ocr-fixtures`) that creates a new baseline
# which must be committed together with its re-measured report.
# Bengali font: Noto Sans Bengali Regular (hinted TTF) — fetch once with, e.g.
#   curl -sL -o /tmp/NotoSansBengali.ttf \
#     https://github.com/notofonts/notofonts.github.io/raw/main/fonts/NotoSansBengali/hinted/ttf/NotoSansBengali-Regular.ttf
# Generation is DETERMINISTIC for a given font file (v2.6.2 verified: two
# consecutive runs produce byte-identical fixtures).
BENGALI = "/tmp/NotoSansBengali.ttf"
ENGLISH = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"

NAMES_BN = ["আমিনা রহমান", "করিম উদ্দিন", "সাবিনা ইয়াসমিন", "রফিকুল ইসলাম", "মোছাঃ রাহেলা খাতুন", "জাহিদ হোসেন"]
NAMES_EN = ["Amina Rahman", "Karim Uddin", "Sabina Yeasmin", "Rafiqul Islam", "Raheela Khatun", "Zahid Hossain"]
YEARS = ["1990", "1992", "1995", "1998", "2001", "1988"]
MONTHS = ["01", "03", "04", "07", "09", "11"]
DAYS = ["03", "08", "12", "17", "21", "26"]

TEMPLATES = [
    {"kind": "nid", "heading": "জাতীয় পরিচয়পত্র (SYNTHETIC)", "labels": [("নাম", "bn"), ("জন্ম তারিখ", "bn")]},
    {"kind": "nid", "heading": "NATIONAL IDENTITY CARD (SYNTHETIC)", "labels": [("Name", "en"), ("Date of Birth", "en")]},
    {"kind": "nid", "heading": "জাতীয় পরিচয়পত্র (SYNTHETIC)", "labels": [("নাম", "bn"), ("Date of Birth", "en")]},
    {"kind": "passport", "heading": "REPUBLIC OF BANGLADESH — PASSPORT (SYNTHETIC)", "labels": [("Name", "en"), ("Date of Birth", "en")]},
]
VARIANTS = ["clean", "rotated", "low-contrast", "noise", "crop"]


def font(path, size):
    return ImageFont.truetype(path, size)


def render(template_index, variant, case_id):
    rng = random.Random(f"ocr-{case_id}")
    tpl = TEMPLATES[template_index]
    name_bn = rng.choice(NAMES_BN)
    name_en = rng.choice(NAMES_EN)
    dob = f"{rng.choice(YEARS)}-{rng.choice(MONTHS)}-{rng.choice(DAYS)}"
    expected = {}
    lines = [(tpl["heading"], "bn" if "জাতীয়" in tpl["heading"] else "en"), ("SYNTHETIC DEMONSTRATION DOCUMENT — FICTIONAL", "en")]
    for label, script in tpl["labels"]:
        if label in ("নাম", "Name"):
            value = name_bn if script == "bn" else name_en
            expected["name"] = value
        else:
            value = dob
            expected["dob"] = value
        lines.append((f"{label}: {value}", script))
    expected["document_type"] = "NID" if tpl["kind"] == "nid" else "PASSPORT"

    width, height = 640, 360
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    y = 28
    for text, script in lines:
        f = font(BENGALI, 26) if script == "bn" else font(ENGLISH, 24)
        draw.text((40, y), text, fill=(20, 20, 20), font=f)
        y += 52

    if variant == "rotated":
        image = image.rotate(rng.choice([-6, 5]), expand=False, fillcolor="white", resample=Image.BICUBIC)
    elif variant == "low-contrast":
        image = image.point(lambda p: 128 + (p - 128) // 3)
    elif variant == "noise":
        noise = rng.randrange(1 << 30)
        px = image.load()
        for yy in range(0, height, 2):
            for xx in range(0, width, 2):
                if (noise := (noise * 1103515245 + 12345) & 0x7FFFFFFF) % 11 == 0:
                    px[xx, yy] = (185, 185, 185)
    elif variant == "crop":
        image = image.crop((30, 40, width - 40, height - 30))

    path = OUT / case_id / f"{case_id}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)
    return {"id": case_id, "template": template_index, "variant": variant, "expected": expected, "path": str(path.relative_to(ROOT)), "kind": tpl["kind"]}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    index = 0
    for template_index in range(len(TEMPLATES)):
        for variant in VARIANTS:
            case_id = f"ocr-{index:02d}"
            manifest.append(render(template_index, variant, case_id))
            index += 1
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False))
    # Split by TEMPLATE: templates 0–1 dev, 2–3 test.
    dev = [m for m in manifest if m["template"] <= 1]
    test = [m for m in manifest if m["template"] >= 2]
    print(f"generated {len(manifest)} images · dev {len(dev)} · test {len(test)} (template-split, transforms shared)")


if __name__ == "__main__":
    main()
