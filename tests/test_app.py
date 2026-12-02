"""画面の通し: 登録（スクロールなし）→ 使用履歴タブの表 → 選択肢の記憶 → 重なりの警告 → 結果の記録 → 取消 → 管理ページ"""
import re
from pathlib import Path

import pytest

SHOT = Path(__file__).parent / "data" / "bambu_p1s_petg.png"
OUT = Path(__file__).parent / "out"


@pytest.fixture
def app(gas_page, base_url):
    gas_page.goto(f"{base_url}/tests/js/blank.html")
    gas_page.evaluate("() => { __gasReset(); localStorage.clear(); }")
    gas_page.set_viewport_size({"width": 1280, "height": 720})
    gas_page.goto(f"{base_url}/site/index.html")
    return gas_page


def events(page):
    return list(page.evaluate("() => __gasState().events").values())


def rows(page):
    return page.locator("#rows tr[data-id]")


def history(page, base_url, n):
    page.goto(f"{base_url}/site/history.html")
    page.wait_for_function(f"document.querySelectorAll('#rows tr[data-id]').length === {n}")


def no_scroll(page):
    return page.evaluate("document.documentElement.scrollHeight <= innerHeight")


@pytest.mark.ocr
def test_full_flow(app, base_url):
    page = app
    assert page.locator("#setup-banner").is_hidden()
    assert page.locator("nav a").all_inner_texts() == ["登録", "使用履歴"]
    assert "calendar.google.com" in page.get_attribute(".cal-link", "href")
    assert page.locator(".col h3").all_inner_texts() == ["使用者情報", "時刻情報", "3DP 情報"]
    assert no_scroll(page)                                        # 1280×720 でスクロールしない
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
    assert page.inner_text("#end-text") == "12/10(木) 16:46"
    assert no_scroll(page)

    page.click("#submit")
    page.wait_for_selector("#form-msg.ok")
    ev = events(page)
    assert len(ev) == 1 and ev[0]["title"] == "[P1S 1号機] 小野（ロボコン部） PETG 87.91g"
    # 使用履歴のタブの表に出て、連絡先と備考が見える
    history(page, base_url, 1)
    row = rows(page).first.inner_text()
    assert "ono@example.com" in row and "部品の試作" in row and "87.91" in row
    assert "1 件" in page.inner_text("#summary")

    # 次に開くと前回の団体・名前が選ばれていて、団体を選ぶと名前が出る
    page.goto(f"{base_url}/site/index.html")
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
    assert "PLA-Silk" in page.locator("#material option").all_inner_texts()
    page.reload()
    page.wait_for_function("[...document.querySelectorAll('#material option')].some(o => o.value === 'PLA-Silk')")

    # 3DP の自由入力 → 次から選択肢に出る
    page.select_option("#printer", "__new__")
    page.fill("#printer-other", "研究室の X1C")
    page.fill("#start", "2026-12-11T10:00")
    page.click("#submit")
    page.wait_for_selector("#form-msg.ok")
    page.reload()
    assert page.input_value("#printer") == "研究室の X1C"        # 前回の 3DP が選ばれている
    page.evaluate("() => localStorage.removeItem('kuep.printers')")
    page.reload()
    # 受け口の記録からも出る
    page.wait_for_function("[...document.querySelectorAll('#printer option')].some(o => o.value === '研究室の X1C')")
    history(page, base_url, 3)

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


def test_timeline(app, base_url):
    """左の使用状況: 今日〜2 日後の予定が出る・取消は出ない・空いたところを押すと開始日時になる"""
    page = app
    page.evaluate("""() => {
      const d = new Date(); d.setHours(10, 0, 0, 0);
      const mk = (name, h, extra = {}) => gasCall({action: 'create', force: true, record: {
        name, org: '-', printer: 'P1S 1号機', start: new Date(d.getTime() + h * 3600e3).toISOString(), printMinutes: 120, ...extra}});
      mk('昨日の人', -24);
      mk('今日の人', 0);
      mk('明後日の人', 48);
      const c = mk('取消した人', 3);
      gasCall({action: 'cancel', id: c.id, token: c.token});
    }""")
    page.reload()
    page.wait_for_selector(".tl-ev")
    names = page.locator(".tl-ev").all_inner_texts()
    # 今日が真ん中（昨日・今日・明日）
    assert len(names) == 2 and "昨日の人" in names[0] and "今日の人" in names[1]
    assert "today" in page.locator(".tl-days > div").nth(1).get_attribute("class")
    assert page.locator(".tl-legend").inner_text().split() == ["P1S", "1号機", "P1S", "2号機", "P2S", "3号機"]
    # 次の日へ送ると明後日の人が出る。「今日」で戻る
    page.click(".tl-next")
    assert any("明後日の人" in t for t in page.locator(".tl-ev").all_inner_texts())
    page.click(".tl-today")
    assert "today" in page.locator(".tl-days > div").nth(1).get_attribute("class")
    # 右の列（明日）の 15 時あたりを押す → 開始日時が明日 15:00
    box = page.locator(".tl-grid").bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.83, box["y"] + box["height"] * 15 / 24)
    v = page.input_value("#start")
    tomorrow = page.evaluate("() => { const d = new Date(Date.now() + 864e5); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }")
    assert v == f"{tomorrow}T15:00"
    assert page.evaluate("document.documentElement.scrollHeight <= innerHeight")
    assert page.errors == []


