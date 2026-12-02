"""gas/Code.gs をブラウザの中で偽のサービスと動かして確かめる"""
import pytest

REC = {
    "name": "小野", "org": "ロボコン部", "contact": "ono@example.com", "printer": "Bambu Lab P1S",
    "start": "2026-12-03T05:00:00.000Z", "printMinutes": 226, "filamentType": "PETG",
    "color": "黒", "grams": 87.91, "meters": 28.78, "note": "部品の試作",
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
    # 連絡先と備考は公開、トークンの照合用の値と予定 ID は出さない
    assert r["record"]["contact"] == "ono@example.com" and r["record"]["note"] == "部品の試作"
    assert "tokenHash" not in r["record"] and "eventId" not in r["record"]
    st = gas.state()
    rows = st["sheets"]["records"]
    assert rows[0][0] == "id" and len(rows) == 2
    ev = list(st["events"].values())[0]
    assert ev["title"] == "[P1S] 小野（ロボコン部） PETG 87.91g"
    assert ev["end"] == "2026-12-03T08:46:00.000Z"
    assert "フィラメント: PETG 黒" in ev["description"] and "備考: 部品の試作" in ev["description"]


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
    gas({"action": "create", "record": {**REC, "name": "田中", "start": "2026-12-04T05:00:00.000Z", "filamentType": "PLA-Silk"}})
    gas({"action": "create", "record": {**REC, "name": "個人さん", "org": "-", "start": "2026-12-05T05:00:00.000Z"}})
    t = gas({"action": "create", "record": {**REC, "name": "試し", "org": "-", "start": "2026-12-06T05:00:00.000Z"}})
    gas({"action": "cancel", "id": t["id"], "token": t["token"]})
    r = gas({"action": "people"})
    assert r["orgs"] == [{"org": "-", "names": ["個人さん"]}, {"org": "ロボコン部", "names": ["田中", "小野"]}]
    # 登録されたフィラメントの種類（新しい順、重複なし）
    assert r["materials"] == ["PETG", "PLA-Silk"]
    # 3DP の選択肢は受け口が持つ一覧（最初の 3 台＋登録で使われた名前）
    assert r["printers"] == ["P1S 1号機", "P1S 2号機", "P2S 3号機", "Bambu Lab P1S"]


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


def test_rename_and_remove_printer(gas):
    a = gas({"action": "create", "record": {**REC, "printer": "P1S 2号機"}})
    gas({"action": "create", "record": {**REC, "printer": "P1S 2号機", "start": "2026-12-04T05:00:00.000Z"}})
    c = gas({"action": "create", "record": {**REC, "printer": "P1S 1号機"}})
    r = gas({"action": "renamePrinter", "from": "P1S 2号機", "to": "P1S 2号機（窓側）"})
    assert r["ok"] and r["changed"] == 2
    assert r["printers"] == ["P1S 1号機", "P1S 2号機（窓側）", "P2S 3号機"]
    hist = {x["id"]: x["printer"] for x in gas({"action": "history"})["records"]}
    assert hist[a["id"]] == "P1S 2号機（窓側）" and hist[c["id"]] == "P1S 1号機"
    # 2026-12 の予定はこれからの予定なので、カレンダーの題名も新しい名前
    titles = sorted(e["title"] for e in gas.state()["events"].values())
    assert sum("[P1S 2号機（窓側）]" in t for t in titles) == 2
    # 名前が変わっても重なりの警告は効く
    assert gas({"action": "create", "record": {**REC, "printer": "P1S 2号機（窓側）"}}).get("conflict")
    # 同じ名前・空の名前・一覧にない名前は断る
    assert "もうあります" in gas({"action": "renamePrinter", "from": "P1S 1号機", "to": "P2S 3号機"})["error"]
    assert "名前を入れて" in gas({"action": "renamePrinter", "from": "P1S 1号機", "to": " "})["error"]
    assert "一覧にありません" in gas({"action": "renamePrinter", "from": "無い", "to": "x"})["error"]
    # 削除は選択肢から外すだけ
    r = gas({"action": "removePrinter", "name": "P2S 3号機"})
    assert r["printers"] == ["P1S 1号機", "P1S 2号機（窓側）"]
    assert gas({"action": "people"})["printers"] == ["P1S 1号機", "P1S 2号機（窓側）"]
    assert len(gas({"action": "history"})["records"]) == 3


def test_admin_delete_and_hide(gas):
    a = gas({"action": "create", "record": REC})
    b = gas({"action": "create", "record": {**REC, "name": "田中", "start": "2026-12-04T05:00:00.000Z", "filamentType": "PLA-Silk"}})
    gas({"action": "create", "record": {**REC, "name": "鈴木", "org": "鳥人間", "start": "2026-12-05T05:00:00.000Z"}})
    # パスワードが要る
    assert "違います" in gas({"action": "deleteRecord", "id": a["id"], "password": "x"})["error"]
    assert "違います" in gas({"action": "hideChoice", "org": "鳥人間", "password": "x"})["error"]
    # 記録の削除: 行とカレンダーの予定が消える
    n_events = len(gas.state()["events"])
    assert gas({"action": "deleteRecord", "id": a["id"], "password": "secret-pw"})["ok"]
    ids = [r["id"] for r in gas({"action": "history", "includeCancelled": True})["records"]]
    assert a["id"] not in ids and b["id"] in ids
    assert len(gas.state()["events"]) == n_events - 1
    # 選択肢から消す（記録は残る）
    r = gas({"action": "hideChoice", "org": "ロボコン部", "name": "田中", "password": "secret-pw"})
    assert {"org": "ロボコン部", "names": ["田中"]} not in r["orgs"]
    r = gas({"action": "hideChoice", "org": "鳥人間", "password": "secret-pw"})
    assert [o["org"] for o in r["orgs"]] == []
    r = gas({"action": "hideChoice", "material": "PLA-Silk", "password": "secret-pw"})
    assert r["materials"] == ["PETG"]
    assert r["hidden"]["orgs"] == ["鳥人間"] and r["hidden"]["materials"] == ["PLA-Silk"]
    assert len(gas({"action": "history"})["records"]) == 2
    # もう一度登録されたら戻る
    gas({"action": "create", "record": {**REC, "name": "鈴木", "org": "鳥人間", "start": "2026-12-08T05:00:00.000Z", "filamentType": "PLA-Silk"}})
    r = gas({"action": "people"})
    assert {"org": "鳥人間", "names": ["鈴木"]} in r["orgs"] and "PLA-Silk" in r["materials"]


def test_admin_edit_record(gas):
    a = gas({"action": "create", "record": REC})
    rec = {**REC, "name": "小野（直した）", "printer": "P1S 2号機", "start": "2026-12-03T06:00:00.000Z",
           "printMinutes": 60, "end": "2026-12-03T07:00:00.000Z", "status": "done", "actualGrams": 80}
    r = gas({"action": "update", "id": a["id"], "password": "secret-pw", "record": rec})
    assert r["ok"] and r["record"]["printer"] == "P1S 2号機" and r["record"]["end"] == "2026-12-03T07:00:00.000Z"
    ev = list(gas.state()["events"].values())[0]
    assert ev["title"] == "【完了】[P1S 2号機] 小野（直した）（ロボコン部） PETG 80g"
    assert ev["start"] == "2026-12-03T06:00:00.000Z" and ev["end"] == "2026-12-03T07:00:00.000Z"
    assert "違います" in gas({"action": "update", "id": a["id"], "password": "x", "record": rec})["error"]
