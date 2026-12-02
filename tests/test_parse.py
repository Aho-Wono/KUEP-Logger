"""スライサー画面の文字からの読み取り（site/js/parse.js）"""
import pytest

# 添付のスクリーンショット（Bambu Studio、P1S、Generic PETG）を OCR したときに出そうな文字
SAMPLE = """\
= ファイル v * Swerve_v1_unit4_StairMoutSpacer
プリンター スライス結果
Bambu Lab P1S 配色 フィラメント
フィラメント モデル サポート 合計
ノズル 1 26.53 m 2.25 m 28.78 m
直径 0.4 流量 標準 81.04 g 6.87 g 87.91 g
フィラメント交換回数: 0
コスト: 2.64
1 Generic PETG 予想時間
準備時間: 6m16s
モデル造形時間: 3h39m
合計時間: 3h46m
349
69.80
Swerve_v2_drive_3DP_ODriveMount
"""


@pytest.fixture
def parse(page, base_url):
    page.goto(f"{base_url}/tests/js/blank.html")

    def run(text):
        return page.evaluate("async (t) => (await import('/site/js/parse.js')).parseSlicerText(t)", text)
    return run


def test_sample(parse):
    r = parse(SAMPLE)
    assert r["grams"] == 87.91
    assert r["meters"] == 28.78
    assert r["printMinutes"] == 3 * 60 + 46
    assert r["filamentType"] == "PETG"
    assert r["filamentBrand"] == "Generic"
    assert r["printer"] == "Bambu Lab P1S"
    assert r["nozzle"] == 0.4
    assert r["fileName"] == "Swerve_v1_unit4_StairMoutSpacer"


def test_without_total_line_uses_longest(parse):
    # 日本語が化けて「合計時間」が読めなくても、一番長い時間を取る
    r = parse("xx: 6m16s\nyy: 3h39m\nzz: 3h46m\n81,04 g 6,87 g 87,91 g")
    assert r["printMinutes"] == 226
    assert r["grams"] == 87.91


def test_lengths_are_not_minutes(parse):
    r = parse("26.53 m 2.25 m 28.78 m")
    assert "printMinutes" not in r
    assert r["meters"] == 28.78


def test_multi_material_and_variants(parse):
    r = parse("Bambu PLA Basic\nBambu PETG HF\nBambu Lab X1 Carbon\n1d2h5m")
    assert r["filamentType"] == "PLA+PETG"
    assert r["filamentBrand"] == "Bambu Basic"
    assert r["printer"] == "Bambu Lab X1C"
    assert r["printMinutes"] == 24 * 60 + 125


def test_nothing(parse):
    assert parse("hello world") == {}


def test_minutes_helpers(page, base_url):
    page.goto(f"{base_url}/tests/js/blank.html")
    r = page.evaluate("""async () => {
      const p = await import('/site/js/parse.js');
      return [p.parseMinutes('3h46m'), p.parseMinutes('226'), p.parseMinutes('3:46'), p.parseMinutes('45m'),
              p.parseMinutes(''), String(p.parseMinutes('abc')), p.formatMinutes(226), p.formatMinutes(45)];
    }""")
    assert r == [226, 226, 226, 45, "", "NaN", "3h46m", "45m"]


def test_dropped_decimal_points(parse):
    # 実際の OCR で出た形: 小数点が落ちる、h が n になる
    r = parse("2653 m 225m 28.78 m 349\n81.04g 687g 8791g ion\nEFILERER: 3n39m\n6m16s")
    assert r["grams"] == 87.91
    assert r["meters"] == 28.78
    assert r["printMinutes"] == 219
