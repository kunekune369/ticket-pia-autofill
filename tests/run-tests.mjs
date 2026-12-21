import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(__dirname, '..', 'ticket-pia-autofill.user.js');

// =========================================================================
// 軽量DOMハーネス（外部パッケージ不要で実スクリプトをそのまま検証）
// =========================================================================
class FakeEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
  }
}

class FakeNode {
  constructor(nodeType) {
    this.nodeType = nodeType;
    this.parentNode = null;
    this.childNodes = [];
  }
  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }
  get previousSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 && idx < this.parentNode.childNodes.length - 1 ? this.parentNode.childNodes[idx + 1] : null;
  }
  get previousElementSibling() {
    let cur = this.previousSibling;
    while (cur) {
      if (cur.nodeType === 1) return cur;
      cur = cur.previousSibling;
    }
    return null;
  }
  get nextElementSibling() {
    let cur = this.nextSibling;
    while (cur) {
      if (cur.nodeType === 1) return cur;
      cur = cur.nextSibling;
    }
    return null;
  }
  appendChild(child) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.childNodes.indexOf(this);
    if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
    this.parentNode = null;
  }
}

class FakeText extends FakeNode {
  constructor(text) {
    super(3);
    this.textContent = String(text);
  }
  cloneNode() {
    return new FakeText(this.textContent);
  }
}

class FakeElement extends FakeNode {
  constructor(tagName, attrs = {}) {
    super(1);
    this.tagName = tagName.toUpperCase();
    this.attrs = {};
    this.style = {};
    this.dataset = {};
    this.disabled = false;
    this.readOnly = false;
    this.hidden = false;
    this.checked = false;
    this._value = '';
    this.maxLength = -1;
    this.eventsFired = [];
    this.classList = {
      _set: new Set(),
      add: (...c) => c.forEach(x => this.classList._set.add(x)),
      remove: (...c) => c.forEach(x => this.classList._set.delete(x)),
      toggle: (c, force) => {
        const has = this.classList._set.has(c);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this.classList._set.add(c);
        else this.classList._set.delete(c);
      },
      contains: c => this.classList._set.has(c),
    };

    for (const [k, v] of Object.entries(attrs)) {
      this.setAttribute(k, v);
    }
  }

  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get name() { return this.attrs.name || ''; }
  set name(v) { this.attrs.name = String(v); }
  get type() { return this.attrs.type || (this.tagName === 'INPUT' ? 'text' : ''); }
  set type(v) { this.attrs.type = String(v); }
  get placeholder() { return this.attrs.placeholder || ''; }
  get className() { return Array.from(this.classList._set).join(' '); }
  set className(v) {
    this.classList._set = new Set(String(v || '').split(/\s+/).filter(Boolean));
  }
  get value() {
    if (this.tagName === 'SELECT') {
      const opt = this.options[this.selectedIndex];
      return opt ? opt.value : '';
    }
    return this._value;
  }
  set value(v) {
    const s = String(v ?? '');
    if (this.tagName === 'SELECT') {
      const idx = this.options.findIndex(o => o.value === s);
      if (idx >= 0) this.selectedIndex = idx;
      this._value = s;
    } else {
      this._value = s;
    }
  }
  get options() {
    return this.children.filter(c => c.tagName === 'OPTION');
  }
  get selectedIndex() {
    if (this._selectedIndex === undefined) {
      const defIdx = this.options.findIndex(o => o.defaultSelected);
      if (defIdx >= 0) return defIdx;
      return this.options.length > 0 ? 0 : -1;
    }
    return this._selectedIndex;
  }
  set selectedIndex(i) { this._selectedIndex = i; }
  get children() {
    return this.childNodes.filter(n => n.nodeType === 1);
  }
  get form() {
    return this.closest('form');
  }
  get textContent() {
    return this.childNodes.map(n => n.textContent).join('');
  }
  set textContent(v) {
    this.childNodes = [new FakeText(String(v))];
    this.childNodes[0].parentNode = this;
  }

