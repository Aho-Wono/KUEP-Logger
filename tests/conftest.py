"""検査の共通部品: リポジトリ直下を配信する小さなサーバーと、Chromium のページ"""
import functools
import http.server
import threading
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".gs": "text/javascript", ".svg": "image/svg+xml"}

    def log_message(self, *args):
        pass


@pytest.fixture(scope="session")
def base_url():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def page(browser):
    ctx = browser.new_context(locale="ja-JP", timezone_id="Asia/Tokyo")
    # 検査から本番の受け口（GAS）に書き込まないよう止めておく
    ctx.route("https://script.google.com/**", lambda route: route.abort())
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.errors = errors
    yield pg
    ctx.close()


GAS_INIT = (
    (ROOT / "tests" / "js" / "gas_mock.js").read_text(encoding="utf-8")
    + "\n"
    + (ROOT / "gas" / "Code.gs").read_text(encoding="utf-8")
    + """
;window.doPost = doPost; window.setup = setup;   // 初期化スクリプトは関数に包まれるので外に出す
(function () {
  if (!PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')) gasSetup('secret-pw');
  window.KUEP_API_HANDLER = async (body) => gasCall(body);
})();
"""
)


@pytest.fixture
def gas_page(page):
    """GAS の受け口をページ内の偽物（gas/Code.gs そのもの＋偽のサービス）に差し替えたページ"""
    page.add_init_script(GAS_INIT)
    return page
