"""画面の通し: 登録（スクショ読み取り込み）→ 選択肢の記憶 → 重なりの警告 → 結果の記録 → 履歴 → 管理ページ"""
from pathlib import Path

import pytest

SHOT = Path(__file__).parent / "data" / "bambu_p1s_petg.png"


@pytest.fixture
def app(gas_page, base_url):
    gas_page.goto(f"{base_url}/tests/js/blank.html")
    gas_page.evaluate("() => { __gasReset(); localStorage.clear(); }")
    gas_page.goto(f"{base_url}/site/index.html")
    return gas_page


def events(page):
    return list(page.evaluate("() => __gasState().events").values())


@pytest.mark.ocr
def test_full_flow(app, base_url):
    page = app
    assert page.locator("#setup-banner").is_hidden()
    # 最初は「-（個人）」と「新しい団体」だけ
    opts = page.locator("#org-select option").all_inner_texts()
    assert opts == ["-（個人）", "＋ 新しい団体を入力"]

    page.select_option("#org-select", "__new__")
    page.fill("#org-new", "ロボコン部")
    page.fill("#name-new", "小野")
    page.fill("#contact", "ono@example.com")
    page.fill("#start", "2026-12-10T13:00")

    page.set_input_files("#shot-file", str(SHOT))
    page.wait_for_selector("#ocr-result.ok", timeout=120_000)
    assert page.input_value("#grams") == "87.91"
    assert page.input_value("#meters") == "28.78"
    assert page.input_value("#minutes") == "3h46m"
    assert page.input_value("#material") == "PETG"
    assert page.input_value("#printer") == "Bambu Lab P1S"
    assert "終了 12/10(木) 16:46" in page.inner_text("#end-text")

    page.click("#submit")
    page.wait_for_selector("#form-msg.ok")
    ev = events(page)
    assert len(ev) == 1 and ev[0]["title"] == "[P1S] 小野（ロボコン部） PETG 87.91g"
    assert page.locator("#mine li").count() == 1

    # 次に開くと前回の団体・名前が選ばれていて、団体を選ぶと名前が出る
    page.reload()
    assert page.input_value("#org-select") == "ロボコン部"
    assert page.input_value("#name-select") == "小野"
    assert page.locator("#name-new").is_hidden()
    page.select_option("#org-select", "-")
    assert page.locator("#name-new").is_visible()
    page.fill("#name-new", "個人さん")
    page.fill("#start", "2026-12-10T15:00")
    page.fill("#minutes", "1h")
    page.fill("#grams", "10")
    page.click("#submit")
    # 同じプリンターで重なる → 警告 → それでも登録
    page.wait_for_selector("#dlg-conflict[open]")
    assert "小野" in page.inner_text("#conflict-list")
    page.click("#dlg-conflict button[value=force]")
    page.wait_for_selector("#form-msg.ok")
    assert len(events(page)) == 2
    page.select_option("#org-select", "ロボコン部")
    assert page.locator("#name-select option").all_inner_texts()[0] == "小野"

    # 結果を記録（2 件目＝一覧の先頭）
    page.locator("#mine li").first.locator("button[data-act=done]").click()
    page.select_option("#done-status", "failed")
    page.fill("#done-grams", "4.5")
    page.click("#dlg-done button[value=ok]")
    page.wait_for_selector("#mine li.st-failed")
    assert any(e["title"].startswith("【失敗】") for e in events(page))

    # 公開の履歴: 連絡先は出ない
    page.goto(f"{base_url}/site/history.html")
    page.wait_for_selector("#rows tr td .badge")
    assert page.locator("#rows tr").count() == 2
    body = page.inner_text("main")
    assert "ono@example.com" not in body and "ロボコン部" in body
    assert "92.41 g" in page.inner_text("#summary")

    # 管理ページ
    page.goto(f"{base_url}/site/admin.html")
    page.fill("#password", "wrong")
    page.click("#login button")
    page.wait_for_selector("#login-msg.error")
    assert page.locator("#dash").is_hidden()
    page.fill("#password", "secret-pw")
    page.click("#login button")
    page.wait_for_selector("#dash:not([hidden])")
    assert "ono@example.com" in page.inner_text("#rows")
    assert "ロボコン部" in page.inner_text("#t-org")
    assert "92.41 g" in page.inner_text("#summary")      # 87.91 + 実際の 4.5
    page.screenshot(path=str(Path(__file__).parent / "out" / "admin.png"), full_page=True)
    with page.expect_download() as dl:
        page.click("#csv")
    assert dl.value.suggested_filename.endswith(".csv")
    assert page.errors == []


def test_without_gas_url_shows_banner(page, base_url):
    # config.js の GAS_URL を空にして配る
    def empty_url(route):
        body = route.fetch().text()
        body = __import__("re").sub(r"GAS_URL: '[^']*'", "GAS_URL: ''", body)
        route.fulfill(body=body, content_type="text/javascript")
    page.route("**/site/js/config.js", empty_url)
    page.goto(f"{base_url}/site/index.html")
    assert page.locator("#setup-banner").is_visible()
    assert page.errors == []