  setAttribute(k, v) {
    const key = k.toLowerCase();
    this.attrs[key] = String(v);
    if (key === 'class') this.className = v;
    if (key === 'value') this._value = String(v);
    if (key === 'maxlength') this.maxLength = parseInt(v, 10);
    if (key === 'disabled') this.disabled = true;
    if (key === 'readonly') this.readOnly = true;
    if (key === 'hidden') this.hidden = true;
    if (key === 'checked') this.checked = true;
    if (key === 'selected') this.defaultSelected = true;
  }
  getAttribute(k) {
    const key = k.toLowerCase();
    if (key === 'class') return this.className || null;
    return key in this.attrs ? this.attrs[key] : null;
  }
  addEventListener() {}
  click() {
    this.clickedCount = (this.clickedCount || 0) + 1;
    if (this.tagName === 'INPUT' && this.type === 'radio') {
      this.checked = true;
    }
    this.eventsFired.push('click');
  }
  dispatchEvent(ev) {
    this.eventsFired.push(ev.type);
    return true;
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  getBoundingClientRect() {
    return { width: 100, height: 30 };
  }
  attachShadow() {
    const sr = new FakeElement('shadow-root');
    const stubIds = [
      'tpa-launcher', 'tpa-launcher-label', 'tpa-badge',
      'tpa-backdrop', 'tpa-panel', 'tpa-min-btn', 'tpa-close-btn',
      'tpa-body', 'tpa-toast',
    ];
    stubIds.forEach(id => sr.appendChild(new FakeElement('div', { id })));
    sr.getElementById = id => sr.querySelector(`#${id}`);
    return sr;
  }
  cloneNode(deep) {
    const clone = new FakeElement(this.tagName, { ...this.attrs });
    clone._value = this._value;
    clone.className = this.className;
    if (deep) {
      for (const ch of this.childNodes) {
        clone.appendChild(ch.cloneNode(true));
      }
    }
    return clone;
  }
  matches(selector) {
    return selector.split(',').some(part => matchSimpleSelector(this, part.trim()));
  }
  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(selector) {
    const parts = selector.split(',').map(s => s.trim()).filter(Boolean);
    const out = [];
    const seen = new Set();

    const walk = (node, directOnly, subSel) => {
      for (const ch of node.children) {
        if (matchSimpleSelector(ch, subSel) && !seen.has(ch)) {
          seen.add(ch);
          out.push(ch);
        }
        if (!directOnly) walk(ch, false, subSel);
      }
    };

    for (const part of parts) {
      if (part.startsWith(':scope >')) {
        const sub = part.replace(/^:scope\s*>\s*/, '');
        walk(this, true, sub);
      } else {
        walk(this, false, part);
      }
    }
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function matchSimpleSelector(el, sel) {
  if (!sel || el.nodeType !== 1) return false;
  // :not(...) 展開
  const notMatches = [];
  let core = sel.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    notMatches.push(inner.trim());
    return '';
  });

  // 属性セレクタ抽出
  const attrChecks = [];
  core = core.replace(/\[([^\]=*"']+)(?:([*]?)=["']?([^\]"']*)["']?)?\]/g, (_, name, op, val) => {
    attrChecks.push({ name: name.trim(), op, val });
    return '';
  });

  // ID・クラス・タグ
  let remaining = core;
  const idMatch = remaining.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    remaining = remaining.replace(idMatch[0], '');
  }
  const classes = [];
  remaining = remaining.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
    classes.push(cls);
    return '';
  });
  for (const cls of classes) {
    if (!el.classList.contains(cls)) return false;
  }
  const tag = remaining.trim();
  if (tag && tag !== '*' && el.tagName !== tag.toUpperCase()) return false;

  for (const a of attrChecks) {
    const actual = el.getAttribute(a.name);
    if (a.op === undefined) {
      if (actual === null) return false;
    } else if (a.op === '*') {
      if (actual === null || !actual.includes(a.val)) return false;
    } else {
      if (actual !== a.val) return false;
    }
  }
  for (const notSel of notMatches) {
    if (matchSimpleSelector(el, notSel)) return false;
  }
  return true;
}

function h(tag, attrs = {}, children = []) {
  const el = new FakeElement(tag, attrs);
  for (const ch of Array.isArray(children) ? children : [children]) {
    if (ch === null || ch === undefined) continue;
    if (typeof ch === 'string') el.appendChild(new FakeText(ch));
    else el.appendChild(ch);
  }
  return el;
}

function createTestEnvironment(hostname = 'ticket.pia.jp') {
  const docEl = h('html', {}, [h('body')]);
  const body = docEl.children[0];
  const gmStore = {};

  const doc = {
    readyState: 'complete',
    documentElement: Object.assign(docEl, { clientWidth: 0 }),
    body,
    createElement: tag => new FakeElement(tag),
    querySelectorAll: sel => body.querySelectorAll(sel),
    querySelector: sel => body.querySelector(sel),
    getElementById: id => body.querySelector(`#${id}`),
    addEventListener: () => {},
    contains: node => body.contains(node),
  };

  const sandbox = {
    console,
    URLSearchParams,
    setTimeout: () => 0,
    clearTimeout: () => {},
    Event: FakeEvent,
    CSS: { escape: s => s.replace(/(["\\])/g, '\\$1') },
    document: doc,
    location: { hostname, href: `https://${hostname}/pia/apply` },
    innerHeight: 800,
    HTMLInputElement: { prototype: FakeElement.prototype },
    HTMLTextAreaElement: { prototype: FakeElement.prototype },
    HTMLSelectElement: { prototype: FakeElement.prototype },
    getComputedStyle: el => el.style || {},
    localStorage: {
      _d: {},
      getItem(k) { return k in this._d ? this._d[k] : null; },
      setItem(k, v) { this._d[k] = String(v); },
    },
    GM_getValue: (k, def) => (k in gmStore ? gmStore[k] : def),
    GM_setValue: (k, v) => { gmStore[k] = v; },
    GM_registerMenuCommand: () => {},
    __TICKET_AUTOFILL_EXPOSE_TEST_API__: true,
  };
  sandbox.window = sandbox;

  const code = fs.readFileSync(SCRIPT_PATH, 'utf8');
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'ticket-pia-autofill.user.js' });

  return {
    api: sandbox.__TICKET_AUTOFILL_API__,
    body,
    doc,
  };
}

// =========================================================================
// テスト実行
// =========================================================================
let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`✅ PASS: ${name}`);
}

const mainProfile = {
  id: 'main',
  label: '本人',
  lastName: '山田',
  firstName: '花子',
  lastNameKana: 'ヤマダ',
  firstNameKana: 'ハナコ',
  lastNameRomaji: 'Yamada',
  firstNameRomaji: 'Hanako',
  tel: '090-1234-5678',
  email: 'hanako@example.com',
  postalCode: '150-0001',
  prefecture: '東京都',
  city: '渋谷区神宮前',
  address1: '1-2-3',
  building: 'テストマンション101',
  birthYear: '1995',
  birthMonth: '4',
  birthDay: '15',
  gender: 'female',
  memberId: 'FC-998877',
  customFields: [{ key: '緊急連絡先', value: '08099998888' }],
};

const compProfile = {
  id: 'comp1',
  label: '同行者1',
  lastName: '佐藤',
  firstName: '健太',
  lastNameKana: 'サトウ',
  firstNameKana: 'ケンタ',
  lastNameRomaji: 'Sato',
  firstNameRomaji: 'Kenta',
  tel: '08055556666',
  email: 'kenta@example.com',
  postalCode: '5300001',
  prefecture: '大阪府',
  city: '大阪市北区梅田',
  address1: '2-4-9',
  building: '',
  birthYear: '1993',
  birthMonth: '11',
  birthDay: '8',
  gender: 'male',
  memberId: '',
  customFields: [],
};

