// Google Apps Script の各サービスの偽物（検査用）。gas/Code.gs をブラウザの中でそのまま動かす。
// 状態は localStorage（__gasmock）に置くので、ページを移っても残る。
(function () {
  const KEY = '__gasmock';
  let state;
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { state = null; }
  if (!state) state = { props: {}, sheets: {}, events: {}, cache: {}, seq: 0 };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* なし */ } };

  class Range {
    constructor(name, r, c, nr, nc) { Object.assign(this, { name, r, c, nr, nc }); }
    setValues(v) {
      const data = state.sheets[this.name];
      for (let i = 0; i < v.length; i++) {
        while (data.length < this.r + i) data.push([]);
        for (let j = 0; j < v[i].length; j++) data[this.r - 1 + i][this.c - 1 + j] = v[i][j];
      }
      return this;
    }
    setNumberFormat() { return this; }
  }
  class Sheet {
    constructor(name) { this.name = name; }
    getName() { return this.name; }
    getDataRange() { const d = state.sheets[this.name]; return { getValues: () => d.map((r) => r.slice()) }; }
    getLastRow() { return state.sheets[this.name].length; }
    getMaxRows() { return 1000; }
    getRange(r, c, nr, nc) { return new Range(this.name, r, c, nr, nc); }
    setFrozenRows() {}
    deleteRow(r) { state.sheets[this.name].splice(r - 1, 1); }
  }
  const ss = {
    getId: () => 'ss-mock',
    getUrl: () => 'https://example.invalid/ss',
    getSheetByName: (n) => (state.sheets[n] ? new Sheet(n) : null),
    insertSheet: (n) => { state.sheets[n] = []; return new Sheet(n); },
  };
  window.SpreadsheetApp = { create: () => ss, openById: () => ss };

  const makeEvent = (id) => {
    const e = state.events[id];
    if (!e) return null;
    return {
      getId: () => id,
      setTitle: (t) => { e.title = t; },
      setTime: (s, en) => { e.start = s.toISOString(); e.end = en.toISOString(); },
      setDescription: (d) => { e.description = d; },
      deleteEvent: () => { delete state.events[id]; },
    };
  };
  const cal = {
    getName: () => 'mock calendar',
    createEvent: (title, s, en, opt) => {
      const id = `ev${++state.seq}@google.com`;
      state.events[id] = { title, start: s.toISOString(), end: en.toISOString(), description: opt.description };
      return makeEvent(id);
    },
    getEventById: makeEvent,
  };
  window.CalendarApp = { getCalendarById: () => cal };
  window.PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (k in state.props ? state.props[k] : null),
      setProperty: (k, v) => { state.props[k] = String(v); },
    }),
  };
  window.CacheService = {
    getScriptCache: () => ({ get: (k) => state.cache[k] ?? null, put: (k, v) => { state.cache[k] = v; } }),
  };
  window.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  window.Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    getUuid: () => crypto.randomUUID(),
    // 検査用の簡単なハッシュ（本物は SHA-256）。32 バイトの符号付き整数の配列で返すところは本物と同じ
    computeDigest: (_a, s) => {
      const out = [];
      let h = 2166136261;
      for (let k = 0; k < 32; k++) {
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + k; h = Math.imul(h, 16777619); }
        out.push(((h >>> 0) & 0xff) - 128);
      }
      return out;
    },
  };
  window.ContentService = {
    MimeType: { JSON: 'json' },
    createTextOutput: (s) => ({ setMimeType() { return this; }, getContent: () => s }),
  };
  window.Logger = { log: () => {} };

  window.__gasState = () => state;
  window.__gasReset = () => { localStorage.removeItem(KEY); };
  window.gasCall = (body) => {
    const out = JSON.parse(window.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
    save();
    return out;
  };
  window.gasSetup = (password) => {
    if (password != null) state.props.ADMIN_PASSWORD = password;
    window.setup();
    save();
  };
})();
