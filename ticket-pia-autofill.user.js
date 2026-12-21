// ==UserScript==
// @name         チケットぴあ 入力補助ツール（汎用プロフィール入力）
// @namespace    https://github.com/kunekune369/ticket-pia-autofill
// @homepageURL  https://github.com/kunekune369/ticket-pia-autofill
// @version      1.1.0
// @description  チケットぴあ等の購入・申込フォームで、事前に保存した氏名・カナ・電話番号・メールアドレス・住所・同行者情報などをワンタップ（または自動）で入力補助します。申込控えの保存・Google Keep/LINE共有・Googleカレンダー登録にも対応。Android Firefox / Windows対応。
// @author       kunekune369
// @match        https://*.pia.jp/*
// @match        http://*.pia.jp/*
// @match        https://*.moala.live/*
// @match        https://*.moala.fun/*
// @updateURL    https://raw.githubusercontent.com/kunekune369/ticket-pia-autofill/main/ticket-pia-autofill.user.js
// @downloadURL  https://raw.githubusercontent.com/kunekune369/ticket-pia-autofill/main/ticket-pia-autofill.user.js
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// ==/UserScript==

/*
 * 【将来のサイト拡張メモ】
 * 他のチケットサイトにも広げたい場合は、上の ==UserScript== ブロック内に以下を追記し、@version を上げてGitHubへ反映してください:
 *    // @match        https://*.eplus.jp/*
 *    // @match        https://*.l-tike.com/*
 *    // @match        https://ticket.rakuten.co.jp/*
 *    // @match        https://t.livepocket.jp/*
 *    // @match        https://ticket.tickebo.jp/*
 */