// --- Unit tests for formatters ---
await test('日本語カナ・全角・半角変換ユーティリティ', () => {
  const { api } = createTestEnvironment();
  assert.equal(api.toFullWidthKatakana('やまだ'), 'ヤマダ');
  assert.equal(api.toFullWidthKatakana('ﾔﾏﾀﾞ ﾊﾟﾝﾀﾞ'), 'ヤマダ パンダ');
  assert.equal(api.toHiragana('ヤマダ'), 'やまだ');
  assert.equal(api.toHalfWidthKatakana('ガギグパピ'), 'ｶﾞｷﾞｸﾞﾊﾟﾋﾟ');
  assert.equal(api.toFullWidthAscii('1-2-3 A'), '１－２－３　Ａ');
});

await test('電話番号・郵便番号の分割とフォーマット', () => {
  const { api } = createTestEnvironment();
  assert.deepEqual(Array.from(api.splitPhone('09012345678')), ['090', '1234', '5678']);
  assert.deepEqual(Array.from(api.splitPhone('0312345678')), ['03', '1234', '5678']);
  assert.deepEqual(Array.from(api.splitPhone('0422-12-3456')), ['0422', '12', '3456']);
  assert.equal(api.formatPhoneSingle('090-1234-5678', 'ハイフンなし', 11, { preferNoHyphenTel: true }), '09012345678');
  assert.equal(api.formatPhoneSingle('09012345678', '例：090-0000-0000', 13, { preferNoHyphenTel: true }), '090-1234-5678');
  assert.deepEqual(Array.from(api.splitPostal('150-0001')), ['150', '0001']);
  assert.equal(api.formatPostalSingle('150-0001', 'ハイフンなし', 7, { preferNoHyphenPostal: true }), '1500001');
  assert.equal(api.formatPostalSingle('1500001', '例：123-4567', 8, { preferNoHyphenPostal: true }), '150-0001');
});

// --- Scenario 1: 特設受付テーブルフォーム ---
await test('シナリオ1: 特設受付フォーム（分割項目・全角住所・セレクト・ラジオ）', async () => {
  const { api, body, doc } = createTestEnvironment('w.pia.jp');
  const sei = h('input', { type: 'text', name: 'family_name', placeholder: '例：山田' });
  const mei = h('input', { type: 'text', name: 'given_name', placeholder: '例：花子' });
  const kSei = h('input', { type: 'text', name: 'kana_sei' });
  const kMei = h('input', { type: 'text', name: 'kana_mei' });
  const t1 = h('input', { type: 'tel', name: 'tel1', maxlength: '4' });
  const t2 = h('input', { type: 'tel', name: 'tel2', maxlength: '4' });
  const t3 = h('input', { type: 'tel', name: 'tel3', maxlength: '4' });
  const mail1 = h('input', { type: 'email', name: 'mail_addr' });
  const mail2 = h('input', { type: 'email', name: 'mail_confirm' });
  const z1 = h('input', { type: 'text', name: 'zip1', maxlength: '3' });
  const z2 = h('input', { type: 'text', name: 'zip2', maxlength: '4' });
  const pref = h('select', { name: 'pref_cd' }, [
    h('option', { value: '' }, '選択してください'),
    h('option', { value: '01' }, '北海道'),
    h('option', { value: '13' }, '東京都'),
    h('option', { value: '27' }, '大阪府'),
    h('option', { value: '40' }, '福岡県'),
    h('option', { value: '47' }, '沖縄県'),
  ]);
  const city = h('input', { type: 'text', name: 'addr1' });
  const banchi = h('input', { type: 'text', name: 'addr2' });
  const bldg = h('input', { type: 'text', name: 'addr3' });
  const by = h('select', { name: 'birth_y' }, [
    h('option', { value: '' }, '年'),
    h('option', { value: '1990' }, '1990年'),
    h('option', { value: '1995' }, '1995年'),
    h('option', { value: '2000' }, '2000年'),
  ]);
  const bm = h('select', { name: 'birth_m' }, [
    h('option', { value: '' }, '月'),
    ...Array.from({ length: 12 }, (_, i) => h('option', { value: String(i + 1) }, `${i + 1}`)),
  ]);
  const bd = h('select', { name: 'birth_d' }, [
    h('option', { value: '' }, '日'),
    ...Array.from({ length: 31 }, (_, i) => h('option', { value: String(i + 1) }, `${i + 1}`)),
  ]);
  const gMale = h('input', { type: 'radio', name: 'gender', value: '1' });
  const gFemale = h('input', { type: 'radio', name: 'gender', value: '2' });

  const form = h('form', {}, [
    h('table', {}, [
      h('tr', {}, [h('th', {}, 'お名前（漢字）'), h('td', {}, [sei, mei])]),
      h('tr', {}, [h('th', {}, 'フリガナ（全角カナ）'), h('td', {}, [kSei, kMei])]),
      h('tr', {}, [h('th', {}, '電話番号'), h('td', {}, [t1, '-', t2, '-', t3])]),
      h('tr', {}, [h('th', {}, 'メールアドレス'), h('td', {}, [mail1])]),
      h('tr', {}, [h('th', {}, 'メールアドレス（確認用）'), h('td', {}, [mail2])]),
      h('tr', {}, [h('th', {}, '郵便番号'), h('td', {}, [z1, '-', z2])]),
      h('tr', {}, [h('th', {}, '都道府県'), h('td', {}, [pref])]),
      h('tr', {}, [h('th', {}, '市区町村'), h('td', {}, [city])]),
      h('tr', {}, [h('th', {}, '番地'), h('td', {}, [banchi, h('div', {}, '※半角文字はご利用いただけません（全角で入力）')])]),
      h('tr', {}, [h('th', {}, '建物名・部屋番号'), h('td', {}, [bldg])]),
      h('tr', {}, [h('th', {}, '生年月日'), h('td', {}, [by, bm, bd])]),
      h('tr', {}, [h('th', {}, '性別'), h('td', {}, [h('label', {}, [gMale, ' 男性']), h('label', {}, [gFemale, ' 女性'])])]),
    ]),
  ]);
  body.appendChild(form);

  const res = await api.executeFill({ fallbackProfile: mainProfile, rootDoc: doc });
  assert.equal(res.filledCount, 19);
  assert.equal(sei.value, '山田');
  assert.equal(mei.value, '花子');
  assert.equal(kSei.value, 'ヤマダ');
  assert.equal(kMei.value, 'ハナコ');
  assert.equal(t1.value, '090');
  assert.equal(t2.value, '1234');
  assert.equal(t3.value, '5678');
  assert.equal(mail1.value, 'hanako@example.com');
  assert.equal(mail2.value, 'hanako@example.com');
  assert.equal(z1.value, '150');
  assert.equal(z2.value, '0001');
  assert.equal(pref.value, '13');
  assert.equal(city.value, '渋谷区神宮前');
  assert.equal(banchi.value, '１－２－３');
  assert.equal(bldg.value, 'テストマンション101');
  assert.equal(by.value, '1995');
  assert.equal(bm.value, '4');
  assert.equal(bd.value, '15');
  assert.equal(gFemale.checked, true);
  assert.equal(gMale.checked, false);
  assert.ok(sei.eventsFired.includes('input') && sei.eventsFired.includes('change'));
});

