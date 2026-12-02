"""gas/Code.gs をブラウザの中で偽のサービスと動かして確かめる"""
import pytest

REC = {
    "name": "小野", "org": "ロボコン部", "contact": "ono@example.com", "printer": "Bambu Lab P1S",
    "start": "2026-12-03T05:00:00.000Z", "printMinutes": 226, "filamentType": "PETG",
    "filamentBrand": "Generic", "grams": 87.91, "meters": 28.78, "fileName": "Swerve", "note": "秘密のメモ",
}


@pytest.fixture
def gas(gas_page, base_url):
    gas_page.goto(f"{base_url}/tests/js/blank.html")
    gas_page.evaluate("() => __gasReset()")
    gas_page.reload()

    def call(body):
        return gas_page.evaluate("(b) => gasCall(b)", body)
    call.state = lambda: gas_page.evaluate("() => __gasState()")
    return call


def test_create_writes_sheet_and_calendar(gas):
    r = gas({"action": "create", "record": REC})
    assert r["ok"], r
    assert r["token"] and r["id"]
    assert "contact" not in r["record"] and "note" not in r["record"]
    st = gas.state()
    rows = st["sheets"]["records"]
    assert rows[0][0] == "id" and len(rows) == 2
    ev = list(st["events"].values())[0]
    assert ev["title"] == "[P1S] 小野（ロボコン部） PETG 87.91g"
    assert ev["end"] == "2026-12-03T08:46:00.000Z"
    assert "Generic PETG" in ev["description"]


def test_individual_org_title(gas):
    r = gas({"action": "create", "record": {**REC, "org": "-"}})
    assert r["ok"]
    assert list(gas.state()["events"].values())[0]["title"] == "[P1S] 小野 PETG 87.91g"


def test_conflict_and_force(gas):
    assert gas({"action": "create", "record": REC})["ok"]
    later = {**REC, "name": "別の人", "start": "2026-12-03T07:00:00.000Z"}
    r = gas({"action": "create", "record": later})
    assert not r["ok"] and r["conflict"][0]["name"] == "小野"
    assert gas({"action": "create", "record": later, "force": True})["ok"]
    # 違うプリンターなら重ならない
    assert gas({"action": "create", "record": {**later, "printer": "Bambu Lab A1"}})["ok"]


def test_update_cancel_need_token(gas):
    r = gas({"action": "create", "record": REC})
    bad = gas({"action": "update", "id": r["id"], "token": "wrong", "record": {"status": "done"}})
    assert not bad["ok"] and "権限" in bad["error"]
    ok = gas({"action": "update", "id": r["id"], "token": r["token"], "record": {"status": "failed", "actualGrams": 40}})
    assert ok["ok"] and ok["record"]["status"] == "failed" and ok["record"]["actualGrams"] == 40
    ev = list(gas.state()["events"].values())[0]
    assert ev["title"].startswith("【失敗】") and "40g" in ev["title"]
    c = gas({"action": "cancel", "id": r["id"], "token": r["token"]})
    assert c["ok"] and c["record"]["status"] == "cancelled"
    assert gas.state()["events"] == {}
    h = gas({"action": "history"})
    assert h["records"] == []
    assert len(gas({"action": "history", "includeCancelled": True})["records"]) == 1


def test_people(gas):
    gas({"action": "create", "record": REC})
    gas({"action": "create", "record": {**REC, "name": "田中", "start": "2026-12-04T05:00:00.000Z"}})
    gas({"action": "create", "record": {**REC, "name": "個人さん", "org": "-", "start": "2026-12-05T05:00:00.000Z"}})
    t = gas({"action": "create", "record": {**REC, "name": "試し", "org": "-", "start": "2026-12-06T05:00:00.000Z"}})
    gas({"action": "cancel", "id": t["id"], "token": t["token"]})
    r = gas({"action": "people"})
    assert r["orgs"] == [{"org": "-", "names": ["個人さん"]}, {"org": "ロボコン部", "names": ["田中", "小野"]}]


def test_admin_password(gas):
    gas({"action": "create", "record": REC})
    assert "違います" in gas({"action": "admin", "password": "nope"})["error"]
    r = gas({"action": "admin", "password": "secret-pw"})
    assert r["ok"] and r["records"][0]["contact"] == "ono@example.com"
    assert "tokenHash" not in r["records"][0]
    # 管理者はトークンなしで取消できる
    assert gas({"action": "cancel", "id": r["records"][0]["id"], "password": "secret-pw"})["ok"]


def test_admin_lockout(gas):
    for _ in range(10):
        gas({"action": "admin", "password": "x"})
    r = gas({"action": "admin", "password": "secret-pw"})
    assert not r["ok"] and "しばらく" in r["error"]


@pytest.mark.parametrize("patch, msg", [
    ({"name": ""}, "使用者名"),
    ({"org": ""}, "団体"),
    ({"start": "abc"}, "開始日時"),
    ({"grams": -1}, "使用量"),
    ({"name": "x" * 41}, "長すぎ"),
    ({"printMinutes": 99999999}, "造形時間"),
])
def test_validation(gas, patch, msg):
    r = gas({"action": "create", "record": {**REC, **patch}})
    assert not r["ok"] and msg in r["error"]