def test_rename_printer_from_screen(app, base_url):
    page = app
    assert "任意" in page.inner_text("label:has(#contact)")
    page.click("#edit-printers")
    li = page.locator("#printer-list li").nth(1)
    li.locator("input").fill("P1S 2号機（窓側）")
    li.locator("button[data-act=rename]").click()
    page.wait_for_selector("#printer-msg.ok")
    assert page.locator("#printer option").all_inner_texts() == ["P1S 1号機", "P1S 2号機（窓側）", "P2S 3号機", "自由入力"]
    page.on("dialog", lambda d: d.accept())
    page.locator("#printer-list li").nth(2).locator("button[data-act=remove]").click()
    page.wait_for_function("document.querySelectorAll('#printer-list li').length === 2")
    page.click("#dlg-printers button[value=close]")
    assert page.locator("#printer option").all_inner_texts() == ["P1S 1号機", "P1S 2号機（窓側）", "自由入力"]
    # ほかの端末（localStorage なし）でも同じ一覧
    page.evaluate("() => { for (const k of Object.keys(localStorage)) if (k.startsWith('kuep.')) localStorage.removeItem(k); }")
    page.reload()
    page.wait_for_function("[...document.querySelectorAll('#printer option')].some(o => o.value === 'P1S 2号機（窓側）')")
    assert "P2S 3号機" not in page.locator("#printer option").all_inner_texts()
    assert page.errors == []


def test_start_now_button(app, base_url):
    page = app
    page.fill("#start", "2020-01-01T00:00")
    page.click("#start-now")
    now = page.evaluate("() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }")
    assert page.input_value("#start")[:13] == now[:13]       # 分の境目をまたいでも落ちないよう時まで比べる
    assert page.inner_text("#end-text").startswith(page.evaluate("() => { const d = new Date(); return `${d.getMonth()+1}/${d.getDate()}`; }"))


def test_admin_operations(app, base_url):
    page = app
    page.evaluate("""() => {
      const mk = (name, org, h, extra = {}) => gasCall({action: 'create', force: true, record: {
        name, org, printer: 'P1S 1号機', start: new Date(Date.UTC(2026, 11, 10, h)).toISOString(), printMinutes: 60, ...extra}});
      mk('小野', 'ロボコン部', 1);
      mk('田中', 'ロボコン部', 3, {filamentType: 'PLA-Silk'});
      mk('試し', '-', 5);
    }""")
    # 端末が覚えている選択肢（後で管理者が消したら、ここからも消える）
    page.evaluate("() => localStorage.setItem('kuep.people', JSON.stringify({'ロボコン部': ['田中', '小野'], '-': ['試し']}))")
    page.goto(f"{base_url}/site/admin.html")
    page.fill("#password", "secret-pw")
    page.click("#login button")
    page.wait_for_selector("#dash:not([hidden])")
    page.wait_for_selector("#ch-people .chip")
    page.on("dialog", lambda d: d.accept())

    # 記録の削除
    row = page.locator("#rows tr", has_text="試し")
    row.locator("button[data-act=delete]").click()
    page.wait_for_function("!document.querySelector('#rows').innerText.includes('試し')")
    assert page.locator("#rows tr[data-id]").count() == 2

    # 記録の編集
    page.locator("#rows tr", has_text="小野").locator("button[data-act=edit]").click()
    page.fill("#e-name", "小野（直した）")
    page.fill("#e-minutes", "2h")
    page.fill("#e-actual", "33")
    page.select_option("#e-status", "done")
    page.click("#edit-save")
    page.wait_for_function("document.querySelector('#rows').innerText.includes('小野（直した）')")
    ev = [e for e in page.evaluate("() => Object.values(__gasState().events)") if "小野（直した）" in e["title"]][0]
    assert ev["title"].startswith("【完了】") and "33g" in ev["title"]
    assert ev["end"] == "2026-12-10T03:00:00.000Z"      # 1 時 UTC から 2 時間

    # 選択肢から消す: 使用者・団体・フィラメント
    page.locator("#ch-people .chip", has_text="田中").locator("button").click()
    page.wait_for_function("!document.querySelector('#ch-people').innerText.includes('田中')")
    page.locator("#ch-materials .chip", has_text="PLA-Silk").locator("button").click()
    page.wait_for_function("!document.querySelector('#ch-materials').innerText.includes('PLA-Silk')")
    assert page.locator("#ch-people li[data-org='-'] .chip", has_text="試し").count() == 0   # 記録を消したので選択肢からも消える
    page.screenshot(path=str(OUT / "admin_ops.png"), full_page=True)

    # 登録画面: 端末が覚えている「田中」も出ない。記録は残っている
    page.goto(f"{base_url}/site/index.html")
    page.wait_for_function("document.querySelector('#org-select').options.length > 2")
    page.select_option("#org-select", "ロボコン部")
    names = page.locator("#name-select option").all_inner_texts()
    assert "田中" not in names and "小野（直した）" in names
    assert "PLA-Silk" not in page.locator("#material option").all_inner_texts()
    assert page.errors == []