// --- Scenario 2 & 3: 申込者＋同行者の同時入力と親見出し干渉防止 ---
await test('シナリオ2・3: 申込者＋同行者の複数セクション自動振り分け', async () => {
  const { api, body, doc } = createTestEnvironment('ticket.pia.jp');
  const aSei = h('input', { type: 'text', name: 'a_sei', placeholder: '姓' });
  const aMei = h('input', { type: 'text', name: 'a_mei', placeholder: '名' });
  const aTel = h('input', { type: 'tel', name: 'a_tel', maxlength: '11' });

  const cSei = h('input', { type: 'text', name: 'c1_sei', placeholder: '姓' });
  const cMei = h('input', { type: 'text', name: 'c1_mei', placeholder: '名' });
  const cTel = h('input', { type: 'tel', name: 'c1_tel', maxlength: '11' });

  const page = h('div', {}, [
    // ページタイトルに両方含まれていても内側legendで正しく振り分けられること！
    h('h1', {}, '申込者・同行者情報入力'),
    h('form', {}, [
      h('fieldset', {}, [
        h('legend', {}, '申込者（来場者1）'),
        h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'お名前'), aSei, aMei]),
        h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, '電話番号（ハイフンなし）'), aTel]),
      ]),
      h('fieldset', {}, [
        h('legend', {}, '同行者1（来場者2）'),
        h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'お名前'), cSei, cMei]),
        h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, '電話番号（ハイフンなし）'), cTel]),
      ]),
    ]),
  ]);
  body.appendChild(page);

  const detected = api.scanPageFields(doc);
  assert.equal(detected.filter(d => d.roleKey === 'applicant').length, 3);
  assert.equal(detected.filter(d => d.roleKey === 'companion_1').length, 3);

  await api.executeFill({
    roleProfileMap: { applicant: mainProfile, companion_1: compProfile },
    rootDoc: doc,
  });

  assert.equal(aSei.value, '山田');
  assert.equal(aMei.value, '花子');
  assert.equal(aTel.value, '09012345678');
  assert.equal(cSei.value, '佐藤');
  assert.equal(cMei.value, '健太');
  assert.equal(cTel.value, '08055556666');
});

// --- Scenario 4: 主催者アンケート（汎用name="q1" + 推し名除外 + カスタム項目） ---
await test('シナリオ4: 主催者アンケート（ラベルのみ判定・下4桁・ひらがな・推し名除外・カスタム項目）', async () => {
  const { api, body, doc } = createTestEnvironment('t.pia.jp');
  api.setStore({ activeProfileId: 'main', profiles: [mainProfile] });

  const q1 = h('input', { type: 'text', name: 'q1', placeholder: '例：山田 太郎' });
  const q2 = h('input', { type: 'text', name: 'q2', placeholder: 'やまだ たろう' });
  const q3 = h('input', { type: 'text', name: 'q3', placeholder: '090-0000-0000' });
  const q4 = h('input', { type: 'text', name: 'q4', maxlength: '4' });
  const q5 = h('input', { type: 'text', name: 'q5' });
  const q6 = h('input', { type: 'text', name: 'q6' });
  const q7 = h('input', { type: 'text', name: 'q7' });

  body.appendChild(h('form', {}, [
    h('table', {}, [
      h('tr', {}, [h('th', {}, 'Q1. 来場者氏名'), h('td', {}, [q1])]),
      h('tr', {}, [h('th', {}, 'Q2. フリガナ（ひらがな）'), h('td', {}, [q2])]),
      h('tr', {}, [h('th', {}, 'Q3. 電話番号（ハイフンあり）'), h('td', {}, [q3])]),
      h('tr', {}, [h('th', {}, 'Q4. 電話番号下4桁'), h('td', {}, [q4])]),
      h('tr', {}, [h('th', {}, 'Q5. ファンクラブ会員番号'), h('td', {}, [q5])]),
      h('tr', {}, [h('th', {}, 'Q6. お目当ての推しメンバー名'), h('td', {}, [q6])]),
      h('tr', {}, [h('th', {}, 'Q7. 緊急連絡先'), h('td', {}, [q7])]),
    ]),
  ]));

  await api.executeFill({ fallbackProfile: mainProfile, rootDoc: doc });
  assert.equal(q1.value, '山田　花子');
  assert.equal(q2.value, 'やまだ　はなこ');
  assert.equal(q3.value, '090-1234-5678');
  assert.equal(q4.value, '5678');
  assert.equal(q5.value, 'FC-998877');
  assert.equal(q6.value, ''); // 推しメンバー名には絶対入れない！
  assert.equal(q7.value, '08099998888');
});

