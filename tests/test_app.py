"""画面の通し（1 画面）: スクショ読み取り → 登録 → 履歴の表 → 選択肢の記憶 → 重なりの警告 → 結果の記録 → 取消 → 管理ページ"""
import re
from pathlib import Path

import pytest

SHOT = Path(__file__).parent / "data" / "bambu_p1s_petg.png"
OUT = Path(__file__).parent / "out"


@pytest.fixture
def app(gas_page, base_url):
    gas_page.goto(f"{base_url}/tests/js/blank.html")
    gas_page.evaluate("() => { __gasReset(); localStorage.clear(); }")
    gas_page.goto(f"{base_url}/site/index.html")
    gas_page.wait_for_selector("#rows .empty:has-text('該当する記録はありません')")
    return gas_page


def events(page):
    return list(page.evaluate("() => __gasState().events").values())


def rows(page):
    return page.locator("#rows tr[data-id]")


@pytest.mark.ocr
def test_full_flow(app, base_url):
    page = app
    assert page.locator("#setup-banner").is_hidden()
    assert page.locator("nav").count() == 0                       # タブは無い
    assert "calendar.google.com" in page.get_attribute("#cal-link", "href")
    for gone in ["#brand", "#nozzle", "#fileName", "#purpose"]:
        assert page.locator(gone).count() == 0
    assert page.locator("#org-select option").all_inner_texts() == ["-（個人）", "＋ 新しい団体を入力"]

    page.select_option("#org-select", "__new__")
    page.fill("#org-new", "ロボコン部")
    page.fill("#name-new", "小野")
    page.fill("#contact", "ono@example.com")
    page.fill("#start", "2026-12-10T13:00")
    page.fill("#note", "部品の試作")

    page.set_input_files("#shot-file", str(SHOT))
    page.wait_for_selector("#ocr-result.ok", timeout=120_000)
    assert page.input_value("#grams") == "87.91"
    assert page.input_value("#meters") == "28.78"
    assert page.input_value("#minutes") == "3h46m"
    assert page.input_value("#material") == "PETG"
    # スクショは機種（P1S）しかわからないので、選んである号機のまま
    assert page.input_value("#printer") == "P1S 1号機"
    assert page.locator("#printer option").all_inner_texts() == ["P1S 1号機", "P1S 2号機", "P2S 3号機", "自由入力"]
    assert "終了 12/10(木) 16:46" in page.inner_text("#end-text")

    page.click("#submit")
    page.wait_for_selector("#form-msg.ok")
    ev = events(page)
    assert len(ev) == 1 and ev[0]["title"] == "[P1S 1号機] 小野（ロボコン部） PETG 87.91g"
    # 同じ画面の履歴の表に出て、連絡先と備考が見える
    page.wait_for_function("document.querySelectorAll('#rows tr[data-id]').length === 1")
    row = rows(page).first.inner_text()
    assert "ono@example.com" in row and "部品の試作" in row and "87.91" in row
    assert "1 件" in page.inner_text("#summary")

    # 次に開くと前回の団体・名前が選ばれていて、団体を選ぶと名前が出る
    page.reload()
    page.wait_for_selector("#rows tr[data-id]")
    assert page.input_value("#org-select") == "ロボコン部"
    assert page.input_value("#name-select") == "小野"
    page.select_option("#org-select", "-")
    assert page.locator("#name-new").is_visible()
    page.fill("#name-new", "個人さん")
    page.fill("#start", "2026-12-10T15:00")
    page.fill("#minutes", "1h")
    page.fill("#grams", "10")
    # その他の種類を入れる → 次から選択肢に出る
    page.select_option("#material", "__new__")
    page.fill("#material-other", "PLA-Silk")
    page.click("#submit")
    page.wait_for_selector("#dlg-conflict[open]")
    assert "小野" in page.inner_text("#conflict-list")
    page.click("#dlg-conflict button[value=force]")
    page.wait_for_selector("#form-msg.ok")
    page.wait_for_function("document.querySelectorAll('#rows tr[data-id]').length === 2")
    assert "PLA-Silk" in page.locator("#material option").all_inner_texts()
    page.reload()
    page.wait_for_selector("#rows tr[data-id]")
    assert "PLA-Silk" in page.locator("#material option").all_inner_texts()

    # 3DP の自由入力 → 次から選択肢に出る
    page.select_option("#printer", "__new__")
    page.fill("#printer-other", "研究室の X1C")
    page.fill("#start", "2026-12-11T10:00")
    page.click("#submit")
    page.wait_for_selector("#form-msg.ok")
    page.wait_for_function("document.querySelectorAll('#rows tr[data-id]').length === 3")
    page.reload()
    page.wait_for_selector("#rows tr[data-id]")
    assert page.input_value("#printer") == "研究室の X1C"        # 前回の 3DP が選ばれている
    assert "研究室の X1C" in page.locator("#printer option").all_inner_texts()
    page.evaluate("() => localStorage.removeItem('kuep.printers')")
    page.reload()
    page.wait_for_selector("#rows tr[data-id]")
    assert "研究室の X1C" in page.locator("#printer option").all_inner_texts()   # 受け口の記録からも出る

    # 表の行から結果を記録（新しい順なので 12/11 → 12/10 15:00 の順）
    first = rows(page).nth(1)
    assert "個人さん" in first.inner_text()
    first.locator("button[data-act=done]").click()
    page.select_option("#done-status", "failed")
    page.fill("#done-grams", "4.5")
    page.click("#dlg-done button[value=ok]")
    page.wait_for_selector("#rows tr.st-failed")
    assert any(e["title"].startswith("【失敗】") for e in events(page))
    page.screenshot(path=str(OUT / "index.png"), full_page=True)

    # 取消 → 表から消える（「取消も表示」で見える）
    page.on("dialog", lambda d: d.accept())
    rows(page).nth(2).locator("button[data-act=cancel]").click()
    page.wait_for_function("document.querySelectorAll('#rows tr[data-id]').length === 2")
    assert len(events(page)) == 2
    page.check("#f-cancelled")
    assert rows(page).count() == 3

    # 検索
    page.fill("#f-q", "試作")
    assert rows(page).count() == 1

    # 古い history.html は登録ページへ
    page.goto(f"{base_url}/site/history.html")
    page.wait_for_url(re.compile(r"/site/(index\.html)?$"))

    # 管理ページ
    page.goto(f"{base_url}/site/admin.html")
    page.fill("#password", "wrong")
    page.click("#login button")
    page.wait_for_selector("#login-msg.error")
    page.fill("#password", "secret-pw")
    page.click("#login button")
    page.wait_for_selector("#dash:not([hidden])")
    assert "4.5 g" in page.inner_text("#summary")      # 実際の 4.5 ＋ X1C（量は未入力）。取消した 1 件目は数えない
    with page.expect_download() as dl:
        page.click("#csv")
    assert dl.value.suggested_filename.endswith(".csv")
    assert page.errors == []


def test_without_gas_url_shows_banner(page, base_url):
    # config.js の GAS_URL を空にして配る
    def empty_url(route):
        body = re.sub(r"GAS_URL: '[^']*'", "GAS_URL: ''", route.fetch().text())
        route.fulfill(body=body, content_type="text/javascript")
    page.route("**/site/js/config.js", empty_url)
    page.goto(f"{base_url}/site/index.html")
    assert page.locator("#setup-banner").is_visible()
    assert page.errors == []