def test_old_gas_message(app, base_url):
    """受け口が古い版（deleteRecord を知らない）のとき、再デプロイが要るとわかる文を出す"""
    page = app
    page.evaluate("""() => gasCall({action: 'create', record: {name: '小野', org: '-', printer: 'P1S 1号機',
      start: '2026-12-10T01:00:00.000Z', printMinutes: 60}})""")
    page.goto(f"{base_url}/site/admin.html")
    # 古い GAS のふり
    page.evaluate("""() => { const h = window.KUEP_API_HANDLER;
      window.KUEP_API_HANDLER = async (b) => b.action === 'deleteRecord' ? {ok: false, error: '不明な操作です: deleteRecord'} : h(b); }""")
    page.fill("#password", "secret-pw")
    page.click("#login button")
    page.wait_for_selector("#rows tr[data-id]")
    page.on("dialog", lambda d: d.accept())
    page.locator("#rows button[data-act=delete]").click()
    toast = page.wait_for_selector(".toast.error")
    assert "古い版" in toast.inner_text() and "新バージョン" in toast.inner_text()
    assert page.locator("#rows tr[data-id]").count() == 1


def test_admin_link(app, base_url):
    page = app
    for path in ["index.html", "history.html"]:
        page.goto(f"{base_url}/site/{path}")
        assert page.get_attribute(".admin-link", "href") == "admin.html"
    page.click(".admin-link")
    page.wait_for_selector("#password")
    assert page.locator("nav a").all_inner_texts() == ["登録", "使用履歴", "管理者"]


def test_deleted_choices_do_not_come_back_from_device(app, base_url):
    """端末が覚えている団体・名前・種類でも、受け口に無ければ選択肢に出さない（不具合報告: 消した「鳥人間」が出る）"""
    page = app
    page.evaluate("""() => {
      gasCall({action: 'create', record: {name: '小野綾大', org: '京大機械研究会', printer: 'P1S 1号機',
        start: '2026-12-10T01:00:00.000Z', printMinutes: 60}});
      const t = gasCall({action: 'create', record: {name: 'テスト', org: '鳥人間', printer: 'P1S 1号機',
        start: '2026-12-11T01:00:00.000Z', printMinutes: 60, filamentType: 'PLA-Silk'}});
      gasCall({action: 'deleteRecord', id: t.id, password: 'secret-pw'});
      gasCall({action: 'create', record: {name: '小野綾大', org: '機械研究会', printer: 'P1S 1号機',
        start: '2026-12-12T01:00:00.000Z', printMinutes: 60}});
      gasCall({action: 'hideChoice', org: '機械研究会', name: '小野綾大', password: 'secret-pw'});
      localStorage.setItem('kuep.people', JSON.stringify({'鳥人間': ['テスト'], '機械研究会': ['小野綾大'], '京大機械研究会': ['小野綾大']}));
      localStorage.setItem('kuep.me', JSON.stringify({org: '鳥人間', name: 'テスト'}));
      localStorage.setItem('kuep.materials', JSON.stringify(['PLA-Silk']));
    }""")
    page.reload()
    page.wait_for_function("document.querySelector('#org-select').options.length === 3")
    assert page.locator("#org-select option").all_inner_texts() == ["-（個人）", "京大機械研究会", "＋ 新しい団体を入力"]
    assert page.input_value("#org-select") == "-"           # 前回の「鳥人間」は消されたので個人から
    assert page.input_value("#org-new") == ""
    assert "PLA-Silk" not in page.locator("#material option").all_inner_texts()
    # 端末の記憶も受け口の一覧に置き換わる
    assert page.evaluate("() => JSON.parse(localStorage.getItem('kuep.people'))") == {"京大機械研究会": ["小野綾大"]}
    assert page.errors == []