// --- Scenario 5: セキュリティ除外・既存値保護・ログイン画面保護 ---
await test('シナリオ5: カード番号・CVV・パスワード・検索・既存値・ログイン画面を安全に除外', async () => {
  const { api, body, doc } = createTestEnvironment('ticket.pia.jp');

  const search = h('input', { type: 'search', name: 'keyword', placeholder: '公演名で検索' });
  const prefilled = h('input', { type: 'text', name: 'full_name', value: '登録済み太郎' });
  const emptyMail = h('input', { type: 'email', name: 'mail' });
  const card = h('input', { type: 'text', name: 'credit_card_no' });
  const holder = h('input', { type: 'text', name: 'card_holder_name' });
  const cvv = h('input', { type: 'text', name: 'security_code' });
  const pwd = h('input', { type: 'password', name: 'password' });

  const mainForm = h('form', {}, [
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, '検索'), search]),
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, '氏名'), prefilled]),
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'メールアドレス'), emptyMail]),
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'クレジットカード番号'), card]),
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'カード名義人'), holder]),
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'セキュリティコード'), cvv]),
  ]);

  // 別途ログインフォーム
  const loginMail = h('input', { type: 'email', name: 'login_id' });
  const loginForm = h('form', {}, [
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'メールアドレス'), loginMail]),
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'パスワード'), pwd]),
  ]);

  body.appendChild(mainForm);
  body.appendChild(loginForm);

  const res = await api.executeFill({ fallbackProfile: mainProfile, overwrite: false, skipLoginForm: true, rootDoc: doc });
  assert.equal(res.filledCount, 1);
  assert.equal(emptyMail.value, 'hanako@example.com');
  assert.equal(prefilled.value, '登録済み太郎');
  assert.equal(search.value, '');
  assert.equal(card.value, '');
  assert.equal(holder.value, '');
  assert.equal(cvv.value, '');
  assert.equal(pwd.value, '');
  assert.equal(loginMail.value, '');
});

// --- Scenario 6: 1行1項目（姓・名が別行）＆ 非表示セクション除外 & 住所都道府県重複回避 ---
await test('シナリオ6: 1行1項目の姓名・非表示タブ除外・都道府県重複回避', async () => {
  const { api, body, doc } = createTestEnvironment('ticket.pia.jp');

  const rowSei = h('input', { type: 'text', name: 'f1' });
  const rowMei = h('input', { type: 'text', name: 'f2' });
  const rowKanaSei = h('input', { type: 'text', name: 'f3' });
  const rowKanaMei = h('input', { type: 'text', name: 'f4' });
  const pref = h('select', { name: 'pref' }, [
    h('option', { value: '' }, '選択'),
    h('option', { value: '北海道' }, '北海道'),
    h('option', { value: '東京都' }, '東京都'),
    h('option', { value: '大阪府' }, '大阪府'),
    h('option', { value: '福岡県' }, '福岡県'),
    h('option', { value: '沖縄県' }, '沖縄県'),
  ]);
  const restAddr = h('input', { type: 'text', name: 'address' });
  const hiddenInput = h('input', { type: 'text', name: 'hidden_name' });
  const hiddenSection = h('section', {}, [h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, '氏名'), hiddenInput])]);
  hiddenSection.style.display = 'none';

  body.appendChild(h('form', {}, [
    h('table', {}, [
      h('tr', {}, [h('th', {}, '氏名（姓）'), h('td', {}, [rowSei])]),
      h('tr', {}, [h('th', {}, '氏名（名）'), h('td', {}, [rowMei])]),
      h('tr', {}, [h('th', {}, 'フリガナ（セイ）'), h('td', {}, [rowKanaSei])]),
      h('tr', {}, [h('th', {}, 'フリガナ（メイ）'), h('td', {}, [rowKanaMei])]),
      h('tr', {}, [h('th', {}, '都道府県'), h('td', {}, [pref])]),
      h('tr', {}, [h('th', {}, '住所'), h('td', {}, [restAddr])]),
    ]),
  ]));
  body.appendChild(hiddenSection);

  await api.executeFill({ fallbackProfile: mainProfile, rootDoc: doc });
  assert.equal(rowSei.value, '山田');
  assert.equal(rowMei.value, '花子');
  assert.equal(rowKanaSei.value, 'ヤマダ');
  assert.equal(rowKanaMei.value, 'ハナコ');
  assert.equal(pref.value, '東京都');
  // 都道府県セレクトが同画面にあるので、住所欄には「東京都」を重複させず市区町村以降が入る！
  assert.equal(restAddr.value, '渋谷区神宮前1-2-3テストマンション101');
  assert.equal(hiddenInput.value, '');
});