(function () {
  'use strict';

  // 二重起動防止
  if (window.__TICKET_AUTOFILL_INITIALIZED__) {
    return;
  }
  window.__TICKET_AUTOFILL_INITIALIZED__ = true;

  // =========================================================================
  // 1. サイト別設定（将来、別サイトを追加・微調整するときはここを編集）
  // =========================================================================
  const SITE_PROFILES = [
    {
      id: 'ticket-pia',
      name: 'チケットぴあ',
      hostPattern: /(^|\.)(pia\.jp|moala\.(live|fun))$/i,
      preferNoHyphenTel: true,
      preferNoHyphenPostal: true,
      preferFullWidthKana: true,
      zipSearchSelectors: ['#zip_search'],
      // チケットぴあ本番フォーム（va.pia.jp 特設・非会員受付等）の明示ルール
      extraRules: [
        { selector: 'input[name="cstmr_lnm"]', fieldType: 'lastName' },
        { selector: 'input[name="cstmr_fnm"]', fieldType: 'firstName' },
        { selector: 'input[name="cstmr_lkn"]', fieldType: 'lastNameKana' },
        { selector: 'input[name="cstmr_fkn"]', fieldType: 'firstNameKana' },
        { selector: 'input[name="sex_typ"], select[name="sex_typ"]', fieldType: 'gender' },
        { selector: 'input[name="birth_yyyy"], select[name="birth_yyyy"]', fieldType: 'birthYear' },
        { selector: 'input[name="birth_mm"], select[name="birth_mm"]', fieldType: 'birthMonth' },
        { selector: 'input[name="birth_dd"], select[name="birth_dd"]', fieldType: 'birthDay' },
        { selector: 'input[name="telno1"]', fieldType: 'telPart1' },
        { selector: 'input[name="telno2"]', fieldType: 'telPart2' },
        { selector: 'input[name="telno3"]', fieldType: 'telPart3' },
        { selector: 'input[name="ml_addr"], input[name="ml_addr_cnfm"]', fieldType: 'email' },
        { selector: 'input[name="cmnt01"]', fieldType: 'postalPart1' },
        { selector: 'input[name="cmnt02"]', fieldType: 'postalPart2' },
        { selector: 'input[name="cmnt14"]', fieldType: 'address1', forceFullWidth: true },
        { selector: 'input[name="gnrl_cstmr_passwd"]', fieldType: 'inquiryPassword', allowPasswordInput: true },
      ],
    },
    {
      id: 'eplus',
      name: 'イープラス',
      hostPattern: /(^|\.)eplus\.jp$/i,
      preferNoHyphenTel: true,
      preferNoHyphenPostal: true,
      preferFullWidthKana: true,
      extraRules: [],
    },
    {
      id: 'l-tike',
      name: 'ローソンチケット',
      hostPattern: /(^|\.)l-tike\.com$/i,
      preferNoHyphenTel: true,
      preferNoHyphenPostal: true,
      preferFullWidthKana: true,
      extraRules: [],
    },
    {
      id: 'generic',
      name: '汎用モード',
      hostPattern: /.*/,
      preferNoHyphenTel: true,
      preferNoHyphenPostal: true,
      preferFullWidthKana: true,
      extraRules: [],
    },
  ];

  const PREFECTURES = [
    '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
    '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
    '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県',
    '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県',
    '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県',
    '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県',
    '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県',
  ];

  const STORAGE_KEY = 'ticket_autofill_store_v1';

  // =========================================================================
  // 2. ストレージ管理（GM_getValue/GM_setValue + localStorageフォールバック）
  // =========================================================================
  function createEmptyProfile(id, label) {
    return {
      id: id || 'profile_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      label: label || '本人',
      lastName: '',
      firstName: '',
      lastNameKana: '',
      firstNameKana: '',
      lastNameRomaji: '',
      firstNameRomaji: '',
      tel: '',
      email: '',
      postalCode: '',
      prefecture: '',
      city: '',
      address1: '',
      building: '',
      birthYear: '',
      birthMonth: '',
      birthDay: '',
      gender: '', // 'male' | 'female' | 'other' | 'no_answer' | ''
      memberId: '',
      inquiryPassword: '', // va.pia.jp 等の非会員特設受付で使う申込状況照会用パスワード（任意）
      customFields: [], // [{ key: '緊急連絡先', value: '...' }]
    };
  }

  function createEmptyMemo(partial) {
    const base = {
      id: 'memo_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      title: '',
      receiptNo: '',
      resultDate: '',      // YYYY-MM-DD
      resultTime: '',      // HH:MM
      paymentDeadline: '', // YYYY-MM-DD
      inquiryUrl: '',
      note: '',
      createdAt: new Date().toISOString(),
    };
    return Object.assign(base, partial || {});
  }

  function createDefaultStore() {
    const mainProfile = createEmptyProfile('main', '本人');
    return {
      version: 1,
      activeProfileId: mainProfile.id,
      profiles: [mainProfile],
      memos: [],
      settings: {
        autoFillOnLoad: false,       // ページ表示時の自動入力（初期値OFFで安全重視）
        overwriteExisting: false,    // すでに入力済みの欄を上書きしない
        highlightFilled: true,       // 入力した欄を緑枠で強調
        autoFullWidthAddress: true,  // 「全角」指定がある住所欄を自動で全角変換
        autoClickZipSearch: true,    // 郵便番号入力後に住所自動検索ボタン(#zip_search)を押す
        launcherMinimized: false,    // フローティングボタンを小さく畳むか
        launcherBottomPx: 22,        // ボタンの縦位置（ドラッグで変更可）
      },
    };
  }

  function safeGMGet(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') {
        const val = GM_getValue(key, null);
        if (val !== null && val !== undefined) return val;
      }
    } catch (_) {
      // ignore
    }
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (_) {
      // ignore
    }
    return fallback;
  }

  function safeGMSet(key, value) {
    let saved = false;
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(key, value);
        saved = true;
      }
    } catch (_) {
      // ignore
    }
    if (!saved) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch (_) {
        // ignore
      }
    }
  }

  function normalizeStore(raw) {
    const def = createDefaultStore();
    if (!raw || typeof raw !== 'object') return def;
    const profiles = Array.isArray(raw.profiles) && raw.profiles.length > 0
      ? raw.profiles.map((p, idx) => Object.assign(
          createEmptyProfile(p.id || ('profile_' + idx), p.label || (idx === 0 ? '本人' : `同行者${idx}`)),
          p,
          {
            customFields: Array.isArray(p.customFields)
              ? p.customFields.filter(c => c && typeof c === 'object').map(c => ({
                  key: String(c.key || ''),
                  value: String(c.value || ''),
                }))
              : [],
          }
        ))
      : def.profiles;

    const memos = Array.isArray(raw.memos)
      ? raw.memos.filter(m => m && typeof m === 'object').map((m, idx) => createEmptyMemo(Object.assign(
          { id: 'memo_' + idx },
          m,
          {
            title: String(m.title || ''),
            receiptNo: String(m.receiptNo || ''),
            resultDate: String(m.resultDate || ''),
            resultTime: String(m.resultTime || ''),
            paymentDeadline: String(m.paymentDeadline || ''),
            inquiryUrl: String(m.inquiryUrl || ''),
            note: String(m.note || ''),
            createdAt: String(m.createdAt || new Date().toISOString()),
          }
        )))
      : [];

    const activeExists = profiles.some(p => p.id === raw.activeProfileId);
    return {
      version: 1,
      activeProfileId: activeExists ? raw.activeProfileId : profiles[0].id,
      profiles,
      memos,
      settings: Object.assign({}, def.settings, raw.settings || {}),
    };
  }

  let store = normalizeStore(safeGMGet(STORAGE_KEY, null));

  function saveStore() {
    safeGMSet(STORAGE_KEY, store);
  }

  function getActiveProfile() {
    return store.profiles.find(p => p.id === store.activeProfileId) || store.profiles[0];
  }

  function getSiteProfile() {
    const host = (window.location && window.location.hostname) || '';
    return SITE_PROFILES.find(s => s.hostPattern.test(host)) || SITE_PROFILES[SITE_PROFILES.length - 1];
  }

  function isProfileEmpty(profile) {
    if (!profile) return true;
    const keys = [
      'lastName', 'firstName', 'lastNameKana', 'firstNameKana',
      'tel', 'email', 'postalCode', 'prefecture', 'city', 'address1',
      'birthYear', 'memberId',
    ];
    return keys.every(k => !String(profile[k] || '').trim()) &&
      (!profile.customFields || profile.customFields.every(c => !String(c.value || '').trim()));
  }

  // =========================================================================
  // 3. 日本語テキスト変換・フォーマットユーティリティ
  // =========================================================================
  const HALF_KANA_MAP = {
    'ガ': 'ｶﾞ', 'ギ': 'ｷﾞ', 'グ': 'ｸﾞ', 'ゲ': 'ｹﾞ', 'ゴ': 'ｺﾞ',
    'ザ': 'ｻﾞ', 'ジ': 'ｼﾞ', 'ズ': 'ｽﾞ', 'ゼ': 'ｾﾞ', 'ゾ': 'ｿﾞ',
    'ダ': 'ﾀﾞ', 'ヂ': 'ﾁﾞ', 'ヅ': 'ﾂﾞ', 'デ': 'ﾃﾞ', 'ド': 'ﾄﾞ',
    'バ': 'ﾊﾞ', 'ビ': 'ﾋﾞ', 'ブ': 'ﾌﾞ', 'ベ': 'ﾍﾞ', 'ボ': 'ﾎﾞ',
    'パ': 'ﾊﾟ', 'ピ': 'ﾋﾟ', 'プ': 'ﾌﾟ', 'ペ': 'ﾍﾟ', 'ポ': 'ﾎﾟ',
    'ヴ': 'ｳﾞ', 'ヷ': 'ﾜﾞ', 'ヺ': 'ｦﾞ',
    'ア': 'ｱ', 'イ': 'ｲ', 'ウ': 'ｳ', 'エ': 'ｴ', 'オ': 'ｵ',
    'カ': 'ｶ', 'キ': 'ｷ', 'ク': 'ｸ', 'ケ': 'ｹ', 'コ': 'ｺ',
    'サ': 'ｻ', 'シ': 'ｼ', 'ス': 'ｽ', 'セ': 'ｾ', 'ソ': 'ｿ',
    'タ': 'ﾀ', 'チ': 'ﾁ', 'ツ': 'ﾂ', 'テ': 'ﾃ', 'ト': 'ﾄ',
    'ナ': 'ﾅ', 'ニ': 'ﾆ', 'ヌ': 'ﾇ', 'ネ': 'ﾈ', 'ノ': 'ﾉ',
    'ハ': 'ﾊ', 'ヒ': 'ﾋ', 'フ': 'ﾌ', 'ヘ': 'ﾍ', 'ホ': 'ﾎ',
    'マ': 'ﾏ', 'ミ': 'ﾐ', 'ム': 'ﾑ', 'メ': 'ﾒ', 'モ': 'ﾓ',
    'ヤ': 'ﾔ', 'ユ': 'ﾕ', 'ヨ': 'ﾖ',
    'ラ': 'ﾗ', 'リ': 'ﾘ', 'ル': 'ﾙ', 'レ': 'ﾚ', 'ロ': 'ﾛ',
    'ワ': 'ﾜ', 'ヲ': 'ｦ', 'ン': 'ﾝ',
    'ァ': 'ｧ', 'ィ': 'ｨ', 'ゥ': 'ｩ', 'ェ': 'ｪ', 'ォ': 'ｫ',
    'ッ': 'ｯ', 'ャ': 'ｬ', 'ュ': 'ｭ', 'ョ': 'ｮ',
    'ー': 'ｰ', '　': ' ',
  };

  const FULL_KANA_MAP = {};
  Object.keys(HALF_KANA_MAP).forEach(full => {
    FULL_KANA_MAP[HALF_KANA_MAP[full]] = full;
  });

  function toHalfWidthAscii(str) {
    return String(str || '')
      .replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/[－ー―‐−]/g, '-')
      .replace(/　/g, ' ');
  }

  function toFullWidthAscii(str) {
    return String(str || '')
      .replace(/[!-~]/g, ch => {
        if (ch === '-') return '－';
        return String.fromCharCode(ch.charCodeAt(0) + 0xFEE0);
      })
      .replace(/ /g, '　');
  }

  function toFullWidthKatakana(str) {
    let s = String(str || '');
    // 半角カナ（濁点・半濁点結合含む）→全角カナ
    s = s.replace(/([ｳｶ-ﾄﾊ-ﾎﾜｦ][ﾞﾟ]?|[ｱ-ﾝｧ-ｮｯｰ])/g, m => FULL_KANA_MAP[m] || m);
    // ひらがな→全角カナ
    s = s.replace(/[\u3041-\u3096]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60));
    return s;
  }

  function toHiragana(str) {
    const fullKana = toFullWidthKatakana(str);
    return fullKana.replace(/[\u30A1-\u30F6]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  }

  function toHalfWidthKatakana(str) {
    const fullKana = toFullWidthKatakana(str);
    return fullKana.replace(/[\u30A1-\u30FAー　]/g, ch => HALF_KANA_MAP[ch] || ch);
  }

  function digitsOnly(str) {
    return toHalfWidthAscii(str).replace(/\D/g, '');
  }

  function splitPhone(rawTel) {
    const normalized = toHalfWidthAscii(rawTel).trim();
    // すでにハイフンで3分割されて入力されていればそれを尊重（0422-12-3456などに対応）
    const hyphenParts = normalized.split('-').map(p => p.replace(/\D/g, '')).filter(Boolean);
    if (hyphenParts.length === 3) {
      return hyphenParts;
    }
    const digits = digitsOnly(normalized);
    if (!digits) return ['', '', ''];
    if (digits.length === 11) {
      return [digits.slice(0, 3), digits.slice(3, 7), digits.slice(7, 11)];
    }
    if (digits.length === 10) {
      if (/^(03|06)/.test(digits)) {
        return [digits.slice(0, 2), digits.slice(2, 6), digits.slice(6, 10)];
      }
      if (/^(0120|0800)/.test(digits)) {
        return [digits.slice(0, 4), digits.slice(4, 7), digits.slice(7, 10)];
      }
      return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 10)];
    }
    return [digits, '', ''];
  }

  function formatPhoneSingle(rawTel, hintText, maxLength, siteProfile) {
    const digits = digitsOnly(rawTel);
    if (!digits) return '';
    const parts = splitPhone(rawTel);
    const hyphenated = parts.filter(Boolean).join('-');
    const hint = String(hintText || '');

    if (/ハイフンなし|ハイフン不要|ハイフンを除|数字のみ|半角数字のみ/.test(hint)) {
      return digits;
    }
    if (/ハイフンあり|ハイフンを含|ハイフン付|ハイフン入/.test(hint) || /\d{2,4}-\d{2,4}-\d{3,4}/.test(hint)) {
      if (maxLength && maxLength > 0 && maxLength < hyphenated.length) {
        return digits;
      }
      return hyphenated;
    }
    if (maxLength && maxLength > 0 && maxLength <= 11) {
      return digits;
    }
    return siteProfile && siteProfile.preferNoHyphenTel ? digits : hyphenated;
  }

  function splitPostal(rawPostal) {
    const digits = digitsOnly(rawPostal);
    if (!digits) return ['', ''];
    return [digits.slice(0, 3), digits.slice(3, 7)];
  }

  function formatPostalSingle(rawPostal, hintText, maxLength, siteProfile) {
    const digits = digitsOnly(rawPostal);
    if (!digits) return '';
    const [p1, p2] = splitPostal(digits);
    const hyphenated = p2 ? `${p1}-${p2}` : p1;
    const hint = String(hintText || '');

    if (/ハイフンなし|ハイフン不要|数字のみ/.test(hint)) {
      return digits;
    }
    if (/ハイフンあり|ハイフンを含|ハイフン付/.test(hint) || /\d{3}-\d{4}/.test(hint)) {
      if (maxLength && maxLength > 0 && maxLength < hyphenated.length) {
        return digits;
      }
      return hyphenated;
    }
    if (maxLength && maxLength > 0 && maxLength <= 7) {
      return digits;
    }
    return siteProfile && siteProfile.preferNoHyphenPostal ? digits : hyphenated;
  }

  function formatKana(rawKana, hintText) {
    const s = String(rawKana || '').trim();
    if (!s) return '';
    const hint = String(hintText || '');
    if (/半角カナ|半角カタカナ|ﾊﾝｶｸ/.test(hint)) {
      return toHalfWidthKatakana(s);
    }
    if (/ひらがな|平仮名/.test(hint) || (/ふりがな/.test(hint) && !/カタカナ|カナ/.test(hint) && /[ぁ-ん]{2,}/.test(hint))) {
      return toHiragana(s);
    }
    return toFullWidthKatakana(s);
  }

  function formatAddressText(rawText, hintText) {
    const s = String(rawText || '').trim();
    if (!s) return '';
    const hint = String(hintText || '');
    if (store.settings.autoFullWidthAddress && /全角|半角不可|半角文字はご利用いただけません/.test(hint)) {
      return toFullWidthAscii(s);
    }
    return s;
  }

  // =========================================================================
  // 4. DOM・ラベル解析・フィールド自動判定エンジン
  // =========================================================================
  function isElementOrAncestorsHidden(el, skipSelfStyle) {
    let cur = skipSelfStyle ? el.parentElement : el;
    while (cur && cur.nodeType === 1) {
      if (cur.hidden) return true;
      const style = window.getComputedStyle ? window.getComputedStyle(cur) : null;
      if (style) {
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return true;
        }
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function findExplicitLabelFor(el) {
    if (!el || !el.id) return null;
    try {
      const safeId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/(["\\])/g, '\\$1');
      const scope = el.ownerDocument || document;
      return scope.querySelector(`label[for="${safeId}"]`);
    } catch (_) {
      return null;
    }
  }

  function isVisibleElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.readOnly) return false;
    const isRadio = el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'radio';
    if (isRadio) {
      // 親コンテナ（非表示タブ等）が隠れていれば除外
      if (isElementOrAncestorsHidden(el, true)) return false;
      // チケットぴあ等のカスタムラジオ（本体は opacity:0 / display:none で <label> を表示）はラベル可視なら対象に含める
      if (!isElementOrAncestorsHidden(el, false)) return true;
      const explicitLbl = findExplicitLabelFor(el);
      if (explicitLbl && !isElementOrAncestorsHidden(explicitLbl, false)) return true;
      const wrapLbl = el.closest && el.closest('label');
      if (wrapLbl && !isElementOrAncestorsHidden(wrapLbl, false)) return true;
      return false;
    }
    if (isElementOrAncestorsHidden(el, false)) return false;
    if (typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      const hasLayoutEngine = document.documentElement && document.documentElement.clientWidth > 0;
      if (hasLayoutEngine && rect.width === 0 && rect.height === 0) {
        return false;
      }
    }
    return true;
  }

  function cleanText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
  }

  function cleanLabelBadges(text) {
    return cleanText(
      String(text || '')
        .replace(/(?:^|\s)[（(\[]?(?:必須|任意|※必須|※任意)[）)\]]?(?=\s|$)/g, ' ')
        .replace(/\s*\*+\s*$/g, '')
    );
  }

  function extractSemanticClasses(el) {
    const cls = typeof el.className === 'string' ? el.className : '';
    if (!cls) return '';
    const tokens = cls.split(/\s+/).filter(t => {
      if (/^js[-_]/i.test(t) || /autokana/i.test(t)) return false;
      return /(?:last|first|fast|sur|family|given|kana|tel|phone|mail|zip|postal|pref|addr|birth|gender|sex|buyer|companion|member)/i.test(t);
    });
    return tokens.join(' ');
  }

  function extractElementTextWithoutControls(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll('input, select, textarea, button, script, style').forEach(n => n.remove());
    return cleanText(clone.textContent || '');
  }

  function getOwnLabelText(el) {
    const parts = [];
    if (el.getAttribute('aria-label')) {
      parts.push(el.getAttribute('aria-label'));
    }
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      labelledBy.split(/\s+/).forEach(id => {
        const ref = document.getElementById(id);
        if (ref) parts.push(extractElementTextWithoutControls(ref));
      });
    }
    if (el.id) {
      try {
        const safeId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/(["\\])/g, '\\$1');
        const explicitLabels = document.querySelectorAll(`label[for="${safeId}"]`);
        explicitLabels.forEach(lbl => parts.push(extractElementTextWithoutControls(lbl)));
      } catch (_) {
        // ignore
      }
    }
    // 親の<label>（中に入力欄が1つだけのとき、またはラジオボタンのとき）
    const wrappingLabel = el.closest && el.closest('label');
    if (wrappingLabel) {
      const innerControls = wrappingLabel.querySelectorAll('input:not([type="hidden"]), select, textarea');
      if (innerControls.length <= 1) {
        parts.push(extractElementTextWithoutControls(wrappingLabel));
      }
    }
    // 直前の短いテキストノードや<span>/<label>（例: <span>姓</span><input>）
    let prev = el.previousSibling;
    let steps = 0;
    while (prev && steps < 3) {
      if (prev.nodeType === 3) {
        const t = cleanText(prev.textContent);
        if (t && t.length <= 24 && !/^[-‐－ー・/@＠:：()（）]+$/.test(t)) {
          parts.push(t);
          break;
        }
      } else if (prev.nodeType === 1) {
        const tag = prev.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BR') break;
        if (tag === 'LABEL' || tag === 'SPAN' || tag === 'SMALL' || tag === 'STRONG' || tag === 'EM' || tag === 'P') {
          if (!prev.querySelector('input, select, textarea')) {
            const t = cleanText(prev.textContent);
            if (t && t.length <= 36) {
              parts.push(t);
              break;
            }
          }
        }
      }
      prev = prev.previousSibling;
      steps++;
    }
    // ラジオボタン・チェックボックスは直後のラベル/テキストノードも確認（例: <input type="radio"> 男性）
    if (el.tagName === 'INPUT' && ['radio', 'checkbox'].includes((el.type || '').toLowerCase())) {
      let next = el.nextSibling;
      let nextSteps = 0;
      while (next && nextSteps < 3) {
        if (next.nodeType === 3) {
          const t = cleanText(next.textContent);
          if (t && t.length <= 24) {
            parts.push(t);
            break;
          }
        } else if (next.nodeType === 1) {
          const tag = next.tagName;
          if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BR') break;
          if (!next.querySelector('input, select, textarea')) {
            const t = cleanText(next.textContent);
            if (t && t.length <= 36) {
              parts.push(t);
              break;
            }
          }
        }
        next = next.nextSibling;
        nextSteps++;
      }
    }
    return cleanText(parts.join(' '));
  }

  function getGroupContainerAndLabel(el) {
    // 1) テーブル構造: <tr><th>お名前</th><td><input>...</td></tr>
    const td = el.closest && el.closest('td');
    if (td && td.parentElement && td.parentElement.tagName === 'TR') {
      const tr = td.parentElement;
      const cells = Array.from(tr.children);
      const tdIdx = cells.indexOf(td);
      let labelText = '';
      for (let i = tdIdx - 1; i >= 0; i--) {
        if (cells[i].tagName === 'TH') {
          labelText = extractElementTextWithoutControls(cells[i]);
          break;
        }
      }
      if (!labelText) {
        const anyTh = tr.querySelector('th');
        if (anyTh) labelText = extractElementTextWithoutControls(anyTh);
      }
      // td内の注記（例：「※全角カナで入力してください」）も拾う
      const tdNote = extractElementTextWithoutControls(td);
      return {
        container: td,
        groupLabel: cleanText(labelText),
        groupNote: tdNote.length <= 140 ? tdNote : '',
      };
    }

    // 2) 定義リスト構造: <dl><dt>電話番号</dt><dd><input>...</dd></dl>
    const dd = el.closest && el.closest('dd');
    if (dd) {
      let sib = dd.previousElementSibling;
      while (sib && sib.tagName !== 'DT') {
        sib = sib.previousElementSibling;
      }
      const labelText = sib ? extractElementTextWithoutControls(sib) : '';
      const ddNote = extractElementTextWithoutControls(dd);
      return {
        container: dd,
        groupLabel: cleanText(labelText),
        groupNote: ddNote.length <= 140 ? ddNote : '',
      };
    }

    // 3) 一般的なフォーム行・グループ構造（div / li / fieldset、および2カラムdivレイアウト）
    let curr = el.parentElement;
    for (let depth = 0; depth < 5 && curr && curr !== document.body && !['FORM', 'MAIN'].includes(curr.tagName); depth++) {
      const controlsInBox = Array.from(curr.querySelectorAll('input:not([type="hidden"]), select, textarea'));
      // 同名ラジオグループは1項目としてカウントする
      const seenR = new Set();
      let logicalCount = 0;
      for (const c of controlsInBox) {
        if (c.tagName === 'INPUT' && (c.type || '').toLowerCase() === 'radio') {
          const rk = c.name || c.id;
          if (!seenR.has(rk)) {
            seenR.add(rk);
            logicalCount++;
          }
        } else {
          logicalCount++;
        }
      }

      if (logicalCount <= 4) {
        // 3a) 直下にラベル要素がある場合
        const labelEl = curr.querySelector(
          ':scope > label, :scope > .label, :scope > .form-label, :scope > .title, :scope > .heading, :scope > legend, :scope > p, :scope > h3, :scope > h4, :scope > h5, :scope > div[class*="label"], :scope > div[class*="title"]'
        );
        if (labelEl && !labelEl.contains(el) && !labelEl.querySelector('input:not([type="hidden"]), select, textarea')) {
          const text = cleanLabelBadges(extractElementTextWithoutControls(labelEl));
          if (text && text.length <= 100) {
            const boxNote = extractElementTextWithoutControls(curr);
            return {
              container: curr,
              groupLabel: text,
              groupNote: boxNote.length <= 160 ? boxNote : '',
            };
          }
        }

        // 3b) 2カラムdivレイアウト（チケットぴあ .column2--registerForm 等：左/上ブロックが見出し、右/下ブロックに入力欄）
        const children = Array.from(curr.children);
        const branchIdx = children.findIndex(ch => ch === el || ch.contains(el));
        if (branchIdx > 0) {
          for (let i = branchIdx - 1; i >= 0; i--) {
            const sib = children[i];
            if (!sib.querySelector('input:not([type="hidden"]), select, textarea')) {
              const text = cleanLabelBadges(extractElementTextWithoutControls(sib));
              if (text && text.length <= 80) {
                const boxNote = extractElementTextWithoutControls(children[branchIdx]);
                return {
                  container: curr,
                  groupLabel: text,
                  groupNote: boxNote.length <= 160 ? boxNote : '',
                };
              }
            }
          }
        }
      }
      curr = curr.parentElement;
    }

    return {
      container: el.parentElement || document.body,
      groupLabel: '',
      groupNote: '',
    };
  }

  function getSectionHints(el) {
    const hints = [];
    let curr = el.parentElement;
    for (let depth = 0; depth < 7 && curr && curr !== document.body; depth++) {
      // fieldset の legend（最も強いセクション見出し）
      if (curr.tagName === 'FIELDSET') {
        const legend = curr.querySelector(':scope > legend');
        if (legend) hints.push(cleanText(legend.textContent));
      }
      // セクション見出し
      const heading = curr.querySelector(
        ':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > .section-title, :scope > .block-title, :scope > .form-section-title, :scope > .title, :scope > header'
      );
      if (heading && !heading.contains(el)) {
        const t = cleanText(heading.textContent);
        if (t && t.length <= 80) hints.push(t);
      }
      // 直前の兄要素が見出しだった場合
      let prev = curr.previousElementSibling;
      if (prev && /^H[1-6]$/.test(prev.tagName)) {
        const t = cleanText(prev.textContent);
        if (t && t.length <= 80) hints.push(t);
      }
      // セクションID・クラス名の手がかり
      const clsId = cleanText(`${curr.id || ''} ${typeof curr.className === 'string' ? curr.className : ''}`);
      if (/companion|attendee|guest|visitor|applicant|buyer|doukousha|moushikomi/i.test(clsId)) {
        hints.push(clsId);
      }
      curr = curr.parentElement;
    }
    return hints.filter(Boolean);
  }

  // セキュリティ・誤爆防止のための除外判定
  const EXCLUDE_REGEX = /password|passwd|pwd|パスワード|暗証番号|カード番号|クレジットカード|credit.?card|card.?no|card.?num|cvv|cvc|csc|セキュリティコード|security.?code|有効期限|expir|3d.?secure|captcha|recaptcha|turnstile|画像認証|認証コード|確認コード|ワンタイム|otp|totp|検索|search|keyword|キーワード|フリーワード|公演名|アーティスト名|イベント名|枚数|quantity|coupon|クーポン|プロモ|promo|シリアル|serial/i;

  function findExtraRuleMatch(el, siteProfile) {
    if (!siteProfile || !Array.isArray(siteProfile.extraRules)) return null;
    for (const rule of siteProfile.extraRules) {
      if (rule.selector && el.matches && el.matches(rule.selector)) {
        return rule;
      }
    }
    return null;
  }

  function isExcludedControl(el, meta, siteProfile) {
    const tag = el.tagName;
    const type = (el.type || '').toLowerCase();
    // サイト別ルールで明示許可された照会用パスワード（例: va.pia.jp の gnrl_cstmr_passwd）は除外しない
    const extraRule = findExtraRuleMatch(el, siteProfile);
    if (extraRule && extraRule.allowPasswordInput) {
      return false;
    }
    // checkbox（利用規約同意・メルマガ等）や通常のログインパスワードは安全のため自動入力対象外
    if (tag === 'INPUT' && ['hidden', 'password', 'file', 'submit', 'button', 'image', 'reset', 'search', 'checkbox'].includes(type)) {
      return true;
    }
    if (el.closest && el.closest('[role="search"], nav')) {
      return true;
    }
    const combined = `${meta.name} ${meta.id} ${meta.placeholder} ${meta.ownLabel} ${meta.groupLabel}`;
    if (EXCLUDE_REGEX.test(combined)) {
      return true;
    }
    // クレジットカード名義人欄は自動入力から除外
    if (/カード名義|card.?holder|holder.?name/i.test(combined)) {
      return true;
    }
    return false;
  }

  function isPureLoginForm(formEl) {
    if (!formEl) return false;
    const hasPassword = Boolean(formEl.querySelector('input[type="password"]'));
    if (!hasPassword) return false;
    const textLike = Array.from(formEl.querySelectorAll('input:not([type="hidden"]):not([type="password"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"])'))
      .filter(isVisibleElement);
    // パスワード欄があり、その他の入力欄が1つ以下（ID/メールのみ）ならログイン画面とみなす
    return textLike.length <= 1;
  }

  function isPrefectureSelect(el) {
    if (el.tagName !== 'SELECT') return false;
    const texts = Array.from(el.options).map(o => cleanText(o.textContent));
    let hits = 0;
    ['北海道', '東京都', '大阪府', '福岡県', '沖縄県'].forEach(pref => {
      if (texts.some(t => t.includes(pref))) hits++;
    });
    return hits >= 4;
  }

  function parseRoleFromSingleHint(text) {
    if (!text) return null;
    const hasApplicantWord = /(?:申込者|購入者|代表者|ご本人|お客様|applicant|buyer|purchaser|moushikomi|(?:来場者|参加者)[^\d０-９]{0,3}[1１](?!\d)|[1１]人目)/i.test(text);
    const compMatch = text.match(/(?:同行者|同伴者|お連れ様|companion|doukousha|guest|attendee|visitor)[^\d０-９]{0,4}([1-9１-９])?/i);
    const visitorNumMatch = text.match(/(?:来場者|参加者)[^\d０-９]{0,4}([2-9２-９])/);
    const nthPersonMatch = text.match(/([2-9２-９])人目/);

    let isCompanion = false;
    let compNum = 1;
    if (compMatch) {
      const rawNum = compMatch[1] ? toHalfWidthAscii(compMatch[1]) : '1';
      if (/attendee|visitor/i.test(compMatch[0]) && rawNum === '1') {
        return { role: 'applicant', roleKey: 'applicant', roleLabel: '申込者' };
      }
      isCompanion = true;
      compNum = /attendee|visitor/i.test(compMatch[0]) ? Math.max(1, parseInt(rawNum, 10) - 1) : parseInt(rawNum, 10);
    } else if (visitorNumMatch) {
      isCompanion = true;
      compNum = parseInt(toHalfWidthAscii(visitorNumMatch[1]), 10) - 1;
    } else if (nthPersonMatch) {
      isCompanion = true;
      compNum = parseInt(toHalfWidthAscii(nthPersonMatch[1]), 10) - 1;
    }

    // 「申込者・同行者情報入力」のように両方含むページタイトルは曖昧なのでスキップ
    if (hasApplicantWord && isCompanion) return null;
    if (isCompanion) return { role: 'companion', roleKey: `companion_${compNum}`, roleLabel: `同行者${compNum}` };
    if (hasApplicantWord) return { role: 'applicant', roleKey: 'applicant', roleLabel: '申込者' };
    return null;
  }

  function detectRoleKey(sectionHints, groupLabel, nameId) {
    // 内側（具体的）から外側（ページ見出し）の順で判定する
    const candidates = [nameId, groupLabel, ...(Array.isArray(sectionHints) ? sectionHints : [sectionHints])];
    for (const c of candidates) {
      const parsed = parseRoleFromSingleHint(c);
      if (parsed) return parsed;
    }
    return { role: 'applicant', roleKey: 'applicant', roleLabel: '申込者' };
  }

  function classifySingleControl(el, meta, groupSiblings, siteProfile) {
    const hintSig = `${meta.placeholder} ${meta.ownLabel} ${meta.groupLabel} ${meta.groupNote}`;
    // 0. サイト別カスタムルール
    const extraRule = findExtraRuleMatch(el, siteProfile);
    if (extraRule) {
      return {
        fieldType: extraRule.fieldType,
        forceFullWidth: Boolean(extraRule.forceFullWidth),
        confidence: 100,
        hintSig,
      };
    }

    const ac = (el.getAttribute('autocomplete') || '').toLowerCase().trim();
    const type = (el.type || '').toLowerCase();
    const semCls = extractSemanticClasses(el);
    const ownSig = `${meta.name} ${meta.id} ${semCls} ${meta.placeholder} ${meta.ownLabel}`;
    const groupSig = `${meta.groupLabel}`;
    const allSig = `${ownSig} ${groupSig}`;

    // ラジオボタンは「性別」のみを対象とし、メール配信設定等の別項目へ誤爆させない
    if (el.tagName === 'INPUT' && type === 'radio') {
      if (/性別|gender|sex/i.test(allSig)) {
        return { fieldType: 'gender', confidence: 94, hintSig };
      }
      return null;
    }

    // 0.5 ユーザー定義カスタム項目キーワード一致（明示登録を汎用推定より優先）
    const activeProfile = getActiveProfile();
    if (activeProfile && Array.isArray(activeProfile.customFields)) {
      for (let i = 0; i < activeProfile.customFields.length; i++) {
        const cf = activeProfile.customFields[i];
        const kw = String(cf.key || '').trim();
        if (kw && kw.length >= 2 && allSig.toLowerCase().includes(kw.toLowerCase())) {
          return { fieldType: `custom:${kw}`, customKey: kw, confidence: 97, hintSig };
        }
      }
    }

    // 同グループ内の同じ種類の入力欄一覧（分割フィールド判定用）
    const textSiblings = groupSiblings.filter(s =>
      s.tagName === 'INPUT' && ['text', 'tel', 'email', 'number', ''].includes((s.type || '').toLowerCase())
    );
    const sibIndex = textSiblings.indexOf(el);
    const sibCount = textSiblings.length;

    const isKana = /カナ|かな|ﾌﾘｶﾞﾅ|フリガナ|ふりがな|ﾖﾐｶﾞﾅ|ヨミガナ|よみがな|kana|furigana|ruby|yomi|lastkn|firstkn|fastkn|(?:^|[_-])(?:lkn|fkn)\b|(?:^|[\s(（・/])(?:セイ|メイ)(?:$|[\s)）])/i.test(allSig);
    const isRomaji = /ローマ字|ﾛｰﾏ字|英字|アルファベット|romaji|roman|alphabet|english.?name/i.test(allSig);

    // 1. 都道府県セレクトはラベル無しでも選択肢から確実判定
    if (isPrefectureSelect(el)) {
      return { fieldType: 'prefecture', confidence: 98, hintSig };
    }

    // 2. HTML5 autocomplete 属性
    if (ac && ac !== 'off' && ac !== 'on') {
      if (ac.includes('email')) return { fieldType: 'email', confidence: 96, hintSig };
      if (ac.includes('tel-national') || ac === 'tel') return { fieldType: 'tel', confidence: 95, hintSig };
      if (ac.includes('postal-code')) return { fieldType: 'postalCode', confidence: 96, hintSig };
      if (ac.includes('address-level1')) return { fieldType: 'prefecture', confidence: 96, hintSig };
      if (ac.includes('address-level2')) return { fieldType: 'city', confidence: 92, hintSig };
      if (ac.includes('address-line1') || ac.includes('street-address')) return { fieldType: 'address1', confidence: 90, hintSig };
      if (ac.includes('address-line2')) return { fieldType: 'building', confidence: 90, hintSig };
      if (ac === 'bday') return { fieldType: 'birthDate', confidence: 95, hintSig };
      if (ac === 'bday-year') return { fieldType: 'birthYear', confidence: 95, hintSig };
      if (ac === 'bday-month') return { fieldType: 'birthMonth', confidence: 95, hintSig };
      if (ac === 'bday-day') return { fieldType: 'birthDay', confidence: 95, hintSig };
      if (ac === 'sex') return { fieldType: 'gender', confidence: 95, hintSig };
      if (!isKana && !isRomaji) {
        if (ac.includes('family-name')) return { fieldType: 'lastName', confidence: 95, hintSig };
        if (ac.includes('given-name')) return { fieldType: 'firstName', confidence: 95, hintSig };
        if (ac === 'name') return { fieldType: 'fullName', confidence: 90, hintSig };
      }
    }

    // 3. メールアドレス
    if (type === 'email' || /メール|ﾒｰﾙ|e-?mail|mail.?addr|ml.?addr|mail_?confirm|mail_?cnfm|mail\d*$/i.test(allSig)) {
      // @ で2分割されたメール欄を検知
      if (sibCount === 2 && /[@＠]/.test(meta.groupNote || '')) {
        return { fieldType: sibIndex === 0 ? 'emailLocal' : 'emailDomain', confidence: 92, hintSig };
      }
      return { fieldType: 'email', confidence: 94, hintSig };
    }

    // 4. 電話番号（下4桁・3分割・単一）
    if (type === 'tel' || /電話|でんわ|携帯|連絡先|tel|phone|mobile/i.test(allSig)) {
      if (/下[4４]桁|last.?4/i.test(allSig)) {
        return { fieldType: 'telLast4', confidence: 95, hintSig };
      }
      if (sibCount === 3) {
        return { fieldType: ['telPart1', 'telPart2', 'telPart3'][sibIndex], confidence: 93, hintSig };
      }
      // name="tel1", "telno1", "phone1" パターン
      const telPartMatch = `${meta.name} ${meta.id}`.match(/(?:telno|tel|phone)[_-]?([123])\b/i);
      if (telPartMatch && el.maxLength > 0 && el.maxLength <= 5) {
        return { fieldType: ['telPart1', 'telPart2', 'telPart3'][parseInt(telPartMatch[1], 10) - 1], confidence: 90, hintSig };
      }
      return { fieldType: 'tel', confidence: 92, hintSig };
    }

    // 5. 郵便番号（2分割・単一）
    if (/郵便|〒|zip|postal|post.?code|yubin/i.test(allSig)) {
      if (sibCount === 2) {
        return { fieldType: sibIndex === 0 ? 'postalPart1' : 'postalPart2', confidence: 94, hintSig };
      }
      const zipPartMatch = `${meta.name} ${meta.id}`.match(/(?:zip|postal|yubin)[_-]?([12])\b/i);
      if (zipPartMatch && el.maxLength > 0 && el.maxLength <= 4) {
        return { fieldType: zipPartMatch[1] === '1' ? 'postalPart1' : 'postalPart2', confidence: 92, hintSig };
      }
      return { fieldType: 'postalCode', confidence: 94, hintSig };
    }

    // 6. 生年月日（年・月・日・日付）
    if (/生年月日|誕生日|birth|bday|dob/i.test(allSig)) {
      if (type === 'date') return { fieldType: 'birthDate', confidence: 96, hintSig };
      if (/year|yyyy|年|birth_?y\b|bday_?y/i.test(ownSig) || (el.tagName === 'SELECT' && looksLikeYearSelect(el))) {
        return { fieldType: 'birthYear', confidence: 92, hintSig };
      }
      if (/month|mm|月|birth_?m\b|bday_?m/i.test(ownSig) || (el.tagName === 'SELECT' && looksLikeMonthSelect(el))) {
        return { fieldType: 'birthMonth', confidence: 92, hintSig };
      }
      if (/day|dd|日|birth_?d\b|bday_?d/i.test(ownSig) || (el.tagName === 'SELECT' && looksLikeDaySelect(el))) {
        return { fieldType: 'birthDay', confidence: 92, hintSig };
      }
      // テキスト3分割（YYYY / MM / DD）
      if (sibCount === 3) {
        return { fieldType: ['birthYear', 'birthMonth', 'birthDay'][sibIndex], confidence: 88, hintSig };
      }
      return { fieldType: 'birthDate', confidence: 85, hintSig };
    }

    // 7. 性別（ラジオボタン・セレクト）
    if (/性別|gender|sex/i.test(allSig) && (type === 'radio' || el.tagName === 'SELECT')) {
      return { fieldType: 'gender', confidence: 92, hintSig };
    }

    // 8. 住所系（詳細な項目から先に判定）
    if (/都道府県|pref|prefecture/i.test(allSig)) {
      return { fieldType: 'prefecture', confidence: 92, hintSig };
    }
    if (/建物|マンション|アパート|部屋|号室|ビル|building|apt|room|addr(?:ess)?[_-]?3|addr(?:ess)?[_-]?4|address.?line.?2/i.test(allSig)) {
      return { fieldType: 'building', confidence: 90, hintSig };
    }
    if (/番地|丁目|以降|street|banchi|addr(?:ess)?[_-]?2|address.?line.?1/i.test(allSig)) {
      return { fieldType: 'address1', confidence: 88, hintSig };
    }
    if (/市区町村|市町村|区市町村|city|municipality|addr(?:ess)?[_-]?1/i.test(allSig)) {
      return { fieldType: 'city', confidence: 90, hintSig };
    }
    if (/住所|ご住所|お届け先|address/i.test(allSig) && !/メール|mail/i.test(allSig)) {
      return { fieldType: 'fullAddress', confidence: 82, hintSig };
    }

    // 9. フリガナ（漢字の氏名より先に必ず判定！）
    if (isKana) {
      const kanaLastRe = /(姓|セイ|せい|苗字|名字|\bsei\b|[_-]sei|sei[_-]|surname|family|last(?:_?name|kn|kana)?|lname|(?:^|[_-])lkn\b|kana[_-]?1|ヤマダ|やまだ|スズキ|サトウ)/i;
      const kanaFirstRe = /(メイ|めい|\bmei\b|[_-]mei|mei[_-]|given|first(?:_?name|kn|kana)?|fastkn|fname|(?:^|[_-])fkn\b|kana[_-]?2|タロウ|ハナコ|たろう|はなこ)/i;
      const kanaFirstKanjiRe = /(?:^|[\s(（・/])名(?:$|[\s)）])/;
      const ownLast = kanaLastRe.test(ownSig);
      const ownFirst = kanaFirstRe.test(ownSig) || kanaFirstKanjiRe.test(ownSig);
      if (ownLast && !ownFirst) {
        return { fieldType: 'lastNameKana', confidence: 94, hintSig };
      }
      if (ownFirst && !ownLast) {
        return { fieldType: 'firstNameKana', confidence: 94, hintSig };
      }
      if (sibCount === 2) {
        return { fieldType: sibIndex === 0 ? 'lastNameKana' : 'firstNameKana', confidence: 90, hintSig };
      }
      // 1行に1項目（例: <th>フリガナ（セイ）</th><td><input name="q3"></td>、またはぴあの「セイ」「メイ」行）
      if (sibCount === 1) {
        const gLast = kanaLastRe.test(groupSig);
        const gFirst = kanaFirstRe.test(groupSig) || kanaFirstKanjiRe.test(groupSig);
        if (gLast && !gFirst) return { fieldType: 'lastNameKana', confidence: 92, hintSig };
        if (gFirst && !gLast) return { fieldType: 'firstNameKana', confidence: 92, hintSig };
      }
      return { fieldType: 'fullNameKana', confidence: 88, hintSig };
    }

    // 10. ローマ字氏名
    if (isRomaji && /氏名|名前|name|姓|名|surname|family|given|last|first/i.test(allSig)) {
      const romLastRe = /(姓|surname|family|last|lname|sei|yamada|tanaka)/i;
      const romFirstRe = /(given|first|fname|mei|taro|hanako)/i;
      const romFirstKanjiRe = /(?:^|[\s(（・/])名(?:$|[\s)）])/;
      const ownLast = romLastRe.test(ownSig);
      const ownFirst = romFirstRe.test(ownSig) || romFirstKanjiRe.test(ownSig);
      if (ownLast && !ownFirst) {
        return { fieldType: 'lastNameRomaji', confidence: 90, hintSig };
      }
      if (ownFirst && !ownLast) {
        return { fieldType: 'firstNameRomaji', confidence: 90, hintSig };
      }
      if (sibCount === 2) {
        return { fieldType: sibIndex === 0 ? 'lastNameRomaji' : 'firstNameRomaji', confidence: 86, hintSig };
      }
      if (sibCount === 1) {
        const gLast = romLastRe.test(groupSig);
        const gFirst = romFirstRe.test(groupSig) || romFirstKanjiRe.test(groupSig);
        if (gLast && !gFirst) return { fieldType: 'lastNameRomaji', confidence: 88, hintSig };
        if (gFirst && !gLast) return { fieldType: 'firstNameRomaji', confidence: 88, hintSig };
      }
      return { fieldType: 'fullNameRomaji', confidence: 84, hintSig };
    }

    // 11. 氏名（漢字）
    const isNonPersonName = /会社名|法人名|団体名|学校名|建物名|マンション名|都道府県名|市区町村名|ユーザー名|ユーザ名|ログイン名|ニックネーム|ハンドル|推し|お目当て|好き|応援|出演|メンバー名|チーム名|グループ名|曲名|作品名|店舗名|最寄|駅名|備考|メッセージ|感想|要望|自由記述/i.test(allSig);
    const hasNameTrigger =
      /氏名|お名前|名前|ご氏名|申込者名|購入者名|来場者名|同行者名|受取人|宛名|姓|苗字|名字|surname|family.?n(?:a)?m|given.?n(?:a)?m|last.?n(?:a)?m|first.?n(?:a)?m|fast.?n(?:a)?m|full.?name|\b(?:sei|mei|kanji|name)\b|(?:^|[_-])(sei|mei|name|lnm|fnm)([_-]|\d|$)/i.test(allSig) ||
      /(?:^|[\s(（・/])名(?:$|[\s)）])/.test(allSig);
    if (!isNonPersonName && hasNameTrigger) {
      const nameLastRe = /(姓|苗字|名字|\bsei\b|[_-]sei|sei[_-]|surname|family|last.?n(?:a)?m|lname|(?:^|[_-])lnm\b|name[_-]?1|kanji[_-]?1|山田|鈴木|佐藤|田中)/i;
      const nameFirstRe = /(\bmei\b|[_-]mei|mei[_-]|given|first.?n(?:a)?m|fast.?n(?:a)?m|fname|(?:^|[_-])fnm\b|name[_-]?2|kanji[_-]?2|太郎|花子)/i;
      const nameFirstKanjiRe = /(?:^|[\s(（・/])名(?:$|[\s)）])/;
      const ownLast = nameLastRe.test(ownSig);
      const ownFirst = nameFirstRe.test(ownSig) || nameFirstKanjiRe.test(ownSig);
      if (ownLast && !ownFirst) {
        return { fieldType: 'lastName', confidence: 93, hintSig };
      }
      if (ownFirst && !ownLast) {
        return { fieldType: 'firstName', confidence: 93, hintSig };
      }
      if (sibCount === 2) {
        return { fieldType: sibIndex === 0 ? 'lastName' : 'firstName', confidence: 89, hintSig };
      }
      if (sibCount === 1) {
        const gLast = nameLastRe.test(groupSig);
        const gFirst = nameFirstRe.test(groupSig) || nameFirstKanjiRe.test(groupSig);
        if (gLast && !gFirst) return { fieldType: 'lastName', confidence: 91, hintSig };
        if (gFirst && !gLast) return { fieldType: 'firstName', confidence: 91, hintSig };
      }
      return { fieldType: 'fullName', confidence: 85, hintSig };
    }

    // 12. ファンクラブ会員番号・会員ID
    if (/ファンクラブ|FC会員|会員番号|メンバーズID|member.?no|member.?id|fc.?id|fc.?no/i.test(allSig) && !/ぴあ会員ID|ログインID/i.test(allSig)) {
      return { fieldType: 'memberId', confidence: 88, hintSig };
    }

    return null;
  }

  function looksLikeYearSelect(el) {
    const vals = Array.from(el.options).map(o => digitsOnly(o.value || o.textContent));
    return vals.includes('1990') && vals.includes('2000');
  }

  function looksLikeMonthSelect(el) {
    const len = el.options.length;
    if (len < 12 || len > 14) return false;
    const vals = Array.from(el.options).map(o => parseInt(digitsOnly(o.value || o.textContent), 10));
    return vals.includes(1) && vals.includes(12) && !vals.includes(13);
  }

  function looksLikeDaySelect(el) {
    const len = el.options.length;
    if (len < 28 || len > 33) return false;
    const vals = Array.from(el.options).map(o => parseInt(digitsOnly(o.value || o.textContent), 10));
    return vals.includes(1) && vals.includes(28) && vals.includes(31);
  }

  function scanPageFields(rootDoc) {
    const doc = rootDoc || document;
    const siteProfile = getSiteProfile();
    const rawControls = Array.from(doc.querySelectorAll('input, select, textarea')).filter(el => {
      // 自分のUIパネル内の入力欄は絶対にスキャン対象に含めない
      if (el.closest && el.closest('#tpa-root')) return false;
      return isVisibleElement(el);
    });

    // グループコンテナ単位で兄弟入力欄をまとめる
    const metaMap = new Map();
    const containerGroups = new Map();

    for (const el of rawControls) {
      const ownLabel = getOwnLabelText(el);
      const { container, groupLabel, groupNote } = getGroupContainerAndLabel(el);
      const sectionHints = getSectionHints(el);
      const meta = {
        el,
        name: el.name || '',
        id: el.id || '',
        placeholder: el.placeholder || '',
        ownLabel,
        groupLabel,
        groupNote,
        sectionHints,
        container,
        form: el.form || (el.closest ? el.closest('form') : null),
      };
      metaMap.set(el, meta);
      if (!containerGroups.has(container)) {
        containerGroups.set(container, []);
      }
      containerGroups.get(container).push(el);
    }

    const detected = [];
    const seenRadioGroups = new Set();

    for (const el of rawControls) {
      const meta = metaMap.get(el);
      if (isExcludedControl(el, meta, siteProfile)) continue;

      // ラジオボタンは同名グループを1項目に集約
      if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'radio') {
        const radioKey = `${meta.form ? 'f' : 'd'}::${el.name || el.id}`;
        if (seenRadioGroups.has(radioKey)) continue;
        seenRadioGroups.add(radioKey);
      }

      const siblings = containerGroups.get(meta.container) || [el];
      const match = classifySingleControl(el, meta, siblings, siteProfile);
      if (!match) continue;

      const roleInfo = detectRoleKey(meta.sectionHints, meta.groupLabel, `${meta.name} ${meta.id}`);
      detected.push({
        el,
        meta,
        fieldType: match.fieldType,
        forceFullWidth: Boolean(match.forceFullWidth),
        customKey: match.customKey || null,
        hintSig: match.hintSig || '',
        confidence: match.confidence,
        role: roleInfo.role,
        roleKey: roleInfo.roleKey,
        roleLabel: roleInfo.roleLabel,
        isLoginForm: isPureLoginForm(meta.form),
      });
    }

    // 同一セクション内に prefecture 欄があるかチェック（fullAddress で都道府県重複を避けるため）
    const rolesWithPref = new Set(
      detected.filter(d => d.fieldType === 'prefecture').map(d => d.roleKey)
    );
    detected.forEach(d => {
      d.hasPrefInRole = rolesWithPref.has(d.roleKey);
    });

    return detected;
  }

  // =========================================================================
  // 5. 値の生成 & 安全なDOM反映（React / Vue / Angular / 通常フォーム対応）
  // =========================================================================
  function resolveFieldValue(item, profile, siteProfile) {
    if (!profile) return null;
    const { fieldType, hintSig, el, hasPrefInRole } = item;
    const maxLen = el && el.maxLength > 0 ? el.maxLength : 0;

    switch (fieldType) {
      case 'lastName':
        return profile.lastName.trim();
      case 'firstName':
        return profile.firstName.trim();
      case 'fullName': {
        const sep = /スペースなし|空白なし/.test(hintSig) ? '' : '　';
        return [profile.lastName.trim(), profile.firstName.trim()].filter(Boolean).join(sep);
      }
      case 'lastNameKana':
        return formatKana(profile.lastNameKana, hintSig);
      case 'firstNameKana':
        return formatKana(profile.firstNameKana, hintSig);
      case 'fullNameKana': {
        const sep = /スペースなし|空白なし/.test(hintSig) ? '' : '　';
        const l = formatKana(profile.lastNameKana, hintSig);
        const f = formatKana(profile.firstNameKana, hintSig);
        return [l, f].filter(Boolean).join(sep);
      }
      case 'lastNameRomaji':
        return profile.lastNameRomaji.trim().toUpperCase();
      case 'firstNameRomaji':
        return profile.firstNameRomaji.trim().toUpperCase();
      case 'fullNameRomaji':
        return [profile.lastNameRomaji.trim(), profile.firstNameRomaji.trim()].filter(Boolean).join(' ').toUpperCase();
      case 'email':
        return profile.email.trim();
      case 'emailLocal': {
        const idx = profile.email.indexOf('@');
        return idx > 0 ? profile.email.slice(0, idx).trim() : '';
      }
      case 'emailDomain': {
        const idx = profile.email.indexOf('@');
        return idx > 0 ? profile.email.slice(idx + 1).trim() : '';
      }
      case 'tel':
        return formatPhoneSingle(profile.tel, hintSig, maxLen, siteProfile);
      case 'telPart1':
        return splitPhone(profile.tel)[0] || '';
      case 'telPart2':
        return splitPhone(profile.tel)[1] || '';
      case 'telPart3':
        return splitPhone(profile.tel)[2] || '';
      case 'telLast4': {
        const d = digitsOnly(profile.tel);
        return d.length >= 4 ? d.slice(-4) : '';
      }
      case 'postalCode':
        return formatPostalSingle(profile.postalCode, hintSig, maxLen, siteProfile);
      case 'postalPart1':
        return splitPostal(profile.postalCode)[0] || '';
      case 'postalPart2':
        return splitPostal(profile.postalCode)[1] || '';
      case 'prefecture':
        return profile.prefecture.trim();
      case 'city':
        return formatAddressText(profile.city, hintSig);
      case 'address1':
        return formatAddressText(profile.address1, item.forceFullWidth ? `${hintSig} 全角` : hintSig);
      case 'building':
        return formatAddressText(profile.building, hintSig);
      case 'fullAddress': {
        const parts = hasPrefInRole
          ? [profile.city, profile.address1, profile.building]
          : [profile.prefecture, profile.city, profile.address1, profile.building];
        return formatAddressText(parts.map(s => String(s || '').trim()).filter(Boolean).join(''), hintSig);
      }
      case 'birthYear':
        return digitsOnly(profile.birthYear);
      case 'birthMonth': {
        const m = digitsOnly(profile.birthMonth);
        return m ? m.padStart(2, '0') : '';
      }
      case 'birthDay': {
        const d = digitsOnly(profile.birthDay);
        return d ? d.padStart(2, '0') : '';
      }
      case 'birthDate': {
        const y = digitsOnly(profile.birthYear);
        const m = digitsOnly(profile.birthMonth).padStart(2, '0');
        const d = digitsOnly(profile.birthDay).padStart(2, '0');
        if (!y || !digitsOnly(profile.birthMonth) || !digitsOnly(profile.birthDay)) return '';
        if (el && (el.type || '').toLowerCase() === 'date') {
          return `${y}-${m}-${d}`;
        }
        if (/ハイフンなし|数字のみ|8桁|YYYYMMDD/i.test(hintSig) || maxLen === 8) {
          return `${y}${m}${d}`;
        }
        if (/-/.test(hintSig)) {
          return `${y}-${m}-${d}`;
        }
        return `${y}/${m}/${d}`;
      }
      case 'gender':
        return profile.gender;
      case 'memberId':
        return profile.memberId.trim();
      case 'inquiryPassword':
        return String(profile.inquiryPassword || '').trim();
      default: {
        if (fieldType.startsWith('custom:')) {
          const kw = fieldType.slice(7);
          const cf = Array.isArray(profile.customFields)
            ? profile.customFields.find(c => String(c.key || '').trim().toLowerCase() === kw.toLowerCase())
            : null;
          return cf ? String(cf.value || '').trim() : '';
        }
        return '';
      }
    }
  }

  function setNativeInputValue(el, value) {
    const tag = el.tagName;
    const proto =
      tag === 'TEXTAREA'
        ? window.HTMLTextAreaElement && window.HTMLTextAreaElement.prototype
        : tag === 'SELECT'
          ? window.HTMLSelectElement && window.HTMLSelectElement.prototype
          : window.HTMLInputElement && window.HTMLInputElement.prototype;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function selectBestOption(selectEl, targetValue, fieldType) {
    if (!targetValue) return false;
    const options = Array.from(selectEl.options);
    const normTarget = cleanText(targetValue);

    // 性別セレクト
    if (fieldType === 'gender') {
      const genderRegex =
        normTarget === 'male' ? /^男|男性|\bmale\b|^1$/i :
        normTarget === 'female' ? /^女|女性|\bfemale\b|^2$/i :
        normTarget === 'no_answer' ? /回答しない|無回答|答えない|^9$/i :
        /その他|\bother\b|^8$|^3$/i;
      let hit = options.find(o => genderRegex.test(cleanText(o.textContent)) || genderRegex.test(cleanText(o.value)));
      if (!hit && (normTarget === 'other' || normTarget === 'no_answer')) {
        hit = options.find(o => /その他|回答しない|other|^8$|^9$|^3$/i.test(cleanText(o.textContent) + ' ' + cleanText(o.value)));
      }
      if (hit) {
        setNativeInputValue(selectEl, hit.value);
        return true;
      }
      return false;
    }

    // 数値系（生年月日）
    if (fieldType === 'birthYear' || fieldType === 'birthMonth' || fieldType === 'birthDay') {
      const targetNum = parseInt(digitsOnly(normTarget), 10);
      if (Number.isNaN(targetNum)) return false;
      const hit = options.find(o => {
        const vNum = parseInt(digitsOnly(o.value), 10);
        const tNum = parseInt(digitsOnly(o.textContent), 10);
        return vNum === targetNum || tNum === targetNum;
      });
      if (hit) {
        setNativeInputValue(selectEl, hit.value);
        return true;
      }
      return false;
    }

    // 完全一致（value または text）
    let hit = options.find(o => cleanText(o.value) === normTarget || cleanText(o.textContent) === normTarget);
    // 都道府県の部分一致（「東京都」vs「東京」や「13 東京都」など）
    if (!hit && fieldType === 'prefecture') {
      const shortPref = normTarget.replace(/[都府県]$/, '');
      hit = options.find(o => {
        const t = cleanText(o.textContent);
        return t.includes(normTarget) || t === shortPref;
      });
    }
    if (!hit) {
      hit = options.find(o => cleanText(o.textContent).includes(normTarget));
    }
    if (hit) {
      setNativeInputValue(selectEl, hit.value);
      return true;
    }
    return false;
  }

  function selectGenderRadio(el, genderValue, overwrite) {
    if (!genderValue) return null;
    const scope = el.form || document;
    const radios = el.name
      ? Array.from(scope.querySelectorAll(`input[type="radio"][name="${el.name.replace(/(["\\])/g, '\\$1')}"]`))
      : [el];

    const genderRegex =
      genderValue === 'male' ? /男|\bmale\b|^m$|^1$/i :
      genderValue === 'female' ? /女|\bfemale\b|^f$|^2$/i :
      genderValue === 'no_answer' ? /回答しない|無回答|答えない|^9$/i :
      /その他|\bother\b|^8$|^3$/i;

    const alreadyChecked = radios.some(r => r.checked);
    if (alreadyChecked && !overwrite) {
      return null;
    }

    let hit = radios.find(r => {
      const lbl = getOwnLabelText(r);
      const val = r.getAttribute('value') || '';
      if (genderValue === 'male' && /女|female/i.test(lbl + ' ' + val)) return false;
      if (genderValue === 'female' && /男|\bmale\b/i.test(lbl + ' ' + val)) return false;
      return genderRegex.test(lbl) || genderRegex.test(val);
    });
    if (!hit && (genderValue === 'other' || genderValue === 'no_answer')) {
      hit = radios.find(r => /その他|回答しない|\bother\b|^8$|^9$|^3$/i.test(getOwnLabelText(r) + ' ' + (r.getAttribute('value') || '')));
    }

    if (hit) {
      const wasChecked = hit.checked;
      // サイト側のクリック検証（js-valid-is-required等）を確実に発火させる
      if (typeof hit.click === 'function' && !wasChecked) {
        hit.click();
      }
      if (!hit.checked) {
        hit.checked = true;
      }
      hit.dispatchEvent(new Event('input', { bubbles: true }));
      hit.dispatchEvent(new Event('change', { bubbles: true }));
      return hit;
    }
    return null;
  }

  function highlightElement(el) {
    if (!store.settings.highlightFilled || !el || !el.style) return;
    const prevOutline = el.style.outline;
    const prevTransition = el.style.transition;
    const prevBg = el.style.backgroundColor;
    el.style.transition = 'outline 0.2s ease, background-color 0.3s ease';
    el.style.outline = '2px solid #16a34a';
    el.style.backgroundColor = '#ecfdf5';
    setTimeout(() => {
      el.style.outline = prevOutline;
      el.style.backgroundColor = prevBg;
      el.style.transition = prevTransition;
    }, 3500);
  }

  function applyValueToItem(item, value, overwrite) {
    if (!value) return false;
    const el = item.el;
    if (!el || el.disabled || el.readOnly) return false;

    if (el.tagName === 'SELECT') {
      const selOpt = el.options[el.selectedIndex];
      const hasEmptyOption = Array.from(el.options).some(o => !o.value);
      // ぴあの生年セレクト等、空選択肢がなく初期値(例:1990)が仮選択されている場合は上書きを許可
      const isDefaultPlaceholderYear =
        item.fieldType === 'birthYear' &&
        !hasEmptyOption &&
        Boolean(selOpt && (selOpt.defaultSelected || selOpt.getAttribute('selected') !== null));
      const isEmpty =
        !el.value ||
        (el.selectedIndex <= 0 && /選択|--|—|選んで/.test(selOpt?.textContent || '')) ||
        isDefaultPlaceholderYear;
      if (!overwrite && !isEmpty) return false;
      const ok = selectBestOption(el, value, item.fieldType);
      if (ok) highlightElement(el);
      return ok;
    }

    if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'radio') {
      const hit = selectGenderRadio(el, value, overwrite);
      if (hit) {
        const highlightTarget = findExplicitLabelFor(hit) || hit.parentElement || hit;
        highlightElement(highlightTarget);
        return true;
      }
      return false;
    }

    if (!overwrite && String(el.value || '').trim() !== '') {
      return false;
    }
    setNativeInputValue(el, value);
    highlightElement(el);
    return true;
  }

  /**
   * ページ内のフォームに入力を実行する
   * @param {Object} options
   *   - roleProfileMap: { [roleKey]: profile } （複数人自動振り分け用）
   *   - fallbackProfile: profile （単一プロフィール入力用）
   *   - overwrite: boolean
   *   - skipLoginForm: boolean
   *   - staggered: boolean （自動入力時は人間らしい間隔でゆっくり入力）
   */
  async function executeFill(options) {
    const {
      roleProfileMap = null,
      fallbackProfile = getActiveProfile(),
      overwrite = store.settings.overwriteExisting,
      skipLoginForm = true,
      staggered = false,
      zipSearchDelayMs = 300,
      rootDoc = document,
    } = options || {};

    const siteProfile = getSiteProfile();
    const fields = scanPageFields(rootDoc);
    let filledCount = 0;
    let skippedExistingCount = 0;
    let skippedLoginCount = 0;
    let filledPostal = false;
    const filledRoles = new Set();

    for (const item of fields) {
      if (skipLoginForm && item.isLoginForm) {
        skippedLoginCount++;
        continue;
      }
      const targetProfile = roleProfileMap
        ? roleProfileMap[item.roleKey]
        : fallbackProfile;
      if (!targetProfile) continue;

      const value = resolveFieldValue(item, targetProfile, siteProfile);
      if (!value) continue;

      const hadValue = item.el.tagName !== 'SELECT' && item.el.type !== 'radio' && String(item.el.value || '').trim() !== '';
      if (!overwrite && hadValue) {
        skippedExistingCount++;
        continue;
      }

      if (staggered && filledCount > 0) {
        await new Promise(r => setTimeout(r, 70 + Math.floor(Math.random() * 60)));
      }

      const applied = applyValueToItem(item, value, overwrite);
      if (applied) {
        filledCount++;
        filledRoles.add(item.roleLabel);
        if (['postalCode', 'postalPart1', 'postalPart2'].includes(item.fieldType)) {
          filledPostal = true;
        }
      }
    }

    // 郵便番号を入力した直後、サイト側に住所自動検索ボタン(#zip_search等)があれば自動クリック
    let triggeredZipSearch = false;
    if (filledPostal && store.settings.autoClickZipSearch) {
      const zipSelectors = (siteProfile && Array.isArray(siteProfile.zipSearchSelectors) && siteProfile.zipSearchSelectors.length > 0)
        ? siteProfile.zipSearchSelectors
        : ['#zip_search'];
      for (const sel of zipSelectors) {
        const zipBtn = rootDoc.querySelector(sel);
        if (zipBtn && !zipBtn.disabled && typeof zipBtn.click === 'function') {
          triggeredZipSearch = true;
          if (zipSearchDelayMs > 0) {
            setTimeout(() => {
              try { zipBtn.click(); } catch (_) { /* ignore */ }
            }, zipSearchDelayMs);
          } else {
            try { zipBtn.click(); } catch (_) { /* ignore */ }
          }
          break;
        }
      }
    }

    return {
      totalDetected: fields.length,
      filledCount,
      skippedExistingCount,
      skippedLoginCount,
      triggeredZipSearch,
      filledRoles: Array.from(filledRoles),
    };
  }

  // =========================================================================
  // 5.5 申込控え・共有テキスト・GoogleカレンダーURL生成・ページ自動読取
  // =========================================================================
  function formatMemoShareText(memo) {
    if (!memo) return '';
    const lines = ['🎫 チケット申込控え'];
    if (memo.title) lines.push(`公演名: ${memo.title}`);
    if (memo.receiptNo) lines.push(`受付番号: ${memo.receiptNo}`);
    if (memo.resultDate) {
      const dt = memo.resultDate.replace(/-/g, '/') + (memo.resultTime ? ` ${memo.resultTime}` : '');
      lines.push(`当落発表: ${dt}`);
    }
    if (memo.paymentDeadline) {
      lines.push(`入金期限: ${memo.paymentDeadline.replace(/-/g, '/')}`);
    }
    if (memo.note) lines.push(`メモ: ${memo.note}`);
    if (memo.inquiryUrl) lines.push(`URL: ${memo.inquiryUrl}`);
    return lines.join('\n');
  }

  function formatUtcCompact(dateObj) {
    const pad = n => String(n).padStart(2, '0');
    return (
      dateObj.getUTCFullYear() +
      pad(dateObj.getUTCMonth() + 1) +
      pad(dateObj.getUTCDate()) +
      'T' +
      pad(dateObj.getUTCHours()) +
      pad(dateObj.getUTCMinutes()) +
      '00Z'
    );
  }

  function formatAllDayRange(ymd) {
    const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    const d = parseInt(m[3], 10);
    const start = new Date(Date.UTC(y, mo - 1, d));
    const end = new Date(Date.UTC(y, mo - 1, d + 1));
    const fmt = dt =>
      String(dt.getUTCFullYear()) +
      String(dt.getUTCMonth() + 1).padStart(2, '0') +
      String(dt.getUTCDate()).padStart(2, '0');
    return `${fmt(start)}/${fmt(end)}`;
  }

  function buildGoogleCalendarUrl(memo, kind) {
    const mode = kind === 'payment' ? 'payment' : 'result';
    const baseTitle = (memo && memo.title ? memo.title.trim() : '') || 'チケット申込';
    const eventTitle = mode === 'payment' ? `💰 入金期限：${baseTitle}` : `🎫 当落発表：${baseTitle}`;
    const details = formatMemoShareText(memo);

    let datesParam = '';
    if (mode === 'payment' && memo && memo.paymentDeadline) {
      datesParam = formatAllDayRange(memo.paymentDeadline);
    } else if (mode === 'result' && memo && memo.resultDate) {
      const dm = String(memo.resultDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const tm = String(memo.resultTime || '').match(/^(\d{1,2}):(\d{2})$/);
      if (dm && tm) {
        // JST(UTC+9) を正確な UTC へ変換（どの端末・アプリでも時刻ズレなし）
        const startMs = Date.UTC(
          parseInt(dm[1], 10),
          parseInt(dm[2], 10) - 1,
          parseInt(dm[3], 10),
          parseInt(tm[1], 10),
          parseInt(tm[2], 10)
        ) - 9 * 60 * 60 * 1000;
        const endMs = startMs + 30 * 60 * 1000;
        datesParam = `${formatUtcCompact(new Date(startMs))}/${formatUtcCompact(new Date(endMs))}`;
      } else if (dm) {
        datesParam = formatAllDayRange(memo.resultDate);
      }
    }

    const params = new URLSearchParams();
    params.set('action', 'TEMPLATE');
    params.set('text', eventTitle);
    if (datesParam) params.set('dates', datesParam);
    params.set('details', details);
    params.set('ctz', 'Asia/Tokyo');
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function buildLineShareUrl(memo) {
    return `https://line.me/R/share?text=${encodeURIComponent(formatMemoShareText(memo))}`;
  }

  function parseJapaneseDateFromSnippet(text, referenceNow) {
    const normalized = toHalfWidthAscii(text || '');
    const now = referenceNow instanceof Date ? referenceNow : new Date();
    // YYYY年M月D日 / YYYY/M/D / YYYY-M-D (+ 任意時刻 HH:MM)
    let m = normalized.match(/(20\d{2})\s*[年/\-.]\s*(\d{1,2})\s*[月/\-.]\s*(\d{1,2})\s*日?(?:[^0-9]{0,12}?(\d{1,2})\s*[:：時]\s*(\d{2}))?/);
    let y, mo, d, hh = '', mm = '';
    if (m) {
      y = parseInt(m[1], 10);
      mo = parseInt(m[2], 10);
      d = parseInt(m[3], 10);
      if (m[4] !== undefined && m[5] !== undefined) {
        hh = String(parseInt(m[4], 10)).padStart(2, '0');
        mm = String(parseInt(m[5], 10)).padStart(2, '0');
      }
    } else {
      // 年省略: M月D日 (+ 時刻)
      m = normalized.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:[^0-9]{0,12}?(\d{1,2})\s*[:：時]\s*(\d{2}))?/);
      if (!m) return null;
      mo = parseInt(m[1], 10);
      d = parseInt(m[2], 10);
      y = now.getFullYear();
      if (mo < now.getMonth() + 1 - 2) {
        y += 1;
      }
      if (m[3] !== undefined && m[4] !== undefined) {
        hh = String(parseInt(m[3], 10)).padStart(2, '0');
        mm = String(parseInt(m[4], 10)).padStart(2, '0');
      }
    }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const time = hh && mm ? `${hh}:${mm}` : '';
    return { date, time };
  }

  function extractApplicationMemoFromPage(rootDoc, referenceNow) {
    const doc = rootDoc || document;
    const result = {
      title: '',
      receiptNo: '',
      resultDate: '',
      resultTime: '',
      paymentDeadline: '',
      inquiryUrl: (window.location && window.location.href) || '',
    };

    // 自UI(#tpa-root)を除いたページ本文を取得
    let pageText = '';
    if (doc.body) {
      const clone = doc.body.cloneNode(true);
      const ownUi = clone.querySelector('#tpa-root');
      if (ownUi) ownUi.remove();
      clone.querySelectorAll('script, style, noscript').forEach(n => n.remove());
      pageText = String(clone.textContent || '').replace(/[ \t]+/g, ' ');
    }

    // 1. 公演名候補
    const titleLabelMatch = pageText.match(/(?:公演名|イベント名|受付公演|タイトル)\s*[:：]?\s*([^\n\r]{2,70})/);
    if (titleLabelMatch) {
      result.title = cleanText(titleLabelMatch[1]);
    }
    if (!result.title) {
      const headingEl = doc.querySelector('h1, .event-title, .performance-name, .performanceTitle, h2');
      if (headingEl && !(uiRoot && uiRoot.contains(headingEl))) {
        const ht = cleanText(headingEl.textContent);
        if (ht && ht.length <= 80 && !/チケットぴあ|申込完了|受付完了|確認/.test(ht)) {
          result.title = ht;
        }
      }
    }
    if (!result.title && doc.title) {
      result.title = cleanText(
        String(doc.title).replace(/\s*[：:|｜\-－]\s*(?:チケットぴあ|PIA).*$/i, '')
      );
    }

    // 2. 申込受付番号 / 予約番号 / 引換票番号
    const receiptMatch = toHalfWidthAscii(pageText).match(
      /(?:申込受付番号|受付番号|申込番号|予約番号|エントリー番号|引換票番号|払込票番号)\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{4,24})/
    );
    if (receiptMatch) {
      result.receiptNo = receiptMatch[1].trim();
    }

    // 3. 当落発表日時
    const resMatch = pageText.match(/(?:抽選結果発表|結果発表日時|結果発表|当落発表|当選発表|結果確認開始|結果確認)[^\n\r]{0,60}/);
    if (resMatch) {
      const parsed = parseJapaneseDateFromSnippet(resMatch[0], referenceNow);
      if (parsed) {
        result.resultDate = parsed.date;
        result.resultTime = parsed.time;
      }
    }

    // 4. 入金期限 / 支払期限
    const payMatch = pageText.match(/(?:入金期限|支払期限|お支払い期限|決済期限|引換期限)[^\n\r]{0,60}/);
    if (payMatch) {
      const parsed = parseJapaneseDateFromSnippet(payMatch[0], referenceNow);
      if (parsed) {
        result.paymentDeadline = parsed.date;
      }
    }

    return result;
  }

  async function copyTextSafe(text) {
    try {
      if (typeof GM_setClipboard === 'function') {
        GM_setClipboard(text, 'text');
        return true;
      }
    } catch (_) { /* ignore */ }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* ignore */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  async function shareMemoToApps(memo) {
    const text = formatMemoShareText(memo);
    const title = `🎫 ${memo.title || 'チケット申込控え'}`;
    // Android Firefox / Chrome の OS共有シート（Google Keep / LINE 等を1タップ選択）
    const shareFn =
      (navigator && typeof navigator.share === 'function' && navigator.share.bind(navigator)) ||
      (typeof unsafeWindow !== 'undefined' && unsafeWindow.navigator && typeof unsafeWindow.navigator.share === 'function' && unsafeWindow.navigator.share.bind(unsafeWindow.navigator)) ||
      null;

    if (shareFn) {
      try {
        await shareFn({ title, text });
        return;
      } catch (err) {
        // ユーザーが共有シートを閉じただけの場合はエラー扱いしない
        if (err && err.name === 'AbortError') return;
      }
    }

    // PCやWeb Share非対応環境では自動でクリップボードへコピー
    const copied = await copyTextSafe(text);
    if (copied) {
      showToast('📋 控えをコピーしました！Google KeepやLINEに貼り付けて使えます', 3800);
    } else {
      showToast('コピーに失敗しました。手動で控えをコピーしてください', 3500);
    }
  }

  // =========================================================================
  // 6. UI コンポーネント（通常DOM + #tpa-root スコープCSS / Android Firefox IME完全対応）
  //    ※Android版Firefox(GeckoView)ではShadow DOM内のinputで文字削除(Backspace)が
  //      効かなくなる既知不具合があるため、通常DOM上にスコープCSSで安全に構築します。
  // =========================================================================
  let uiRoot = null;
  let panelOpen = false;
  let currentTab = 'fill'; // 'fill' | 'chips' | 'memos' | 'settings'
  let editingProfileId = store.activeProfileId;
  let editingMemoId = null;     // 編集中の控えID（新規作成時は '__new__'、一覧表示のみは null）
  let memoDraft = null;         // 控えフォームの一時入力値
  let lastFocusedInput = null;
  let roleSelections = {}; // { applicant: 'main', companion_1: '...' }
  let lastDetectedFields = [];

  function uiById(id) {
    return uiRoot ? uiRoot.querySelector(`#${id}`) : null;
  }

  // ページ上で最後にフォーカスされた入力欄を記憶（個別チップ入力用）
  document.addEventListener('focusin', e => {
    const target = e.target;
    if (!target || (uiRoot && uiRoot.contains(target))) return;
    if (
      (target.tagName === 'INPUT' && !['hidden', 'password', 'submit', 'button', 'radio', 'checkbox', 'file'].includes((target.type || '').toLowerCase())) ||
      target.tagName === 'TEXTAREA'
    ) {
      lastFocusedInput = target;
    }
  }, true);

  function buildStyles() {
    return `
      #tpa-root {
        font-family: -apple-system, BlinkMacSystemFont, "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", sans-serif;
        color: #1f2937;
        font-size: 14px;
        line-height: 1.45;
        text-align: left;
        letter-spacing: normal;
        font-weight: 400;
      }
      #tpa-root *, #tpa-root *::before, #tpa-root *::after {
        box-sizing: border-box;
      }
      #tpa-root div, #tpa-root span, #tpa-root p {
        float: none;
        position: static;
        white-space: normal;
        overflow-wrap: anywhere;
        word-break: break-word;
        max-width: 100%;
      }
      #tpa-root button {
        font-family: inherit;
        line-height: 1.3;
        margin: 0;
        text-transform: none;
        background-image: none;
        float: none;
        position: static;
      }

      #tpa-root .tpa-launcher {
        position: fixed;
        right: 12px;
        z-index: 2147483640;
        display: flex;
        align-items: center;
        gap: 6px;
        background: linear-gradient(135deg, #2563eb, #1d4ed8);
        color: #fff;
        border: none;
        border-radius: 999px;
        padding: 10px 14px;
        font-size: 14px;
        font-weight: 700;
        box-shadow: 0 6px 20px rgba(29, 78, 216, 0.35);
        cursor: pointer;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        opacity: 0.94;
        transition: transform 0.15s ease, opacity 0.15s ease;
        width: auto;
        height: auto;
      }
      #tpa-root .tpa-launcher:active { transform: scale(0.96); }
      #tpa-root .tpa-launcher.minimized {
        right: 0;
        border-radius: 999px 0 0 999px;
        padding: 10px 10px 10px 12px;
        opacity: 0.78;
      }
      #tpa-root .tpa-badge {
        background: #fbbf24;
        color: #111827;
        font-size: 12px;
        font-weight: 800;
        border-radius: 999px;
        padding: 1px 7px;
        min-width: 22px;
        text-align: center;
      }

      #tpa-root .tpa-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.42);
        z-index: 2147483641;
        display: none;
      }
      #tpa-root .tpa-backdrop.open { display: block; }

      #tpa-root .tpa-panel {
        position: fixed;
        right: 14px;
        bottom: 14px;
        width: min(420px, calc(100vw - 20px));
        max-width: calc(100vw - 20px);
        max-height: 85vh;
        max-height: 85dvh;
        background: #ffffff;
        color: #1f2937;
        border-radius: 18px;
        box-shadow: 0 20px 50px rgba(15, 23, 42, 0.3);
        z-index: 2147483642;
        display: none;
        flex-direction: column;
        overflow: hidden;
      }
      #tpa-root .tpa-panel.open { display: flex; }

      @media (max-width: 600px) {
        #tpa-root .tpa-panel {
          left: 0;
          right: 0;
          bottom: 0;
          width: 100%;
          max-width: 100vw;
          max-height: 86vh;
          max-height: 86dvh;
          border-radius: 18px 18px 0 0;
        }
      }

      #tpa-root .tpa-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background: linear-gradient(135deg, #1e40af, #2563eb);
        color: #fff;
        flex-shrink: 0;
      }
      #tpa-root .tpa-header-title {
        font-size: 15px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 6px;
        color: #fff;
      }
      #tpa-root .tpa-header-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      #tpa-root .tpa-icon-btn {
        background: rgba(255,255,255,0.18);
        color: #fff;
        border: none;
        border-radius: 8px;
        padding: 6px 10px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        width: auto;
        height: auto;
      }
      #tpa-root .tpa-icon-btn:hover { background: rgba(255,255,255,0.28); }

      #tpa-root .tpa-tabs {
        display: flex;
        border-bottom: 1px solid #e5e7eb;
        background: #f8fafc;
        flex-shrink: 0;
      }
      #tpa-root .tpa-tab {
        flex: 1;
        border: none;
        background: transparent;
        padding: 11px 4px;
        font-size: 12.5px;
        font-weight: 700;
        color: #64748b;
        cursor: pointer;
        border-bottom: 3px solid transparent;
        border-radius: 0;
        height: auto;
        white-space: nowrap;
      }
      #tpa-root .tpa-tab.active {
        color: #1d4ed8;
        border-bottom-color: #2563eb;
        background: #fff;
      }

      #tpa-root .tpa-body {
        padding: 14px 16px calc(48px + env(safe-area-inset-bottom, 0px));
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior: contain;
        touch-action: pan-y;
        -webkit-overflow-scrolling: touch;
        flex: 1 1 auto;
        min-height: 0;
        max-height: calc(85vh - 104px);
        max-height: calc(85dvh - 104px);
        background: #fff;
        color: #1f2937;
      }

      #tpa-root .tpa-profile-bar {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 12px;
      }
      #tpa-root .tpa-pill {
        border: 1.5px solid #cbd5e1;
        background: #fff;
        color: #334155;
        border-radius: 999px;
        padding: 7px 13px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        width: auto;
        height: auto;
      }
      #tpa-root .tpa-pill.active {
        border-color: #2563eb;
        background: #eff6ff;
        color: #1d4ed8;
      }
      #tpa-root .tpa-pill.add {
        border-style: dashed;
        color: #2563eb;
      }

      #tpa-root .tpa-card {
        display: block;
        width: 100%;
        height: auto;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 12px;
        margin-bottom: 12px;
        overflow: visible;
      }
      #tpa-root .tpa-card-title {
        font-size: 13px;
        font-weight: 700;
        color: #334155;
        margin-bottom: 8px;
      }

      #tpa-root .tpa-notice {
        background: #fffbeb;
        border: 1px solid #fde68a;
        color: #92400e;
        border-radius: 10px;
        padding: 10px 12px;
        font-size: 12.5px;
        margin-bottom: 12px;
      }
      #tpa-root .tpa-notice.info {
        background: #eff6ff;
        border-color: #bfdbfe;
        color: #1e40af;
      }

      #tpa-root .tpa-btn {
        width: 100%;
        height: auto;
        border: none;
        border-radius: 12px;
        padding: 13px 16px;
        font-size: 15px;
        font-weight: 700;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        text-decoration: none;
        transition: opacity 0.15s ease;
      }
      #tpa-root .tpa-btn:active { opacity: 0.85; }
      #tpa-root .tpa-btn-primary {
        background: linear-gradient(135deg, #2563eb, #1d4ed8);
        color: #fff;
        box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25);
      }
      #tpa-root .tpa-btn-secondary {
        background: #f1f5f9;
        color: #1e293b;
        border: 1px solid #cbd5e1;
      }
      #tpa-root .tpa-btn-line {
        background: #06c755;
        color: #ffffff;
        border: 1px solid #05b34c;
      }
      #tpa-root .tpa-btn-cal {
        background: #eff6ff;
        color: #1d4ed8;
        border: 1px solid #93c5fd;
      }
      #tpa-root .tpa-btn-danger {
        background: #fef2f2;
        color: #b91c1c;
        border: 1px solid #fecaca;
      }
      #tpa-root .tpa-btn-sm {
        padding: 8px 10px;
        font-size: 12.5px;
        border-radius: 9px;
      }
      #tpa-root .tpa-memo-title {
        font-size: 14.5px;
        font-weight: 700;
        color: #0f172a;
        margin-bottom: 6px;
      }
      #tpa-root .tpa-memo-meta {
        font-size: 12.5px;
        color: #334155;
        margin-bottom: 4px;
      }
      #tpa-root .tpa-memo-code {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: #e2e8f0;
        color: #0f172a;
        border: none;
        border-radius: 7px;
        padding: 4px 9px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        width: auto;
        height: auto;
      }
      #tpa-root .tpa-memo-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 10px;
      }
      #tpa-root .tpa-memo-actions > .tpa-btn {
        flex: 1 1 calc(50% - 6px);
        min-width: 125px;
      }
      #tpa-root .tpa-memo-subactions {
        display: flex;
        gap: 6px;
        margin-top: 6px;
      }
      #tpa-root .tpa-memo-subactions > .tpa-btn {
        flex: 1 1 0%;
        min-width: 0;
        padding: 6px 8px;
        font-size: 12px;
      }

      #tpa-root .tpa-row {
        display: flex;
        gap: 8px;
        margin-bottom: 10px;
        width: 100%;
      }
      #tpa-root .tpa-row > .tpa-btn { flex: 1 1 0%; min-width: 0; }
      #tpa-root .tpa-col { flex: 1 1 0%; min-width: 0; }

      #tpa-root .tpa-field { margin-bottom: 10px; }
      #tpa-root label.tpa-label {
        display: block;
        float: none;
        width: auto;
        margin: 0 0 4px 0;
        padding: 0;
        font-size: 12px;
        font-weight: 700;
        color: #475569;
        text-align: left;
      }
      #tpa-root input.tpa-input,
      #tpa-root select.tpa-select,
      #tpa-root textarea.tpa-textarea {
        display: block;
        width: 100%;
        max-width: 100%;
        min-width: 0;
        height: auto;
        min-height: 42px;
        margin: 0;
        border: 1.5px solid #cbd5e1;
        border-radius: 9px;
        padding: 9px 10px;
        font-family: inherit;
        font-size: 16px;
        line-height: 1.4;
        color: #0f172a;
        background: #ffffff;
        box-shadow: none;
        user-select: text;
        -webkit-user-select: text;
        pointer-events: auto;
      }
      #tpa-root input.tpa-input:focus,
      #tpa-root select.tpa-select:focus,
      #tpa-root textarea.tpa-textarea:focus {
        outline: none;
        border-color: #2563eb;
        box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
      }
      #tpa-root input.tpa-checkbox {
        width: 22px;
        height: 22px;
        min-width: 22px;
        margin: 0;
        padding: 0;
        flex-shrink: 0;
        accent-color: #2563eb;
        cursor: pointer;
      }

      #tpa-root .tpa-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      #tpa-root .tpa-chip {
        background: #f1f5f9;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        padding: 9px 12px;
        font-size: 13px;
        color: #0f172a;
        cursor: pointer;
        text-align: left;
        max-width: 100%;
        width: auto;
        height: auto;
      }
      #tpa-root .tpa-chip:active { background: #dbeafe; border-color: #2563eb; }
      #tpa-root .tpa-chip-k {
        display: block;
        font-size: 11px;
        color: #64748b;
        font-weight: 700;
      }
      #tpa-root .tpa-chip-v {
        display: block;
        font-size: 13.5px;
        font-weight: 700;
        word-break: break-all;
      }

      #tpa-root .tpa-toggle-row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        width: 100%;
        height: auto;
        padding: 10px 0;
        border-bottom: 1px solid #e2e8f0;
      }
      #tpa-root .tpa-toggle-row:last-child { border-bottom: none; padding-bottom: 2px; }
      #tpa-root .tpa-toggle-text {
        flex: 1 1 0%;
        min-width: 0;
        max-width: 100%;
      }
      #tpa-root .tpa-toggle-title {
        font-size: 13.5px;
        font-weight: 700;
        color: #0f172a;
        line-height: 1.4;
      }
      #tpa-root .tpa-toggle-desc {
        font-size: 12px;
        color: #64748b;
        line-height: 1.45;
        margin-top: 3px;
      }
      #tpa-root .tpa-switch {
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 60px !important;
        width: auto !important;
        height: 34px !important;
        padding: 0 12px !important;
        border-radius: 999px;
        border: 1.5px solid #cbd5e1;
        background: #e2e8f0;
        color: #475569;
        font-size: 12.5px;
        font-weight: 800;
        white-space: nowrap;
        cursor: pointer;
        user-select: none;
        -webkit-user-select: none;
      }
      #tpa-root .tpa-switch.on {
        border-color: #2563eb;
        background: #2563eb;
        color: #ffffff;
      }

      #tpa-root .tpa-role-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;
      }
      #tpa-root .tpa-role-row:last-child { margin-bottom: 0; }

      #tpa-root .tpa-toast {
        position: fixed;
        left: 50%;
        bottom: 76px;
        transform: translateX(-50%) translateY(16px);
        background: rgba(15, 23, 42, 0.94);
        color: #fff;
        padding: 10px 16px;
        border-radius: 12px;
        font-size: 13.5px;
        font-weight: 600;
        box-shadow: 0 10px 25px rgba(0, 0, 0, 0.25);
        z-index: 2147483645;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.2s ease, transform 0.2s ease;
        max-width: 90vw;
        text-align: center;
      }
      #tpa-root .tpa-toast.show {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }

      #tpa-root .tpa-muted { font-size: 12px; color: #64748b; }
      #tpa-root .tpa-divider { height: 1px; background: #e2e8f0; margin: 14px 0; }
    `;
  }

  let toastTimer = null;
  function showToast(msg, durationMs) {
    const toast = uiById('tpa-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, durationMs || 3000);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function updateLauncherBadge() {
    if (!uiRoot) return;
    lastDetectedFields = scanPageFields(document).filter(f => !f.isLoginForm);
    const badge = uiById('tpa-badge');
    const launcher = uiById('tpa-launcher');
    const label = uiById('tpa-launcher-label');
    if (!launcher || !badge) return;

    launcher.classList.toggle('minimized', Boolean(store.settings.launcherMinimized));
    launcher.style.bottom = `${Math.max(12, Math.min(window.innerHeight - 60, store.settings.launcherBottomPx || 22))}px`;

    if (store.settings.launcherMinimized) {
      if (label) label.style.display = 'none';
    } else {
      if (label) label.style.display = 'inline';
    }

    if (lastDetectedFields.length > 0) {
      badge.textContent = String(lastDetectedFields.length);
      badge.style.display = 'inline-block';
    } else {
      badge.style.display = 'none';
    }
  }

  function getDetectedRolesSummary(fields) {
    const map = new Map();
    for (const f of fields) {
      if (!map.has(f.roleKey)) {
        map.set(f.roleKey, { role: f.role, roleKey: f.roleKey, roleLabel: f.roleLabel, count: 0 });
      }
      map.get(f.roleKey).count++;
    }
    return Array.from(map.values());
  }

  function renderFillTab() {
    const active = getActiveProfile();
    const fields = scanPageFields(document).filter(f => !f.isLoginForm);
    lastDetectedFields = fields;
    const roles = getDetectedRolesSummary(fields);
    const hasMultipleRoles = roles.length >= 2;
    const onlyCompanion = roles.length === 1 && roles[0].role === 'companion';
    const profileEmpty = isProfileEmpty(active);

    // 複数人セクションがあるときのデフォルト割当を構築
    if (hasMultipleRoles) {
      roles.forEach((r, idx) => {
        if (!roleSelections[r.roleKey] || !store.profiles.some(p => p.id === roleSelections[r.roleKey])) {
          const fallbackProf = store.profiles[idx] || store.profiles[0];
          roleSelections[r.roleKey] = r.role === 'applicant'
            ? store.profiles[0].id
            : (store.profiles[idx] ? store.profiles[idx].id : '');
        }
      });
    }

    const profilePillsHtml = store.profiles.map(p => `
      <button type="button" class="tpa-pill ${p.id === active.id ? 'active' : ''}" data-select-profile="${escapeHtml(p.id)}">
        ${escapeHtml(p.label)}
      </button>
    `).join('');

    let html = '';

    if (profileEmpty) {
      html += `
        <div class="tpa-notice">
          まだ個人情報が登録されていません。<br>
          下のボタン（または「設定」タブ）から氏名や電話番号を保存しておくと、次回からワンタップで入力できます。
        </div>
        <button type="button" class="tpa-btn tpa-btn-primary" id="tpa-goto-settings">
          ⚙ 個人情報を登録する
        </button>
      `;
      return html;
    }

    // プロフィール切替バー
    html += `
      <div class="tpa-card-title">使うプロフィールを選ぶ</div>
      <div class="tpa-profile-bar">
        ${profilePillsHtml}
        <button type="button" class="tpa-pill add" id="tpa-quick-add-profile">＋ 同行者を追加</button>
      </div>
    `;

    // 選択中プロフィールの要約
    const summaryName = [active.lastName, active.firstName].filter(Boolean).join(' ') || '（氏名未設定）';
    const summaryKana = [active.lastNameKana, active.firstNameKana].filter(Boolean).join(' ');
    html += `
      <div class="tpa-card">
        <div style="font-weight:700; font-size:14.5px; margin-bottom:2px;">${escapeHtml(summaryName)} <span class="tpa-muted">${escapeHtml(summaryKana)}</span></div>
        <div class="tpa-muted">
          📞 ${escapeHtml(active.tel || '未設定')} ／ ✉ ${escapeHtml(active.email || '未設定')}
        </div>
        ${active.prefecture || active.city ? `<div class="tpa-muted">🏠 ${escapeHtml(active.postalCode ? '〒' + active.postalCode + ' ' : '')}${escapeHtml(active.prefecture + active.city + active.address1)}</div>` : ''}
      </div>
    `;

    if (onlyCompanion && active.id === store.profiles[0].id && store.profiles.length >= 1) {
      html += `
        <div class="tpa-notice">
          ⚠ この画面は「同行者」の入力欄のようです。必要であれば上のボタンから同行者プロフィールに切り替えてから入力してください。
        </div>
      `;
    }

    if (fields.length === 0) {
      html += `
        <div class="tpa-notice info">
          このページでは自動入力できるフォームが見つかりませんでした。<br>
          購入・申込の入力画面に進むと、ボタンに件数バッジが表示されます。<br>
          特殊な入力欄がある場合は「個別入力」タブから1タップで貼り付けできます。
        </div>
        <button type="button" class="tpa-btn tpa-btn-secondary" id="tpa-rescan-btn">🔄 ページを再チェック</button>
      `;
      return html;
    }

    if (hasMultipleRoles) {
      const roleRowsHtml = roles.map(r => {
        const opts = [
          `<option value="">（入力しない）</option>`,
          ...store.profiles.map(p =>
            `<option value="${escapeHtml(p.id)}" ${roleSelections[r.roleKey] === p.id ? 'selected' : ''}>${escapeHtml(p.label)}（${escapeHtml(p.lastName || '未設定')}）</option>`
          ),
        ].join('');
        return `
          <div class="tpa-role-row">
            <span style="font-weight:700; font-size:13px; white-space:nowrap;">${escapeHtml(r.roleLabel)}（${r.count}欄）</span>
            <select class="tpa-select" style="max-width:210px; padding:6px 8px; font-size:13px;" data-role-select="${escapeHtml(r.roleKey)}">
              ${opts}
            </select>
          </div>
        `;
      }).join('');

      html += `
        <div class="tpa-card">
          <div class="tpa-card-title">👥 申込者・同行者の複数欄を検知しました（計 ${fields.length} 欄）</div>
          ${roleRowsHtml}
        </div>
        <button type="button" class="tpa-btn tpa-btn-primary" id="tpa-fill-multi-btn" style="margin-bottom:8px;">
          ✨ 割り当て通りにまとめて入力
        </button>
        <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-fill-single-btn">
          「${escapeHtml(active.label)}」だけで空欄を入力
        </button>
      `;
    } else {
      html += `
        <div class="tpa-notice info">
          このページで <strong>${fields.length} 箇所</strong> の入力欄を検知しました。<br>
          入力後に内容を確認してから「次へ」を押してください。
        </div>
        <button type="button" class="tpa-btn tpa-btn-primary" id="tpa-fill-single-btn" style="margin-bottom:8px;">
          ✨ 「${escapeHtml(active.label)}」の情報を一括入力
        </button>
      `;
    }

    html += `
      <div style="display:flex; gap:8px; margin-top:8px;">
        <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-fill-overwrite-btn">
          上書きして再入力
        </button>
        <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-open-chips-btn">
          個別タップ入力へ
        </button>
      </div>
    `;

    return html;
  }

  function buildChipsForProfile(p) {
    const site = getSiteProfile();
    const chips = [];
    const add = (k, v) => {
      if (v && String(v).trim()) chips.push({ k, v: String(v).trim() });
    };
    add('姓', p.lastName);
    add('名', p.firstName);
    add('氏名（空白あり）', [p.lastName, p.firstName].filter(Boolean).join('　'));
    add('セイ（カナ）', toFullWidthKatakana(p.lastNameKana));
    add('メイ（カナ）', toFullWidthKatakana(p.firstNameKana));
    add('フリガナ全体', [toFullWidthKatakana(p.lastNameKana), toFullWidthKatakana(p.firstNameKana)].filter(Boolean).join('　'));
    add('ふりがな（ひらがな）', [toHiragana(p.lastNameKana), toHiragana(p.firstNameKana)].filter(Boolean).join('　'));
    if (p.lastNameRomaji || p.firstNameRomaji) {
      add('ローマ字氏名', [p.lastNameRomaji, p.firstNameRomaji].filter(Boolean).join(' ').toUpperCase());
    }
    const telDigits = digitsOnly(p.tel);
    if (telDigits) {
      add('電話（ハイフンなし）', telDigits);
      const sp = splitPhone(p.tel).filter(Boolean).join('-');
      if (sp !== telDigits) add('電話（ハイフンあり）', sp);
      if (telDigits.length >= 4) add('電話（下4桁）', telDigits.slice(-4));
    }
    add('メールアドレス', p.email);
    const zipDigits = digitsOnly(p.postalCode);
    if (zipDigits) {
      add('郵便番号（なし）', zipDigits);
      add('郵便番号（あり）', formatPostalSingle(zipDigits, '123-4567', 8, site));
    }
    add('都道府県', p.prefecture);
    add('市区町村', p.city);
    add('番地', p.address1);
    if (p.address1) add('番地（全角）', toFullWidthAscii(p.address1));
    add('建物名', p.building);
    const fullAddr = [p.prefecture, p.city, p.address1, p.building].filter(Boolean).join('');
    if (fullAddr) add('住所全体', fullAddr);
    if (p.birthYear && p.birthMonth && p.birthDay) {
      add('生年月日', `${digitsOnly(p.birthYear)}/${digitsOnly(p.birthMonth).padStart(2, '0')}/${digitsOnly(p.birthDay).padStart(2, '0')}`);
    }
    add('FC会員番号', p.memberId);
    if (Array.isArray(p.customFields)) {
      p.customFields.forEach(cf => {
        if (cf.key && cf.value) add(cf.key, cf.value);
      });
    }
    return chips;
  }

  function renderChipsTab() {
    const active = getActiveProfile();
    const chips = buildChipsForProfile(active);
    const profilePillsHtml = store.profiles.map(p => `
      <button type="button" class="tpa-pill ${p.id === active.id ? 'active' : ''}" data-select-profile="${escapeHtml(p.id)}">
        ${escapeHtml(p.label)}
      </button>
    `).join('');

    const chipsHtml = chips.length > 0
      ? chips.map((c, idx) => `
          <button type="button" class="tpa-chip" data-chip-idx="${idx}">
            <span class="tpa-chip-k">${escapeHtml(c.k)}</span>
            <span class="tpa-chip-v">${escapeHtml(c.v)}</span>
          </button>
        `).join('')
      : `<div class="tpa-notice">「設定」タブで個人情報を登録すると、ここに1タップ入力ボタンが並びます。</div>`;

    return `
      <div class="tpa-profile-bar">${profilePillsHtml}</div>
      <div class="tpa-notice info">
        自動認識されない特殊な入力欄（公演独自アンケート等）用です。<br>
        <strong>① 入れたい入力欄をタップ → ② 下の項目をタップ</strong> で即入力できます（欄を選んでいない場合はコピーされます）。
      </div>
      <div class="tpa-chips">${chipsHtml}</div>
    `;
  }

  function renderSettingsTab() {
    const prof = store.profiles.find(p => p.id === editingProfileId) || store.profiles[0];
    editingProfileId = prof.id;

    const profilePillsHtml = store.profiles.map(p => `
      <button type="button" class="tpa-pill ${p.id === prof.id ? 'active' : ''}" data-edit-profile="${escapeHtml(p.id)}">
        ${escapeHtml(p.label)}
      </button>
    `).join('');

    const prefOptions = ['<option value="">選択してください</option>']
      .concat(PREFECTURES.map(pr => `<option value="${pr}" ${prof.prefecture === pr ? 'selected' : ''}>${pr}</option>`))
      .join('');

    const customRowsHtml = (prof.customFields || []).map((cf, idx) => `
      <div class="tpa-row" data-custom-row="${idx}">
        <input class="tpa-input" style="flex:1;" placeholder="項目名（例: 緊急連絡先）" data-cf-key="${idx}" value="${escapeHtml(cf.key)}">
        <input class="tpa-input" style="flex:1.2;" placeholder="入力する値" data-cf-val="${idx}" value="${escapeHtml(cf.value)}">
        <button type="button" class="tpa-btn tpa-btn-danger tpa-btn-sm" style="width:auto; padding:0 10px;" data-cf-del="${idx}">×</button>
      </div>
    `).join('');

    return `
      <div class="tpa-notice">
        🔒 入力した情報はこの端末のブラウザ内のみに保存され、外部へ送信されません。<br>
        ※安全のため、<strong>クレジットカード番号・セキュリティコード・ログインパスワードは登録しないでください。</strong>
      </div>

      <div class="tpa-card-title">編集するプロフィール</div>
      <div class="tpa-profile-bar">
        ${profilePillsHtml}
        <button type="button" class="tpa-pill add" id="tpa-add-profile-btn">＋ 追加</button>
      </div>

      <div class="tpa-field">
        <label class="tpa-label" for="tpa-f-label">プロフィール名（例: 本人、同行者1）</label>
        <input class="tpa-input" id="tpa-f-label" type="text" value="${escapeHtml(prof.label)}" placeholder="本人">
      </div>

      <div class="tpa-row">
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-lastName">姓（漢字）</label>
          <input class="tpa-input" id="tpa-f-lastName" type="text" value="${escapeHtml(prof.lastName)}" placeholder="山田">
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-firstName">名（漢字）</label>
          <input class="tpa-input" id="tpa-f-firstName" type="text" value="${escapeHtml(prof.firstName)}" placeholder="花子">
        </div>
      </div>

      <div class="tpa-row">
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-lastNameKana">セイ（カタカナ）</label>
          <input class="tpa-input" id="tpa-f-lastNameKana" type="text" value="${escapeHtml(prof.lastNameKana)}" placeholder="ヤマダ">
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-firstNameKana">メイ（カタカナ）</label>
          <input class="tpa-input" id="tpa-f-firstNameKana" type="text" value="${escapeHtml(prof.firstNameKana)}" placeholder="ハナコ">
        </div>
      </div>

      <div class="tpa-row">
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-tel">電話番号</label>
          <input class="tpa-input" id="tpa-f-tel" type="tel" value="${escapeHtml(prof.tel)}" placeholder="09012345678">
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-postalCode">郵便番号</label>
          <input class="tpa-input" id="tpa-f-postalCode" type="text" inputmode="numeric" value="${escapeHtml(prof.postalCode)}" placeholder="1500001">
        </div>
      </div>

      <div class="tpa-field">
        <label class="tpa-label" for="tpa-f-email">メールアドレス</label>
        <input class="tpa-input" id="tpa-f-email" type="email" value="${escapeHtml(prof.email)}" placeholder="example@email.com">
      </div>

      <div class="tpa-row">
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-prefecture">都道府県</label>
          <select class="tpa-select" id="tpa-f-prefecture">${prefOptions}</select>
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-city">市区町村</label>
          <input class="tpa-input" id="tpa-f-city" type="text" value="${escapeHtml(prof.city)}" placeholder="渋谷区神宮前">
        </div>
      </div>

      <div class="tpa-row">
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-address1">番地</label>
          <input class="tpa-input" id="tpa-f-address1" type="text" value="${escapeHtml(prof.address1)}" placeholder="1-2-3">
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-building">建物名・部屋番号（任意）</label>
          <input class="tpa-input" id="tpa-f-building" type="text" value="${escapeHtml(prof.building)}" placeholder="〇〇マンション101">
        </div>
      </div>

      <div class="tpa-row">
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-birthYear">生年（西暦）</label>
          <input class="tpa-input" id="tpa-f-birthYear" type="text" inputmode="numeric" value="${escapeHtml(prof.birthYear)}" placeholder="1995">
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-birthMonth">月</label>
          <input class="tpa-input" id="tpa-f-birthMonth" type="text" inputmode="numeric" value="${escapeHtml(prof.birthMonth)}" placeholder="4">
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-birthDay">日</label>
          <input class="tpa-input" id="tpa-f-birthDay" type="text" inputmode="numeric" value="${escapeHtml(prof.birthDay)}" placeholder="15">
        </div>
      </div>

      <div class="tpa-row">
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-gender">性別（任意）</label>
          <select class="tpa-select" id="tpa-f-gender">
            <option value="" ${prof.gender === '' ? 'selected' : ''}>指定なし</option>
            <option value="female" ${prof.gender === 'female' ? 'selected' : ''}>女性</option>
            <option value="male" ${prof.gender === 'male' ? 'selected' : ''}>男性</option>
            <option value="other" ${prof.gender === 'other' ? 'selected' : ''}>その他</option>
            <option value="no_answer" ${prof.gender === 'no_answer' ? 'selected' : ''}>回答しない</option>
          </select>
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-memberId">FC会員番号等（任意）</label>
          <input class="tpa-input" id="tpa-f-memberId" type="text" value="${escapeHtml(prof.memberId)}" placeholder="任意">
        </div>
      </div>

      <div class="tpa-field">
        <label class="tpa-label" for="tpa-f-inquiryPassword">申込状況照会用パスワード（va.pia.jp特設受付用・任意）</label>
        <input class="tpa-input" id="tpa-f-inquiryPassword" type="password" autocomplete="off" value="${escapeHtml(prof.inquiryPassword || '')}" placeholder="半角英数字6〜16文字（空欄でも可）">
        <div class="tpa-muted" style="margin-top:3px;">※非会員特設受付の当落確認用パスワードのみ対象（通常のぴあログインパスワード欄には入力されません）</div>
      </div>

      <div class="tpa-row">
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-lastNameRomaji">姓（ローマ字・任意）</label>
          <input class="tpa-input" id="tpa-f-lastNameRomaji" type="text" value="${escapeHtml(prof.lastNameRomaji)}" placeholder="YAMADA">
        </div>
        <div class="tpa-col">
          <label class="tpa-label" for="tpa-f-firstNameRomaji">名（ローマ字・任意）</label>
          <input class="tpa-input" id="tpa-f-firstNameRomaji" type="text" value="${escapeHtml(prof.firstNameRomaji)}" placeholder="HANAKO">
        </div>
      </div>

      <div class="tpa-card" style="margin-top:10px;">
        <div class="tpa-card-title">カスタム項目（アンケート用・任意）</div>
        <div id="tpa-custom-list">${customRowsHtml || '<div class="tpa-muted" style="margin-bottom:8px;">よく使う項目（緊急連絡先・ニックネームなど）を追加できます</div>'}</div>
        <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-add-custom-btn">＋ カスタム項目を追加</button>
      </div>

      <div style="display:flex; gap:8px; margin-bottom:14px;">
        <button type="button" class="tpa-btn tpa-btn-primary" id="tpa-save-profile-btn">💾 この内容を保存</button>
        ${store.profiles.length > 1 ? `<button type="button" class="tpa-btn tpa-btn-danger" style="width:auto; padding:0 14px;" id="tpa-del-profile-btn">削除</button>` : ''}
      </div>

      <div class="tpa-divider"></div>
      <div class="tpa-card">
        <div class="tpa-card-title">⚙ 動作設定</div>
        <div class="tpa-toggle-row">
          <div class="tpa-toggle-text">
            <div class="tpa-toggle-title">ページ表示時に自動入力する</div>
            <div class="tpa-toggle-desc">ONにすると入力欄がある画面を開いたときに空欄へ自動入力します（同行者専用画面では誤入力防止のため確認表示します）</div>
          </div>
          <button type="button" role="switch" aria-checked="${store.settings.autoFillOnLoad ? 'true' : 'false'}" class="tpa-switch ${store.settings.autoFillOnLoad ? 'on' : ''}" id="tpa-s-autoFillOnLoad">${store.settings.autoFillOnLoad ? 'ON' : 'OFF'}</button>
        </div>
        <div class="tpa-toggle-row">
          <div class="tpa-toggle-text">
            <div class="tpa-toggle-title">既に入力済みの欄も上書きする</div>
            <div class="tpa-toggle-desc">通常はOFF推奨（ぴあ会員の初期表示値を消さないため）</div>
          </div>
          <button type="button" role="switch" aria-checked="${store.settings.overwriteExisting ? 'true' : 'false'}" class="tpa-switch ${store.settings.overwriteExisting ? 'on' : ''}" id="tpa-s-overwriteExisting">${store.settings.overwriteExisting ? 'ON' : 'OFF'}</button>
        </div>
        <div class="tpa-toggle-row">
          <div class="tpa-toggle-text">
            <div class="tpa-toggle-title">「全角」指定の住所を自動変換</div>
            <div class="tpa-toggle-desc">番地「1-2-3」を「１－２－３」へ自動調整</div>
          </div>
          <button type="button" role="switch" aria-checked="${store.settings.autoFullWidthAddress ? 'true' : 'false'}" class="tpa-switch ${store.settings.autoFullWidthAddress ? 'on' : ''}" id="tpa-s-autoFullWidthAddress">${store.settings.autoFullWidthAddress ? 'ON' : 'OFF'}</button>
        </div>
        <div class="tpa-toggle-row">
          <div class="tpa-toggle-text">
            <div class="tpa-toggle-title">郵便番号の自動検索ボタンを押す</div>
            <div class="tpa-toggle-desc">特設受付(va.pia.jp等)で郵便番号入力後に住所自動補完ボタンを自動で押します</div>
          </div>
          <button type="button" role="switch" aria-checked="${store.settings.autoClickZipSearch ? 'true' : 'false'}" class="tpa-switch ${store.settings.autoClickZipSearch ? 'on' : ''}" id="tpa-s-autoClickZipSearch">${store.settings.autoClickZipSearch ? 'ON' : 'OFF'}</button>
        </div>
      </div>

      <div class="tpa-card">
        <div class="tpa-card-title">📱💻 PC⇔スマホ データ移行・バックアップ</div>
        <div class="tpa-muted" style="margin-bottom:8px;">
          Windowsで登録したプロフィールをAndroidへ移すときに便利です（JSON文字列をコピーしてLINEメモ等で送れます）。
        </div>
        <div class="tpa-row">
          <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-export-btn">📤 データをコピー</button>
          <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-import-toggle-btn">📥 データを読込</button>
        </div>
        <div id="tpa-import-area" style="display:none; margin-top:8px;">
          <textarea class="tpa-textarea" id="tpa-import-text" rows="4" placeholder="ここに書き出したJSONを貼り付けてください"></textarea>
          <button type="button" class="tpa-btn tpa-btn-primary tpa-btn-sm" style="margin-top:6px;" id="tpa-import-apply-btn">読み込んで保存する</button>
        </div>
      </div>
    `;
  }

  function renderMemosTab() {
    const memos = Array.isArray(store.memos) ? store.memos : [];
    const isEditing = Boolean(editingMemoId);
    let draft = memoDraft;
    if (isEditing && !draft) {
      if (editingMemoId === '__new__') {
        draft = createEmptyMemo({ inquiryUrl: (window.location && window.location.href) || '' });
      } else {
        const found = memos.find(m => m.id === editingMemoId);
        draft = found ? Object.assign({}, found) : createEmptyMemo();
      }
      memoDraft = draft;
    }

    let html = `
      <div class="tpa-notice info">
        申込完了画面の<strong>受付番号・当落発表日</strong>をこのツール内の一覧に保存できます。<br>
        保存した控えはワンタップで <strong>Google Keep / LINE へ共有</strong>・<strong>Googleカレンダーへ予定登録</strong>（アカウント連携不要）できます。
      </div>
    `;

    if (isEditing) {
      html += `
        <div class="tpa-card">
          <div class="tpa-card-title">${editingMemoId === '__new__' ? '📝 新しい申込控えを登録' : '✏️ 申込控えを編集'}</div>
          <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-memo-autoextract-btn" style="margin-bottom:10px;">
            🔍 このページから公演名・受付番号・当落日を自動読取
          </button>

          <div class="tpa-field">
            <label class="tpa-label" for="tpa-m-title">公演名・イベント名</label>
            <input class="tpa-input" id="tpa-m-title" type="text" value="${escapeHtml(draft.title)}" placeholder="例：〇〇ツアー2027 東京公演">
          </div>

          <div class="tpa-field">
            <label class="tpa-label" for="tpa-m-receiptNo">申込受付番号 / 予約番号（任意）</label>
            <input class="tpa-input" id="tpa-m-receiptNo" type="text" value="${escapeHtml(draft.receiptNo)}" placeholder="例：1234-5678-9012">
          </div>

          <div class="tpa-row">
            <div class="tpa-col">
              <label class="tpa-label" for="tpa-m-resultDate">当落発表日（任意）</label>
              <input class="tpa-input" id="tpa-m-resultDate" type="date" value="${escapeHtml(draft.resultDate)}">
            </div>
            <div class="tpa-col">
              <label class="tpa-label" for="tpa-m-resultTime">発表時刻（任意）</label>
              <input class="tpa-input" id="tpa-m-resultTime" type="time" value="${escapeHtml(draft.resultTime)}">
            </div>
          </div>

          <div class="tpa-field">
            <label class="tpa-label" for="tpa-m-paymentDeadline">入金期限（任意）</label>
            <input class="tpa-input" id="tpa-m-paymentDeadline" type="date" value="${escapeHtml(draft.paymentDeadline)}">
          </div>

          <div class="tpa-field">
            <label class="tpa-label" for="tpa-m-note">メモ（枚数・同行者・照会PWのヒント等）</label>
            <textarea class="tpa-textarea" id="tpa-m-note" rows="2" placeholder="例：2枚・同行者A・セブン発券">${escapeHtml(draft.note)}</textarea>
          </div>

          <div class="tpa-field">
            <label class="tpa-label" for="tpa-m-inquiryUrl">申込・照会ページURL（任意）</label>
            <input class="tpa-input" id="tpa-m-inquiryUrl" type="url" value="${escapeHtml(draft.inquiryUrl)}" placeholder="https://...">
          </div>

          <div class="tpa-row" style="margin-bottom:0;">
            <button type="button" class="tpa-btn tpa-btn-primary tpa-btn-sm" id="tpa-memo-save-btn">💾 一覧に保存</button>
            <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-memo-cancel-btn">キャンセル</button>
          </div>
        </div>
      `;
    } else {
      html += `
        <div class="tpa-row" style="margin-bottom:12px;">
          <button type="button" class="tpa-btn tpa-btn-primary tpa-btn-sm" id="tpa-memo-new-extract-btn">🔍 このページから控え作成</button>
          <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" id="tpa-memo-new-btn">＋ 手動で追加</button>
        </div>
      `;
    }

    if (memos.length === 0) {
      html += `
        <div class="tpa-card">
          <div class="tpa-muted" style="text-align:center; padding:8px 0;">
            まだ保存された申込控えはありません。<br>
            申込完了画面で「🔍 このページから控え作成」を押すと簡単に記録できます。
          </div>
        </div>
      `;
      return html;
    }

    html += `<div class="tpa-card-title">保存済みの申込控え（${memos.length}件）</div>`;

    memos.forEach(m => {
      const calResultUrl = buildGoogleCalendarUrl(m, 'result');
      const calPayUrl = m.paymentDeadline ? buildGoogleCalendarUrl(m, 'payment') : '';
      const lineUrl = buildLineShareUrl(m);
      const savedDateLabel = m.createdAt ? String(m.createdAt).slice(0, 10).replace(/-/g, '/') : '';
      const resultDtText = m.resultDate
        ? m.resultDate.replace(/-/g, '/') + (m.resultTime ? ` ${m.resultTime}` : '')
        : '';

      html += `
        <div class="tpa-card" data-memo-card="${escapeHtml(m.id)}">
          <div class="tpa-memo-title">${escapeHtml(m.title || '（公演名未設定）')}</div>
          ${m.receiptNo ? `
            <div class="tpa-memo-meta">
              受付番号：
              <button type="button" class="tpa-memo-code" data-memo-copy-code="${escapeHtml(m.id)}" title="タップして受付番号をコピー">
                ${escapeHtml(m.receiptNo)} <span>📋</span>
              </button>
            </div>
          ` : ''}
          ${resultDtText ? `<div class="tpa-memo-meta">🎯 当落発表：<strong>${escapeHtml(resultDtText)}</strong></div>` : ''}
          ${m.paymentDeadline ? `<div class="tpa-memo-meta">💰 入金期限：<strong>${escapeHtml(m.paymentDeadline.replace(/-/g, '/'))}</strong></div>` : ''}
          ${m.note ? `<div class="tpa-memo-meta">📝 ${escapeHtml(m.note)}</div>` : ''}
          ${m.inquiryUrl && /^https?:\/\//i.test(m.inquiryUrl) ? `<div class="tpa-muted" style="margin-top:2px;">🔗 <a href="${escapeHtml(m.inquiryUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb; text-decoration:underline;">照会ページを開く</a></div>` : ''}
          ${savedDateLabel ? `<div class="tpa-muted" style="margin-top:4px;">保存日: ${escapeHtml(savedDateLabel)}</div>` : ''}

          <div class="tpa-memo-actions">
            <button type="button" class="tpa-btn tpa-btn-secondary tpa-btn-sm" data-memo-share="${escapeHtml(m.id)}">
              📤 Keep等で共有
            </button>
            <a class="tpa-btn tpa-btn-line tpa-btn-sm" href="${escapeHtml(lineUrl)}" target="_blank" rel="noopener noreferrer">
              💬 LINEへ送る
            </a>
            <a class="tpa-btn tpa-btn-cal tpa-btn-sm" href="${escapeHtml(calResultUrl)}" target="_blank" rel="noopener noreferrer">
              📅 当落をカレンダー登録
            </a>
            ${calPayUrl ? `
              <a class="tpa-btn tpa-btn-cal tpa-btn-sm" href="${escapeHtml(calPayUrl)}" target="_blank" rel="noopener noreferrer">
                💰 入金期限を登録
              </a>
            ` : ''}
          </div>

          <div class="tpa-memo-subactions">
            <button type="button" class="tpa-btn tpa-btn-secondary" data-memo-copy-all="${escapeHtml(m.id)}">📋 コピー</button>
            <button type="button" class="tpa-btn tpa-btn-secondary" data-memo-edit="${escapeHtml(m.id)}">✏️ 編集</button>
            <button type="button" class="tpa-btn tpa-btn-danger" data-memo-del="${escapeHtml(m.id)}">🗑 削除</button>
          </div>
        </div>
      `;
    });

    return html;
  }

  function readMemoForm(body) {
    const val = id => {
      const el = body.querySelector(`#${id}`);
      return el ? el.value.trim() : '';
    };
    return {
      title: val('tpa-m-title'),
      receiptNo: val('tpa-m-receiptNo'),
      resultDate: val('tpa-m-resultDate'),
      resultTime: val('tpa-m-resultTime'),
      paymentDeadline: val('tpa-m-paymentDeadline'),
      note: val('tpa-m-note'),
      inquiryUrl: val('tpa-m-inquiryUrl'),
    };
  }

  function bindMemosTabEvents(body) {
    const newBtn = body.querySelector('#tpa-memo-new-btn');
    if (newBtn) {
      newBtn.addEventListener('click', () => {
        editingMemoId = '__new__';
        memoDraft = createEmptyMemo({ inquiryUrl: (window.location && window.location.href) || '' });
        renderPanelBody();
      });
    }

    const newExtractBtn = body.querySelector('#tpa-memo-new-extract-btn');
    if (newExtractBtn) {
      newExtractBtn.addEventListener('click', () => {
        const extracted = extractApplicationMemoFromPage(document);
        editingMemoId = '__new__';
        memoDraft = createEmptyMemo(extracted);
        renderPanelBody();
        const hits = [extracted.title, extracted.receiptNo, extracted.resultDate, extracted.paymentDeadline].filter(Boolean).length;
        showToast(hits > 0 ? `🔍 ページから${hits}項目を読み取りました。確認して保存してください` : '自動取得できる項目が見つかりませんでした。手動で入力できます');
      });
    }

    const autoExtractBtn = body.querySelector('#tpa-memo-autoextract-btn');
    if (autoExtractBtn) {
      autoExtractBtn.addEventListener('click', () => {
        const current = readMemoForm(body);
        const extracted = extractApplicationMemoFromPage(document);
        memoDraft = Object.assign({}, memoDraft || createEmptyMemo(), {
          title: extracted.title || current.title,
          receiptNo: extracted.receiptNo || current.receiptNo,
          resultDate: extracted.resultDate || current.resultDate,
          resultTime: extracted.resultTime || current.resultTime,
          paymentDeadline: extracted.paymentDeadline || current.paymentDeadline,
          inquiryUrl: extracted.inquiryUrl || current.inquiryUrl,
          note: current.note,
        });
        renderPanelBody();
        showToast('🔍 ページから読み取りました（内容を確認して保存してください）');
      });
    }

    const saveMemoBtn = body.querySelector('#tpa-memo-save-btn');
    if (saveMemoBtn) {
      saveMemoBtn.addEventListener('click', () => {
        const fields = readMemoForm(body);
        if (!fields.title && !fields.receiptNo && !fields.note) {
          showToast('公演名・受付番号・メモのいずれかを入力してください');
          return;
        }
        if (!Array.isArray(store.memos)) store.memos = [];
        if (editingMemoId === '__new__') {
          const item = createEmptyMemo(fields);
          store.memos.unshift(item);
        } else {
          const idx = store.memos.findIndex(m => m.id === editingMemoId);
          if (idx >= 0) {
            store.memos[idx] = Object.assign({}, store.memos[idx], fields);
          } else {
            store.memos.unshift(createEmptyMemo(fields));
          }
        }
        editingMemoId = null;
        memoDraft = null;
        saveStore();
        renderPanelBody();
        showToast('💾 申込控えを保存しました！');
      });
    }

    const cancelMemoBtn = body.querySelector('#tpa-memo-cancel-btn');
    if (cancelMemoBtn) {
      cancelMemoBtn.addEventListener('click', () => {
        editingMemoId = null;
        memoDraft = null;
        renderPanelBody();
      });
    }

    body.querySelectorAll('[data-memo-copy-code]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const m = (store.memos || []).find(x => x.id === btn.dataset.memoCopyCode);
        if (!m || !m.receiptNo) return;
        const ok = await copyTextSafe(m.receiptNo);
        showToast(ok ? `受付番号「${m.receiptNo}」をコピーしました` : `受付番号: ${m.receiptNo}`);
      });
    });

    body.querySelectorAll('[data-memo-share]').forEach(btn => {
      btn.addEventListener('click', () => {
        const m = (store.memos || []).find(x => x.id === btn.dataset.memoShare);
        if (m) shareMemoToApps(m);
      });
    });

    body.querySelectorAll('[data-memo-copy-all]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const m = (store.memos || []).find(x => x.id === btn.dataset.memoCopyAll);
        if (!m) return;
        const ok = await copyTextSafe(formatMemoShareText(m));
        showToast(ok ? '📋 控え全文をコピーしました！Google KeepやLINEに貼れます' : 'コピーに失敗しました');
      });
    });

    body.querySelectorAll('[data-memo-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        const m = (store.memos || []).find(x => x.id === btn.dataset.memoEdit);
        if (!m) return;
        editingMemoId = m.id;
        memoDraft = Object.assign({}, m);
        renderPanelBody();
      });
    });

    body.querySelectorAll('[data-memo-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const m = (store.memos || []).find(x => x.id === btn.dataset.memoDel);
        if (!m) return;
        if (!window.confirm(`「${m.title || m.receiptNo || 'この控え'}」を削除しますか？`)) return;
        store.memos = (store.memos || []).filter(x => x.id !== m.id);
        if (editingMemoId === m.id) {
          editingMemoId = null;
          memoDraft = null;
        }
        saveStore();
        renderPanelBody();
        showToast('申込控えを削除しました');
      });
    });
  }

  function renderPanelBody() {
    if (!uiRoot) return;
    const body = uiById('tpa-body');
    if (!body) return;

    uiRoot.querySelectorAll('.tpa-tab').forEach(tabEl => {
      tabEl.classList.toggle('active', tabEl.dataset.tab === currentTab);
    });

    if (currentTab === 'fill') {
      body.innerHTML = renderFillTab();
      bindFillTabEvents(body);
    } else if (currentTab === 'chips') {
      body.innerHTML = renderChipsTab();
      bindChipsTabEvents(body);
    } else if (currentTab === 'memos') {
      body.innerHTML = renderMemosTab();
      bindMemosTabEvents(body);
    } else {
      body.innerHTML = renderSettingsTab();
      bindSettingsTabEvents(body);
    }
  }

  function bindFillTabEvents(body) {
    body.querySelectorAll('[data-select-profile]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.activeProfileId = btn.dataset.selectProfile;
        saveStore();
        renderPanelBody();
      });
    });

    const gotoSettings = body.querySelector('#tpa-goto-settings');
    if (gotoSettings) {
      gotoSettings.addEventListener('click', () => {
        currentTab = 'settings';
        editingProfileId = store.activeProfileId;
        renderPanelBody();
      });
    }

    const quickAdd = body.querySelector('#tpa-quick-add-profile');
    if (quickAdd) {
      quickAdd.addEventListener('click', () => {
        const newProf = createEmptyProfile(null, `同行者${store.profiles.length}`);
        store.profiles.push(newProf);
        editingProfileId = newProf.id;
        saveStore();
        currentTab = 'settings';
        renderPanelBody();
        showToast('新しいプロフィールを作成しました。情報を入力して保存してください。');
      });
    }

    body.querySelectorAll('[data-role-select]').forEach(sel => {
      sel.addEventListener('change', () => {
        roleSelections[sel.dataset.roleSelect] = sel.value;
      });
    });

    const fillMultiBtn = body.querySelector('#tpa-fill-multi-btn');
    if (fillMultiBtn) {
      fillMultiBtn.addEventListener('click', async () => {
        const map = {};
        Object.keys(roleSelections).forEach(rk => {
          const prof = store.profiles.find(p => p.id === roleSelections[rk]);
          if (prof) map[rk] = prof;
        });
        const res = await executeFill({ roleProfileMap: map, overwrite: store.settings.overwriteExisting });
        closePanel();
        notifyFillResult(res);
      });
    }

    const fillSingleBtn = body.querySelector('#tpa-fill-single-btn');
    if (fillSingleBtn) {
      fillSingleBtn.addEventListener('click', async () => {
        const res = await executeFill({ fallbackProfile: getActiveProfile(), overwrite: store.settings.overwriteExisting });
        closePanel();
        notifyFillResult(res);
      });
    }

    const fillOverwriteBtn = body.querySelector('#tpa-fill-overwrite-btn');
    if (fillOverwriteBtn) {
      fillOverwriteBtn.addEventListener('click', async () => {
        const res = await executeFill({ fallbackProfile: getActiveProfile(), overwrite: true });
        closePanel();
        notifyFillResult(res);
      });
    }

    const openChipsBtn = body.querySelector('#tpa-open-chips-btn');
    if (openChipsBtn) {
      openChipsBtn.addEventListener('click', () => {
        currentTab = 'chips';
        renderPanelBody();
      });
    }

    const rescanBtn = body.querySelector('#tpa-rescan-btn');
    if (rescanBtn) {
      rescanBtn.addEventListener('click', () => {
        updateLauncherBadge();
        renderPanelBody();
        showToast('ページを再スキャンしました');
      });
    }
  }

  function bindChipsTabEvents(body) {
    body.querySelectorAll('[data-select-profile]').forEach(btn => {
      btn.addEventListener('click', () => {
        store.activeProfileId = btn.dataset.selectProfile;
        saveStore();
        renderPanelBody();
      });
    });

    const chips = buildChipsForProfile(getActiveProfile());
    body.querySelectorAll('[data-chip-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const chip = chips[parseInt(btn.dataset.chipIdx, 10)];
        if (!chip) return;
        if (lastFocusedInput && document.contains(lastFocusedInput) && !lastFocusedInput.disabled && !lastFocusedInput.readOnly) {
          setNativeInputValue(lastFocusedInput, chip.v);
          highlightElement(lastFocusedInput);
          showToast(`「${chip.k}」を入力しました`);
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(chip.v).then(
            () => showToast(`「${chip.k}」をコピーしました（欄に貼り付けてください）`),
            () => showToast(`値: ${chip.v}`)
          );
        } else {
          showToast(`先に入力したい欄をタップしてください`);
        }
      });
    });
  }

  function readSettingsFormIntoProfile(body, prof) {
    const val = id => {
      const el = body.querySelector(`#${id}`);
      return el ? el.value.trim() : '';
    };
    prof.label = val('tpa-f-label') || prof.label || '本人';
    prof.lastName = val('tpa-f-lastName');
    prof.firstName = val('tpa-f-firstName');
    prof.lastNameKana = val('tpa-f-lastNameKana');
    prof.firstNameKana = val('tpa-f-firstNameKana');
    prof.lastNameRomaji = val('tpa-f-lastNameRomaji');
    prof.firstNameRomaji = val('tpa-f-firstNameRomaji');
    prof.tel = val('tpa-f-tel');
    prof.email = val('tpa-f-email');
    prof.postalCode = val('tpa-f-postalCode');
    prof.prefecture = val('tpa-f-prefecture');
    prof.city = val('tpa-f-city');
    prof.address1 = val('tpa-f-address1');
    prof.building = val('tpa-f-building');
    prof.birthYear = val('tpa-f-birthYear');
    prof.birthMonth = val('tpa-f-birthMonth');
    prof.birthDay = val('tpa-f-birthDay');
    prof.gender = val('tpa-f-gender');
    prof.memberId = val('tpa-f-memberId');
    prof.inquiryPassword = val('tpa-f-inquiryPassword');

    const customRows = Array.from(body.querySelectorAll('[data-custom-row]'));
    prof.customFields = customRows.map(row => {
      const k = row.querySelector('[data-cf-key]')?.value.trim() || '';
      const v = row.querySelector('[data-cf-val]')?.value.trim() || '';
      return { key: k, value: v };
    }).filter(cf => cf.key || cf.value);
  }

  function bindSettingsTabEvents(body) {
    const prof = store.profiles.find(p => p.id === editingProfileId) || store.profiles[0];

    body.querySelectorAll('[data-edit-profile]').forEach(btn => {
      btn.addEventListener('click', () => {
        editingProfileId = btn.dataset.editProfile;
        renderPanelBody();
      });
    });

    const addProfBtn = body.querySelector('#tpa-add-profile-btn');
    if (addProfBtn) {
      addProfBtn.addEventListener('click', () => {
        const newProf = createEmptyProfile(null, `同行者${store.profiles.length}`);
        store.profiles.push(newProf);
        editingProfileId = newProf.id;
        saveStore();
        renderPanelBody();
        showToast('プロフィールを追加しました');
      });
    }

    const addCustomBtn = body.querySelector('#tpa-add-custom-btn');
    if (addCustomBtn) {
      addCustomBtn.addEventListener('click', () => {
        readSettingsFormIntoProfile(body, prof);
        prof.customFields.push({ key: '', value: '' });
        renderPanelBody();
      });
    }

    body.querySelectorAll('[data-cf-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        readSettingsFormIntoProfile(body, prof);
        const idx = parseInt(btn.dataset.cfDel, 10);
        prof.customFields.splice(idx, 1);
        renderPanelBody();
      });
    });

    const saveBtn = body.querySelector('#tpa-save-profile-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        readSettingsFormIntoProfile(body, prof);
        // セイ・メイにひらがな/半角カナがあれば自動で全角カタカナへ整形
        if (prof.lastNameKana) prof.lastNameKana = toFullWidthKatakana(prof.lastNameKana);
        if (prof.firstNameKana) prof.firstNameKana = toFullWidthKatakana(prof.firstNameKana);
        // 申込状況照会用パスワードが入力されている場合のみ形式チェック（半角英数字6〜16文字）
        if (prof.inquiryPassword && !/^[A-Za-z0-9]{6,16}$/.test(prof.inquiryPassword)) {
          showToast('⚠ 申込状況照会用パスワードは半角英数字6〜16文字で入力してください', 4200);
          return;
        }
        store.activeProfileId = prof.id;
        saveStore();
        renderPanelBody();
        showToast(`「${prof.label}」を保存しました！`);
      });
    }

    const delBtn = body.querySelector('#tpa-del-profile-btn');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        if (store.profiles.length <= 1) return;
        if (!window.confirm(`プロフィール「${prof.label}」を削除しますか？`)) return;
        store.profiles = store.profiles.filter(p => p.id !== prof.id);
        store.activeProfileId = store.profiles[0].id;
        editingProfileId = store.profiles[0].id;
        saveStore();
        renderPanelBody();
        showToast('プロフィールを削除しました');
      });
    }

    // 動作設定トグル（ホストサイトのcheckbox CSS干渉を避ける独自ON/OFFスイッチ）
    const bindToggle = (id, key) => {
      const btn = body.querySelector(`#${id}`);
      if (btn) {
        btn.addEventListener('click', () => {
          const next = !store.settings[key];
          store.settings[key] = next;
          btn.classList.toggle('on', next);
          btn.setAttribute('aria-checked', next ? 'true' : 'false');
          btn.textContent = next ? 'ON' : 'OFF';
          saveStore();
          showToast(next ? 'ON に変更しました' : 'OFF に変更しました');
        });
      }
    };
    bindToggle('tpa-s-autoFillOnLoad', 'autoFillOnLoad');
    bindToggle('tpa-s-overwriteExisting', 'overwriteExisting');
    bindToggle('tpa-s-autoFullWidthAddress', 'autoFullWidthAddress');
    bindToggle('tpa-s-autoClickZipSearch', 'autoClickZipSearch');

    // エクスポート・インポート
    const exportBtn = body.querySelector('#tpa-export-btn');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        const json = JSON.stringify(store, null, 2);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(json).then(
            () => showToast('設定データをコピーしました！別端末で貼り付けて読み込めます'),
            () => showImportAreaWithValue(body, json)
          );
        } else {
          showImportAreaWithValue(body, json);
        }
      });
    }

    const importToggleBtn = body.querySelector('#tpa-import-toggle-btn');
    if (importToggleBtn) {
      importToggleBtn.addEventListener('click', () => {
        const area = body.querySelector('#tpa-import-area');
        if (area) area.style.display = area.style.display === 'none' ? 'block' : 'none';
      });
    }

    const importApplyBtn = body.querySelector('#tpa-import-apply-btn');
    if (importApplyBtn) {
      importApplyBtn.addEventListener('click', () => {
        const text = body.querySelector('#tpa-import-text')?.value.trim() || '';
        if (!text) {
          showToast('JSONテキストを貼り付けてください');
          return;
        }
        try {
          const parsed = JSON.parse(text);
          if (!parsed || !Array.isArray(parsed.profiles)) {
            throw new Error('Invalid format');
          }
          store = normalizeStore(parsed);
          editingProfileId = store.activeProfileId;
          saveStore();
          renderPanelBody();
          showToast(`${store.profiles.length}件のプロフィールを読み込みました！`);
        } catch (_) {
          showToast('読み込みに失敗しました。コピーした文字が欠けていないか確認してください。', 4000);
        }
      });
    }
  }

  function showImportAreaWithValue(body, text) {
    const area = body.querySelector('#tpa-import-area');
    const ta = body.querySelector('#tpa-import-text');
    if (area && ta) {
      area.style.display = 'block';
      ta.value = text;
      ta.select();
      showToast('テキスト欄に表示しました。全選択してコピーしてください');
    }
  }

  function notifyFillResult(res) {
    if (res.filledCount > 0) {
      showToast(`✅ ${res.filledCount}箇所に入力しました（内容を確認してください）`, 3500);
    } else if (res.skippedExistingCount > 0) {
      showToast(`すでに入力済みの欄ばかりでした（上書きしたい場合は「上書きして再入力」を使用）`, 3500);
    } else {
      showToast(`入力できる空欄が見つかりませんでした（「個別入力」タブも使えます）`, 3500);
    }
  }

  function openPanel(tab) {
    if (tab) currentTab = tab;
    panelOpen = true;
    if (!uiRoot) return;
    uiById('tpa-backdrop')?.classList.add('open');
    uiById('tpa-panel')?.classList.add('open');
    renderPanelBody();
  }

  function closePanel() {
    panelOpen = false;
    if (!uiRoot) return;
    uiById('tpa-backdrop')?.classList.remove('open');
    uiById('tpa-panel')?.classList.remove('open');
  }

  function mountUI() {
    if (document.getElementById('tpa-root') || !document.body) return;
    uiRoot = document.createElement('div');
    uiRoot.id = 'tpa-root';

    const site = getSiteProfile();
    uiRoot.innerHTML = `
      <style id="tpa-styles">${buildStyles()}</style>
      <button type="button" id="tpa-launcher" class="tpa-launcher" title="チケット入力補助を開く">
        <span>🎫</span>
        <span id="tpa-launcher-label">入力補助</span>
        <span id="tpa-badge" class="tpa-badge" style="display:none;">0</span>
      </button>

      <div id="tpa-backdrop" class="tpa-backdrop"></div>
      <div id="tpa-panel" class="tpa-panel" role="dialog" aria-label="チケット入力補助">
        <div class="tpa-header">
          <div class="tpa-header-title">🎫 入力補助 <span style="font-size:11px; opacity:0.85; font-weight:500;">(${escapeHtml(site.name)})</span></div>
          <div class="tpa-header-actions">
            <button type="button" class="tpa-icon-btn" id="tpa-min-btn" title="ボタンを小さく畳む">小さく</button>
            <button type="button" class="tpa-icon-btn" id="tpa-close-btn">✕ 閉じる</button>
          </div>
        </div>
        <div class="tpa-tabs">
          <button type="button" class="tpa-tab active" data-tab="fill">✨ 一括</button>
          <button type="button" class="tpa-tab" data-tab="chips">👆 個別</button>
          <button type="button" class="tpa-tab" data-tab="memos">📋 控え</button>
          <button type="button" class="tpa-tab" data-tab="settings">⚙ 設定</button>
        </div>
        <div id="tpa-body" class="tpa-body"></div>
      </div>

      <div id="tpa-toast" class="tpa-toast"></div>
    `;

    document.body.appendChild(uiRoot);

    // サイト側のグローバルキーイベントが設定入力や文字削除へ干渉するのを防ぐ
    const panelEl = uiById('tpa-panel');
    if (panelEl) {
      ['keydown', 'keyup', 'keypress', 'beforeinput', 'input'].forEach(evName => {
        panelEl.addEventListener(evName, e => e.stopPropagation());
      });
    }

    // ランチャーのドラッグ移動＆タップ判定（Androidタッチ・PCマウス両対応）
    const launcher = uiById('tpa-launcher');
    if (!launcher) return;
    let dragStartY = 0;
    let dragStartBottom = 22;
    let isDragging = false;
    let moved = false;

    const onPointerDown = e => {
      isDragging = true;
      moved = false;
      dragStartY = e.clientY;
      dragStartBottom = store.settings.launcherBottomPx || 22;
      if (launcher.setPointerCapture && e.pointerId !== undefined) {
        try { launcher.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      }
    };
    const onPointerMove = e => {
      if (!isDragging) return;
      const dy = dragStartY - e.clientY;
      if (Math.abs(dy) > 6) moved = true;
      if (moved) {
        const nextBottom = Math.max(12, Math.min(window.innerHeight - 60, dragStartBottom + dy));
        launcher.style.bottom = `${nextBottom}px`;
        store.settings.launcherBottomPx = Math.round(nextBottom);
      }
    };
    const onPointerUp = () => {
      if (!isDragging) return;
      isDragging = false;
      if (moved) {
        saveStore();
      } else {
        openPanel();
      }
    };

    launcher.addEventListener('pointerdown', onPointerDown);
    launcher.addEventListener('pointermove', onPointerMove);
    launcher.addEventListener('pointerup', onPointerUp);
    launcher.addEventListener('pointercancel', () => { isDragging = false; });

    uiById('tpa-backdrop')?.addEventListener('click', closePanel);
    uiById('tpa-close-btn')?.addEventListener('click', closePanel);
    uiById('tpa-min-btn')?.addEventListener('click', () => {
      store.settings.launcherMinimized = !store.settings.launcherMinimized;
      saveStore();
      updateLauncherBadge();
      closePanel();
      showToast(store.settings.launcherMinimized ? 'ボタンを画面端に小さく畳みました' : 'ボタンを通常サイズに戻しました');
    });

    uiRoot.querySelectorAll('.tpa-tab').forEach(tabEl => {
      tabEl.addEventListener('click', () => {
        currentTab = tabEl.dataset.tab;
        renderPanelBody();
      });
    });

    updateLauncherBadge();
  }

  // =========================================================================
  // 7. 自動検知・SPA遷移対応・自動入力（任意ON時）
  // =========================================================================
  let lastAutoFilledUrl = '';
  let scanDebounceTimer = null;

  async function handlePageReadyOrMutated() {
    updateLauncherBadge();

    if (!store.settings.autoFillOnLoad) return;
    const currentUrl = window.location.href;
    if (lastAutoFilledUrl === currentUrl) return;

    const active = getActiveProfile();
    if (isProfileEmpty(active)) return;

    const fields = scanPageFields(document).filter(f => !f.isLoginForm);
    if (fields.length === 0) return;

    const roles = getDetectedRolesSummary(fields);
    // 同行者専用ページでは、本人の名前を誤って自動入力しないよう通知に留める
    if (roles.length === 1 && roles[0].role === 'companion' && active.id === store.profiles[0].id) {
      lastAutoFilledUrl = currentUrl;
      showToast('👥 同行者の入力欄を検知しました。「🎫 入力補助」からプロフィールを選んで入力できます', 4500);
      return;
    }

    lastAutoFilledUrl = currentUrl;
    const roleProfileMap = {};
    roles.forEach((r, idx) => {
      if (r.role === 'applicant') {
        roleProfileMap[r.roleKey] = store.profiles[0];
      } else if (store.profiles[idx]) {
        roleProfileMap[r.roleKey] = store.profiles[idx];
      }
    });

    const res = await executeFill({
      roleProfileMap: roles.length >= 2 ? roleProfileMap : null,
      fallbackProfile: active,
      overwrite: false,
      skipLoginForm: true,
      staggered: true,
    });
    if (res.filledCount > 0) {
      showToast(`✨ ${res.filledCount}箇所を自動入力しました（内容をご確認ください）`, 4000);
    }
  }

  function startObserver() {
    if (!document.body || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(mutations => {
      const relevant = mutations.some(m => !(uiRoot && uiRoot.contains(m.target)));
      if (!relevant) return;
      if (scanDebounceTimer) clearTimeout(scanDebounceTimer);
      scanDebounceTimer = setTimeout(() => {
        updateLauncherBadge();
        if (store.settings.autoFillOnLoad && lastAutoFilledUrl !== window.location.href) {
          handlePageReadyOrMutated();
        }
      }, 450);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    });
  }

  function init() {
    if (typeof GM_registerMenuCommand === 'function') {
      try {
        GM_registerMenuCommand('🎫 入力補助パネルを開く', () => openPanel('fill'));
        GM_registerMenuCommand('📋 申込控え一覧を開く', () => openPanel('memos'));
        GM_registerMenuCommand('⚙ 個人情報・設定を編集', () => openPanel('settings'));
      } catch (_) {
        // ignore
      }
    }

    mountUI();
    startObserver();
    setTimeout(handlePageReadyOrMutated, 600);
  }

  // テスト用エクスポート（通常ブラウザのユーザースクリプト実行には影響しません）
  if (typeof window !== 'undefined' && window.__TICKET_AUTOFILL_EXPOSE_TEST_API__) {
    window.__TICKET_AUTOFILL_API__ = {
      createEmptyProfile,
      createEmptyMemo,
      toHalfWidthAscii,
      toFullWidthAscii,
      toFullWidthKatakana,
      toHiragana,
      toHalfWidthKatakana,
      splitPhone,
      formatPhoneSingle,
      splitPostal,
      formatPostalSingle,
      formatKana,
      formatAddressText,
      formatMemoShareText,
      buildGoogleCalendarUrl,
      buildLineShareUrl,
      extractApplicationMemoFromPage,
      scanPageFields,
      executeFill,
      getStore: () => store,
      setStore: next => { store = normalizeStore(next); saveStore(); },
      openPanel,
      closePanel,
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
