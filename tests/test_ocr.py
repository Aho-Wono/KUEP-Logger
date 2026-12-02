"""実際のスクリーンショットを、画面と同じ Tesseract.js で読む（CDN を読むのでネット接続が要る）"""
import time
from pathlib import Path

import pytest

SAMPLE = Path(__file__).parent / "data" / "bambu_p1s_petg.png"
OUT = Path(__file__).parent / "out"


@pytest.mark.ocr
def test_read_bambu_screenshot(page, base_url):
    page.goto(f"{base_url}/tests/js/blank.html")
    t0 = time.time()
    r = page.evaluate("""async (url) => {
      const blob = await (await fetch(url)).blob();
      const { readScreenshot } = await import('/site/js/ocr.js');
      return await readScreenshot(blob);
    }""", f"{base_url}/tests/data/{SAMPLE.name}")
    OUT.mkdir(exist_ok=True)
    (OUT / "ocr_text.txt").write_text(r["text"], encoding="utf-8")
    print(f"OCR {time.time() - t0:.1f} s", r["values"])
    v = r["values"]
    assert v["grams"] == 87.91
    assert v["meters"] == 28.78
    assert v["printMinutes"] == 226
    assert v["filamentType"] == "PETG"
    assert v["printer"] == "Bambu Lab P1S"