// --- Scenario 7: 通常DOM上の自UI(#tpa-root)内の入力欄が誤って自動入力・カウントされないこと ---
await test('シナリオ7: 通常DOM上の自UI(#tpa-root)内フォームは完全に除外される', async () => {
  const { api, body, doc } = createTestEnvironment('ticket.pia.jp');

  // スクリプト自身の設定画面と同じ構造が通常DOM上(#tpa-root内)に存在している状態を再現
  const uiRoot = body.querySelector('#tpa-root') || body.appendChild(h('div', { id: 'tpa-root' }));
  const settingsLastName = h('input', { type: 'text', id: 'tpa-f-lastName', class: 'tpa-input' });
  const settingsEmail = h('input', { type: 'email', id: 'tpa-f-email', class: 'tpa-input' });
  uiRoot.appendChild(h('div', { class: 'tpa-field' }, [
    h('label', { class: 'tpa-label', for: 'tpa-f-lastName' }, '姓（漢字）'),
    settingsLastName,
  ]));
  uiRoot.appendChild(h('div', { class: 'tpa-field' }, [
    h('label', { class: 'tpa-label', for: 'tpa-f-email' }, 'メールアドレス'),
    settingsEmail,
  ]));

  // 本来のページ側フォーム
  const pageEmail = h('input', { type: 'email', name: 'user_mail' });
  body.appendChild(h('form', {}, [
    h('div', { class: 'form-row' }, [h('div', { class: 'form-label' }, 'メールアドレス'), pageEmail]),
  ]));

  const detected = api.scanPageFields(doc);
  assert.equal(detected.length, 1);
  assert.equal(detected[0].el, pageEmail);

  const res = await api.executeFill({ fallbackProfile: mainProfile, rootDoc: doc });
  assert.equal(res.filledCount, 1);
  assert.equal(pageEmail.value, 'hanako@example.com');
  assert.equal(settingsLastName.value, '');
  assert.equal(settingsEmail.value, '');
});

// --- Scenario 8: チケットぴあ本番会員登録ページ(RegisterNormalAction.do)の完全再現 ---
await test('シナリオ8: チケットぴあ本番会員登録(RegisterNormalAction.do)実HTML再現', async () => {
  const { api, body, doc } = createTestEnvironment('ticket-account.pia.jp');

  const wrapPiaRow = (labelText, innerNodes) =>
    h('div', { class: 'column2 column2--registerForm' }, [
      h('div', { class: 'column2--registerForm--narrow' }, [
        h('p', { class: 'text fontWeight--bold' }, labelText),
        h('div', { class: 'required' }, '必須'),
      ]),
      h('div', { class: 'column2--registerForm--wide' }, [
        h('div', { class: 'tooltipArea tooltipArea--attention' }, [
          h('div', { class: 'tooltipArea__outher--absolute' }),
          ...innerNodes,
        ]),
      ]),
    ]);

  const mail1 = h('input', { id: 'mail1', type: 'text', name: 'email1', placeholder: '(例) pia.taro@pia.co.jp', class: 'formInputText__input enq-item' });
  const pass1 = h('input', { id: 'password', type: 'password', name: 'passwd', class: 'formInputText__input' });
  const pass2 = h('input', { id: 'password2', type: 'password', name: 'passwdConfirm', class: 'formInputText__input' });
  const lastNm = h('input', { id: 'surname', type: 'text', name: 'lastNm', placeholder: '全角', class: 'formInputText__input enq-item buyer_last_name js-autoKana-origin' });
  const fastNm = h('input', { id: 'name', type: 'text', name: 'fastNm', placeholder: '全角', class: 'formInputText__input enq-item buyer_first_name js-autoKana-origin' });
  const lastKn = h('input', { id: 'surnamekana', type: 'text', name: 'lastKn', placeholder: '全角カタカナ', class: 'formInputText__input enq-item buyer_last_name_kana' });
  const fastKn = h('input', { id: 'namekana', type: 'text', name: 'fastKn', placeholder: '全角カタカナ', class: 'formInputText__input enq-item buyer_first_name_kana' });

  // ぴあ本番と同じく value属性なし＆カスタムCSSでラジオ本体は opacity:0
  const sex1 = h('input', { type: 'radio', name: 'sexTyp', id: 'sexTyp1', class: 'formInputRadio__input enq-item' });
  const sex2 = h('input', { type: 'radio', name: 'sexTyp', id: 'sexTyp2', class: 'formInputRadio__input enq-item' });
  const sex3 = h('input', { type: 'radio', name: 'sexTyp', id: 'sexTyp3', class: 'formInputRadio__input enq-item' });
  const sex4 = h('input', { type: 'radio', name: 'sexTyp', id: 'sexTyp4', class: 'formInputRadio__input enq-item' });
  [sex1, sex2, sex3, sex4].forEach(r => { r.style.opacity = '0'; });

  const birthdY = h('select', { name: 'birthdY', id: 'year', class: 'formSelect__select' }, [
    h('option', { value: '1989' }, '1989年'),
    h('option', { value: '1990', selected: 'selected' }, '1990年'),
    h('option', { value: '1995' }, ''),
    h('option', { value: '2000' }, '2000年'),
  ]);
  const birthdM = h('select', { name: 'birthdM', id: 'month', class: 'formSelect__select' }, [
    h('option', { value: '' }, '選択してください'),
    ...Array.from({ length: 12 }, (_, i) => h('option', { value: String(i + 1).padStart(2, '0') }, `${i + 1}月`)),
  ]);
  const birthdD = h('select', { name: 'birthdD', id: 'day', class: 'formSelect__select' }, [
    h('option', { value: '' }, '選択してください'),
    ...Array.from({ length: 31 }, (_, i) => h('option', { value: String(i + 1).padStart(2, '0') }, `${i + 1}日`)),
  ]);

  const tel1 = h('input', { id: 'tel1', type: 'tel', name: 'telno1', maxlength: '5', placeholder: '090' });
  const tel2 = h('input', { id: 'tel2', type: 'tel', name: 'telno2', maxlength: '4', placeholder: '1234' });
  const tel3 = h('input', { id: 'tel3', type: 'tel', name: 'telno3', maxlength: '4', placeholder: '5678' });

  const news1 = h('input', { type: 'radio', name: 'sendMembNewsMlFlg', id: 'sendMembNewsMlFlg1', checked: 'checked' });
  const news2 = h('input', { type: 'radio', name: 'sendMembNewsMlFlg', id: 'sendMembNewsMlFlg2' });
  const terms = h('input', { type: 'checkbox', name: 'terms_of_use', id: 'terms_of_use' });

  body.appendChild(h('form', { id: 'form_id', name: 'NT0202S03Form' }, [
    h('section', { class: 'content__section' }, [
      h('h2', { class: 'h2Title' }, '会員情報'),
      h('div', { class: 'content__inner' }, [
        wrapPiaRow('ぴあ会員ID（メールアドレス）', [h('p', { class: 'formInputText' }, [mail1])]),
        wrapPiaRow('パスワード', [h('p', { class: 'formInputText' }, [pass1])]),
        wrapPiaRow('パスワード再入力', [h('p', { class: 'formInputText' }, [pass2])]),
        wrapPiaRow('姓', [h('p', { class: 'formInputText' }, [lastNm])]),
        wrapPiaRow('名', [h('p', { class: 'formInputText' }, [fastNm])]),
        wrapPiaRow('セイ', [h('p', { class: 'formInputText' }, [lastKn])]),
        wrapPiaRow('メイ', [h('p', { class: 'formInputText' }, [fastKn])]),
        wrapPiaRow('性別', [
          h('ul', { class: 'list--side list--gender' }, [
            h('li', {}, [sex1, h('label', { for: 'sexTyp1' }, '男性')]),
            h('li', {}, [sex2, h('label', { for: 'sexTyp2' }, '女性')]),
            h('li', {}, [sex3, h('label', { for: 'sexTyp3' }, 'その他')]),
            h('li', {}, [sex4, h('label', { for: 'sexTyp4' }, '回答しない')]),
          ]),
        ]),
        wrapPiaRow('生年月日', [h('div', { class: 'formSelect' }, [birthdY, birthdM, birthdD])]),
        wrapPiaRow('電話番号', [h('p', { class: 'formInputText' }, [tel1, h('span', {}, '-'), tel2, h('span', {}, '-'), tel3])]),
        wrapPiaRow('メール配信設定', [
          h('ul', { class: 'list--side' }, [
            h('li', {}, [news1, h('label', { for: 'sendMembNewsMlFlg1' }, '受信する')]),
            h('li', {}, [news2, h('label', { for: 'sendMembNewsMlFlg2' }, '受信しない')]),
          ]),
        ]),
        h('p', { class: 'formInputCheckBox' }, [terms, h('label', { for: 'terms_of_use' }, '会員規約に同意する')]),
      ]),
    ]),
  ]));

  const res = await api.executeFill({ fallbackProfile: mainProfile, overwrite: false, rootDoc: doc });
  assert.equal(mail1.value, 'hanako@example.com');
  assert.equal(pass1.value, '');
  assert.equal(pass2.value, '');
  assert.equal(lastNm.value, '山田');
  assert.equal(fastNm.value, '花子');
  assert.equal(lastKn.value, 'ヤマダ');
  assert.equal(fastKn.value, 'ハナコ');
  assert.equal(sex2.checked, true);
  assert.equal(sex1.checked, false);
  assert.equal(birthdY.value, '1995');
  assert.equal(birthdM.value, '04');
  assert.equal(birthdD.value, '15');
  assert.equal(tel1.value, '090');
  assert.equal(tel2.value, '1234');
  assert.equal(tel3.value, '5678');
  assert.equal(news1.checked, true);
  assert.equal(news2.checked, false);
  assert.equal(terms.checked, false);
  assert.equal(res.filledCount, 12);
});

