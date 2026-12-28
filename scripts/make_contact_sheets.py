#!/usr/bin/env python3
"""
Generate 5 labeled 4x2 Contact Sheets (S01..S40, mid + end side-by-side/stacked per cell)
=========================================================================================
Reads:
  - renders/autoloop_40/S01_mid.png .. S40_end.png
  - reports/verify_all_40.json (optional enrichment)
  - reports/qa_all_40_dom.json (optional enrichment)

Writes:
  - reports/contact_sheets/sheet_01_S01_S08.jpg
  - reports/contact_sheets/sheet_02_S09_S16.jpg
  - reports/contact_sheets/sheet_03_S17_S24.jpg
  - reports/contact_sheets/sheet_04_S25_S32.jpg
  - reports/contact_sheets/sheet_05_S33_S40.jpg
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(r"d:\TAD")
CAPTURES_DIR = ROOT / "renders" / "autoloop_40"
REPORTS_DIR = ROOT / "reports"
SHEETS_DIR = REPORTS_DIR / "contact_sheets"
VERIFY_JSON = REPORTS_DIR / "verify_all_40.json"
DOM_JSON = REPORTS_DIR / "qa_all_40_dom.json"

SHEET_RANGES = [
    (1, 8, "sheet_01_S01_S08.jpg"),
    (9, 16, "sheet_02_S09_S16.jpg"),
    (17, 24, "sheet_03_S17_S24.jpg"),
    (25, 32, "sheet_04_S25_S32.jpg"),
    (33, 40, "sheet_05_S33_S40.jpg"),
]

COLS = 4
ROWS = 2
CELL_W = 640
IMG_W = 620
IMG_H = 310
HEADER_H = 44
MID_END_GAP = 10
CELL_PAD = 10
CELL_H = HEADER_H + IMG_H * 2 + MID_END_GAP + CELL_PAD * 2
OUTER_PAD = 20
GRID_GAP = 16
BANNER_H = 52

BG_COLOR = (14, 14, 20)
CELL_BG = (22, 22, 30)
BORDER_COLOR = (58, 58, 72)
TEXT_MAIN = (237, 234, 244)
TEXT_MUTED = (148, 145, 166)
BADGE_PASS = (56, 168, 108)
BADGE_WARN = (217, 155, 82)
BADGE_FAIL = (224, 108, 98)


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        r"C:\Windows\Fonts\consola.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ]
    for p in candidates:
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


def fit_cover_or_contain(img: Image.Image, target_w: int, target_h: int) -> Image.Image:
    src_w, src_h = img.size
    scale = min(target_w / max(1, src_w), target_h / max(1, src_h))
    new_w = max(1, int(round(src_w * scale)))
    new_h = max(1, int(round(src_h * scale)))
    resized = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (target_w, target_h), (10, 10, 15))
    ox = (target_w - new_w) // 2
    oy = (target_h - new_h) // 2
    canvas.paste(resized, (ox, oy))
    return canvas


def load_optional_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


def main() -> int:
    SHEETS_DIR.mkdir(parents=True, exist_ok=True)
    verify_data = load_optional_json(VERIFY_JSON)
    dom_data = load_optional_json(DOM_JSON)

    verify_by_code = {
        s["code"]: s for s in (verify_data.get("scenarios") or []) if isinstance(s, dict) and "code" in s
    }
    dom_by_code = dom_data.get("scenarios") or {}

    font_banner = load_font(22)
    font_title = load_font(15)
    font_sub = load_font(12)
    font_tag = load_font(11)

    sheet_w = OUTER_PAD * 2 + COLS * CELL_W + (COLS - 1) * GRID_GAP
    sheet_h = OUTER_PAD * 2 + BANNER_H + ROWS * CELL_H + (ROWS - 1) * GRID_GAP

    missing_imgs: list[str] = []
    written: list[tuple[Path, int]] = []

    for start_idx, end_idx, filename in SHEET_RANGES:
        sheet = Image.new("RGB", (sheet_w, sheet_h), BG_COLOR)
        draw = ImageDraw.Draw(sheet)

        title_text = (
            f"TAIWAN TAD 40-SCENARIO CONTACT SHEET  |  S{start_idx:02d} - S{end_idx:02d}  "
            f"(4x2 GRID: TOP=MID FRAME, BOTTOM=END FRAME)"
        )
        draw.text((OUTER_PAD, OUTER_PAD + 10), title_text, fill=TEXT_MAIN, font=font_banner)

        for local_i, num in enumerate(range(start_idx, end_idx + 1)):
            code = f"S{num:02d}"
            col = local_i % COLS
            row = local_i // COLS
            cx = OUTER_PAD + col * (CELL_W + GRID_GAP)
            cy = OUTER_PAD + BANNER_H + row * (CELL_H + GRID_GAP)

            draw.rectangle(
                [cx, cy, cx + CELL_W - 1, cy + CELL_H - 1],
                fill=CELL_BG,
                outline=BORDER_COLOR,
                width=1,
            )

            v_info = verify_by_code.get(code, {})
            d_info = dom_by_code.get(code, {})
            bp = str(v_info.get("blueprint_id", "-"))
            weather = str(v_info.get("weather", "-"))
            tod = str(v_info.get("tod", "-"))
            dur = d_info.get("durationSec")
            dur_str = f"{dur:.1f}s" if isinstance(dur, (int, float)) else "-"

            v_ok = v_info.get("passed", True)
            d_stat = str(d_info.get("status", "PASS"))
            if not v_ok or d_stat == "FAIL":
                badge_txt = "FAIL"
                badge_col = BADGE_FAIL
            elif d_stat == "WARN":
                badge_txt = "WARN"
                badge_col = BADGE_WARN
            else:
                badge_txt = "PASS"
                badge_col = BADGE_PASS

            # Header text
            draw.text((cx + CELL_PAD, cy + 7), f"{code}  {bp[:26]}", fill=TEXT_MAIN, font=font_title)
            draw.text(
                (cx + CELL_PAD, cy + 25),
                f"{tod} / {weather} | dur={dur_str} | sig={d_info.get('signalCount', '-')}",
                fill=TEXT_MUTED,
                font=font_sub,
            )

            # Status pill top-right
            pill_w = 56
            pill_x0 = cx + CELL_W - CELL_PAD - pill_w
            pill_y0 = cy + 9
            draw.rectangle([pill_x0, pill_y0, pill_x0 + pill_w, pill_y0 + 22], fill=badge_col)
            draw.text((pill_x0 + 11, pill_y0 + 4), badge_txt, fill=(10, 10, 14), font=font_tag)

            # MID & END images
            for slot_i, (suffix, label_prefix) in enumerate([("mid", "MID"), ("end", "END")]):
                img_path = CAPTURES_DIR / f"{code}_{suffix}.png"
                ix = cx + CELL_PAD
                iy = cy + HEADER_H + CELL_PAD + slot_i * (IMG_H + MID_END_GAP)
                if img_path.exists():
                    with Image.open(img_path) as raw_im:
                        fitted = fit_cover_or_contain(raw_im.convert("RGB"), IMG_W, IMG_H)
                    sheet.paste(fitted, (ix, iy))
                else:
                    missing_imgs.append(img_path.name)
                    draw.rectangle([ix, iy, ix + IMG_W, iy + IMG_H], fill=(32, 18, 22), outline=BADGE_FAIL)
                    draw.text((ix + 16, iy + IMG_H // 2 - 8), f"MISSING {img_path.name}", fill=BADGE_FAIL, font=font_title)

                # Corner frame label overlay
                sec_val = d_info.get("midSec") if suffix == "mid" else d_info.get("durationSec")
                tag_lbl = f" {label_prefix} {sec_val:.1f}s " if isinstance(sec_val, (int, float)) else f" {label_prefix} "
                draw.rectangle([ix + 6, iy + 6, ix + 98, iy + 24], fill=(10, 10, 16))
                draw.text((ix + 9, iy + 8), tag_lbl, fill=TEXT_MAIN, font=font_tag)

        out_path = SHEETS_DIR / filename
        sheet.save(out_path, format="JPEG", quality=88, optimize=True)
        written.append((out_path, out_path.stat().st_size))
        print(f"Wrote {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")

    if missing_imgs:
        print(f"WARNING: {len(missing_imgs)} missing frame images: {missing_imgs[:10]}")
        return 1
    print(f"Generated {len(written)}/5 4x2 contact sheets cleanly.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