// --- Scenario 9: va.pia.jp（非会員特設受付フォーム）全17項目＋#zip_search自動クリック ---
await test('シナリオ9: va.pia.jp 特設受付フォーム（全項目・全角番地・0埋め月日・照会PW・郵便番号検索自動クリック）', async () => {
  const { api, body, doc } = createTestEnvironment('va.pia.jp');

  const vaProfile = Object.assign({}, mainProfile, {
    birthMonth: '4',
    birthDay: '8',
    gender: 'other',
    inquiryPassword: 'PiaTest1234',
  });

  const lnm = h('input', { type: 'text', name: 'cstmr_lnm' });
  const fnm = h('input', { type: 'text', name: 'cstmr_fnm' });
  const lkn = h('input', { type: 'text', name: 'cstmr_lkn' });
  const fkn = h('input', { type: 'text', name: 'cstmr_fkn' });
  const sex1 = h('input', { type: 'radio', name: 'sex_typ', value: '1' });
  const sex2 = h('input', { type: 'radio', name: 'sex_typ', value: '2' });
  const sex8 = h('input', { type: 'radio', name: 'sex_typ', value: '8' });
  const sex9 = h('input', { type: 'radio', name: 'sex_typ', value: '9' });
  const by = h('input', { type: 'number', name: 'birth_yyyy' });
  const bm = h('input', { type: 'text', name: 'birth_mm' });
  const bd = h('input', { type: 'text', name: 'birth_dd' });
  const t1 = h('input', { type: 'tel', name: 'telno1' });
  const t2 = h('input', { type: 'tel', name: 'telno2' });
  const t3 = h('input', { type: 'tel', name: 'telno3' });
  const ml1 = h('input', { type: 'email', name: 'ml_addr' });
  const ml2 = h('input', { type: 'email', name: 'ml_addr_cnfm' });
  const z1 = h('input', { type: 'text', name: 'cmnt01' });
  const z2 = h('input', { type: 'text', name: 'cmnt02' });
  const zipBtn = h('button', { type: 'button', id: 'zip_search' }, '住所検索');
  const addr = h('input', { type: 'text', name: 'cmnt14' });
  const inqPw = h('input', { type: 'password', name: 'gnrl_cstmr_passwd' });
  // 通常のログイン/会員パスワード欄（混在しても絶対に入力されないこと！）
  const otherPw = h('input', { type: 'password', name: 'passwd' });

  body.appendChild(h('form', {}, [
    lnm, fnm, lkn, fkn,
    sex1, sex2, sex8, sex9,
    by, bm, bd,
    t1, t2, t3,
    ml1, ml2,
    z1, z2, zipBtn, addr,
    inqPw, otherPw,
  ]));

  const res = await api.executeFill({
    fallbackProfile: vaProfile,
    overwrite: false,
    zipSearchDelayMs: 0,
    rootDoc: doc,
  });

  assert.equal(lnm.value, '山田');
  assert.equal(fnm.value, '花子');
  assert.equal(lkn.value, 'ヤマダ');
  assert.equal(fkn.value, 'ハナコ');
  assert.equal(sex8.checked, true);
  assert.equal(sex2.checked, false);
  assert.equal(by.value, '1995');
  assert.equal(bm.value, '04');
  assert.equal(bd.value, '08');
  assert.equal(t1.value, '090');
  assert.equal(t2.value, '1234');
  assert.equal(t3.value, '5678');
  assert.equal(ml1.value, 'hanako@example.com');
  assert.equal(ml2.value, 'hanako@example.com');
  assert.equal(z1.value, '150');
  assert.equal(z2.value, '0001');
  assert.equal(addr.value, '１－２－３');
  assert.equal(inqPw.value, 'PiaTest1234');
  assert.equal(otherPw.value, ''); // 通常パスワード欄は絶対に入力されない！
  assert.equal(res.triggeredZipSearch, true);
  assert.equal(zipBtn.clickedCount, 1);
  assert.equal(res.filledCount, 17);
});

// --- Scenario 10: 申込控えの保存・共有テキスト・LINE URL・GoogleカレンダーURL・ページ自動読取 ---
await test('シナリオ10: 申込控え（一覧保存・共有テキスト・LINE・GoogleカレンダーURL・自動読取）', () => {
  const { api, body, doc } = createTestEnvironment('va.pia.jp');

  // 1) 申込完了ページを再現して自動読取を検証
  doc.title = '申込完了：チケットぴあ';
  body.appendChild(h('div', { class: 'complete-box' }, [
    h('h1', {}, '申込完了'),
    h('p', {}, '公演名：サンプルライブ 2027 東京公演\n'),
    h('p', {}, '申込受付番号：1234-5678-9012\n'),
    h('p', {}, '抽選結果発表：2027年1月15日(金) 18:00頃より\n'),
    h('p', {}, '入金期限：2027年1月18日(月) 23:59まで\n'),
  ]));

  const extracted = api.extractApplicationMemoFromPage(doc, new Date('2026-12-21T00:00:00Z'));
  assert.equal(extracted.title, 'サンプルライブ 2027 東京公演');
  assert.equal(extracted.receiptNo, '1234-5678-9012');
  assert.equal(extracted.resultDate, '2027-01-15');
  assert.equal(extracted.resultTime, '18:00');
  assert.equal(extracted.paymentDeadline, '2027-01-18');
  assert.equal(extracted.inquiryUrl, 'https://va.pia.jp/pia/apply');

  // 2) ストア保存＆復元（memos永続化）
  const memo = api.createEmptyMemo(Object.assign({}, extracted, { note: '2枚・同行者A' }));
  api.setStore({ profiles: [mainProfile], memos: [memo] });
  assert.equal(api.getStore().memos.length, 1);
  assert.equal(api.getStore().memos[0].receiptNo, '1234-5678-9012');

  // 3) Keep/LINE共有用テキストとLINE URL
  const shareText = api.formatMemoShareText(memo);
  assert.ok(shareText.includes('サンプルライブ 2027 東京公演'));
  assert.ok(shareText.includes('1234-5678-9012'));
  assert.ok(shareText.includes('2027/01/15 18:00'));
  assert.ok(shareText.includes('2027/01/18'));
  const lineUrl = api.buildLineShareUrl(memo);
  assert.ok(lineUrl.startsWith('https://line.me/R/share?text='));
  assert.ok(decodeURIComponent(lineUrl).includes('1234-5678-9012'));

  // 4) GoogleカレンダーURL（時刻指定: 2027-01-15 18:00 JST => 09:00-09:30 UTC）
  const calUrl = api.buildGoogleCalendarUrl(memo, 'result');
  const parsedCal = new URL(calUrl);
  assert.equal(parsedCal.origin + parsedCal.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(parsedCal.searchParams.get('action'), 'TEMPLATE');
  assert.equal(parsedCal.searchParams.get('dates'), '20270115T090000Z/20270115T093000Z');
  assert.equal(parsedCal.searchParams.get('ctz'), 'Asia/Tokyo');
  assert.ok(parsedCal.searchParams.get('text').includes('当落発表'));
  assert.ok(parsedCal.searchParams.get('details').includes('1234-5678-9012'));

  // 5) GoogleカレンダーURL（終日・年跨ぎ & 入金期限）
  const payCalUrl = api.buildGoogleCalendarUrl(memo, 'payment');
  const parsedPay = new URL(payCalUrl);
  assert.equal(parsedPay.searchParams.get('dates'), '20270118/20270119');
  assert.ok(parsedPay.searchParams.get('text').includes('入金期限'));

  const yearEndMemo = api.createEmptyMemo({ title: '年越しライブ', resultDate: '2026-12-31', resultTime: '' });
  const parsedYearEnd = new URL(api.buildGoogleCalendarUrl(yearEndMemo, 'result'));
  assert.equal(parsedYearEnd.searchParams.get('dates'), '20261231/20270101');
});

console.log(`\n🎉 全 ${passed} 件のテストに合格しました！`);
