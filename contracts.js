/* مساعد التعاقدات — كل الإجابات من ملف واحد: data/instructions.json
   المحرك: مطابقة كلمات مفتاحية + موضوعات (بدون أي تخمين من خارج الملف). */
(function () {
  "use strict";

  var DATA = null;
  var TOPICS = {};           // topic_id -> [normalized keyword phrases]
  var CONCEPTS = {};         // concept_id -> {label, lead, ask[]}  (data-driven)
  var COMMON = {};           // tokens that appear in most rows (ignored for text matching)
  var VOCAB = {};            // every token the document itself uses
  var KEYVOCAB = {};         // every token used inside the keyword lists
  var ALLOW = {};            // everyday filler words that carry no topic meaning
  var FREQ = {}, NROWS = 1;  // document frequency, used to weight rare words higher
  function idf(t) { return Math.log(1 + NROWS / (1 + (FREQ[t] || 0))); }
  var selectedCompany = null;

  /* ---------- normalisation ---------- */
  var DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
  function norm(s) {
    if (!s) return "";
    return String(s)
      .replace(DIACRITICS, "")
      .replace(/[\u0623\u0625\u0622\u0671]/g, "\u0627")   // أ إ آ -> ا
      .replace(/\u0649/g, "\u064A")                        // ى -> ي
      .replace(/\u0626/g, "\u064A")                        // ئ -> ي
      .replace(/\u0624/g, "\u0648")                        // ؤ -> و
      .replace(/\u0629/g, "\u0647")                        // ة -> ه
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .toLowerCase();
  }

  var STOP = ("من في على عن الى الي مع ايه هو هي ان انا انت احنا لو كده كدا ده دي دا اللي التي مش ما لا عند علي كام امتى امتي ليه ليش اذا كان كانت يكون فيه فيها او و ثم كل اي ايوه برضو كمان جدا بس عندي عندنا بتاع بتاعه بخصوص خاص عنه عنها بها به لها له").split(/\s+/);
  var STOP_SET = {};
  STOP.forEach(function (w) { STOP_SET[norm(w)] = 1; });

  function stem(w) {
    if (w.length > 4 && /^(وال|بال|كال|فال|لل|ال)/.test(w)) w = w.replace(/^(وال|بال|كال|فال|لل|ال)/, "");
    if (w.length > 4 && /^(و|ب|ل|ف)/.test(w)) w = w.slice(1);
    if (w.length > 4 && /(ها|هم|هما|نا|كم|كن|ات|ون|ين|يه|ية)$/.test(w)) w = w.replace(/(ها|هم|هما|نا|كم|كن|ات|ون|ين|يه|ية)$/, "");
    if (w.length > 4 && /ه$/.test(w)) w = w.replace(/ه$/, "");
    return w;
  }

  function tokens(s) {
    var out = [], parts = norm(s).split(" "), seen = {};
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i];
      if (!w || w.length < 2) continue;
      if (STOP_SET[w]) continue;
      var st = stem(w);
      if (st.length < 2) continue;
      if (seen[st]) continue;
      seen[st] = 1;
      out.push(st);
    }
    return out;
  }

  /* ---------- topic keywords (how staff actually ask) ---------- */
  var TOPIC_KEYS = {
    rx_ext: ["الروشتة الخارجية", "روشتة خارجية", "روشتة ورق", "روشتة ورقية", "الروشتة الورقية", "خارجية ورق"],
    rx_erx: ["الروشتة الإلكترونية", "الروشتة الالكترونية", "روشتة إلكترونية", "روشتة الكترونية", "روشتة الموبايل", "روشتة على الموبايل"],
    docs: ["اوراق", "ورق", "مستندات", "روشته", "روشته خارجيه", "استماره", "نموذج", "نسخه", "كربونيه", "ارفاق", "جيب معايا", "احضر", "مطلوب ايه", "اطلب ايه", "ايه اللي لازم", "ورق ايه", "الاوراق المطلوبه"],
    validity_dispense: ["صلاحيه الصرف", "صلاحيه الرصف", "صالح كام", "كام يوم", "مده الصرف", "لسه صالح", "منتهي", "منتهيه", "بعد الكشف", "اسبوع", "شهر", "صالحة"],
    card: ["البطاقه الطبيه", "كارنيه", "كارت", "بطاقه", "كارنية", "بطاقة"],
    card_validity: ["صلاحيه البطاقه", "الكارنيه منتهي", "البطاقه منتهيه", "منتهي", "منتهيه", "انتهت", "انتهي", "خلصت", "تجديد", "متجدد", "وثيقه التجديد", "تقارب", "قربت تخلص", "نسبه التحمل", "التحمل", "قيمه التحمل"],
    data_complete: ["بيانات", "ناقص", "ناقصه", "استيفاء", "ختم", "مختوم", "اسم العميل", "تشخيص", "تعديل", "مش مكتمل", "مش كامل"],
    signature: ["توقيع", "امضاء", "يمضي", "امضي", "استلام", "يوقع", "توقيع العميل", "امضاء العميل"],
    no_card: ["مفيش بطاقه", "مش معاه", "نسي", "نسيها", "نسي الكارنيه", "نسي البطاقه", "الكارنيه مش معاه", "البطاقه مش معاه", "من غير كارنيه", "بدون كارنيه", "بدون بطاقه", "مش جايب الكارنيه", "مش لاقي البطاقه", "مش لاقي الكارنيه", "صوره البطاقه", "اصل البطاقه", "سايبها"],
    relative: ["قريب", "قريبه", "اخو", "اخوه", "اخته", "ابن", "ابنه", "والد", "والده", "حد تاني", "شخص تاني", "مش صاحب البطاقه", "وكيل", "قائم بالصرف", "درجه اولي", "الاقارب", "بيرصف لاخوه", "بيصرف لاخوه", "بيصرف لحد تاني", "مش المستفيد", "غير المستفيد"],
    alternative: ["بديل", "مثيل", "بدائل", "مش موجود عندنا", "مش متوفر", "غير متوفر", "مش موجود في الصيدليه", "الصنف مش موجود", "مفيش بديل"],
    unreadable: ["مش واضح", "غير واضح", "الخط", "مقروء", "مش مقروء", "الكتابه مش واضحه"],
    not_listed: ["مش مدرج", "غير مدرج", "مش علي السيستم", "مش موجود في الشركه", "مش مسجل", "الصنف مش مدرج"],
    price_diff: ["فرق سعر", "فرق السعر", "اغلي", "ارخص", "سعر مختلف", "اختلاف سعر", "سعر اعلي", "سعر اقل", "فرق القيمه"],
    concentration: ["تركيز", "التركيز", "تركيزات"],
    dose: ["جرعه", "الجرعه", "كميه", "الكميه", "مده العلاج", "علبه", "علب", "شرايط", "كام علبه", "الوحدات", "تجزئه"],
    diagnosis: ["تشخيص", "التشخيص", "كود التشخيص"],
    serial: ["مسلسل", "الرقم المسلسل", "رقم النموذج", "claim code", "رقم الكشف"],
    approval: ["موافقه مسبقه", "موافقه", "pre approval", "otp", "كود الموافقه"],
    cancel_approval: ["الغاء", "الغاء الموافقه", "حذف الموافقه", "الغاء موافقه"],
    limits: ["حد", "الحد", "اوفر ليمت", "over limit", "exceeding", "حصة المريض", "تحمل زياده", "beneficiary", "تجاوز الحد", "الحد الائتماني", "حصة التامين"],
    pregnancy_dental: ["حمل", "الحمل", "اسنان", "الاسنان", "امومه", "ولاده", "رضاعه", "رضاع"],
    piv: ["piv", "عميل piv"],
    general: ["تكويد", "تعليمات عامه", "طباعه النموذج", "ورق ابيض", "ازاي اسجل العميل"]
  };

  /* ---------- load ---------- */
  /* ---------- gate: the contract text is encrypted; nothing loads before the passcode ---------- */
  var KEYSTORE = "contracts.key";
  function b64(buf) {
    var b = new Uint8Array(buf), out = "";
    for (var i = 0; i < b.length; i++) out += String.fromCharCode(b[i]);
    return btoa(out);
  }
  function unb64(str) {
    var raw = atob(str), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function deriveKey(pass, saltB64) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: unb64(saltB64), iterations: 200000, hash: "SHA-256" },
        base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]
      );
    });
  }
  function openVault(vault, pass) {
    return deriveKey(pass, vault.salt).then(function (key) {
      var raw = unb64(vault.ct);
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(vault.iv) }, key, raw).then(function (plain) {
        return { key: key, data: JSON.parse(new TextDecoder().decode(plain)) };
      });
    });
  }
  function fetchVault() {
    return fetch("vault.json", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("no vault");
      return r.json();
    });
  }
  function showGate(msg) {
    var gate = document.getElementById("gate");
    if (gate) gate.hidden = false;
    var err = document.getElementById("gateErr");
    if (err) err.textContent = msg || "";
    var inp = document.getElementById("pass");
    if (inp) { inp.value = ""; inp.focus(); }
  }
  function hideGate() {
    var gate = document.getElementById("gate");
    if (gate) gate.hidden = true;
  }
  function bootWith(data, keyB64) {
    DATA = data;
    var wrap = document.getElementById("appWrap");
    if (wrap) wrap.hidden = false;
    if (keyB64) { try { sessionStorage.setItem(KEYSTORE, keyB64); } catch (e) {} }
    hideGate();
    prepare();
    render();
  }
  function load() {
    // local test harness / offline copy: plain file next to the page
    return fetch("vault.json", { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("no vault");
        return r.json();
      })
      .then(function (vault) {
        var saved = null;
        try { saved = sessionStorage.getItem(KEYSTORE); } catch (e) {}
        if (!saved) { showGate(""); return null; }
        return crypto.subtle.importKey("raw", unb64(saved), { name: "AES-GCM" }, false, ["decrypt"]).then(function (key) {
          var raw = unb64(vault.ct);
          return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(vault.iv) }, key, raw).then(function (plain) {
            bootWith(JSON.parse(new TextDecoder().decode(plain)), saved);
          });
        }).catch(function () {
          try { sessionStorage.removeItem(KEYSTORE); } catch (e) {}
          showGate("الكلمة محتاجة تتكتب تاني.");
        });
      })
      .catch(function () {
        // no vault deployed (local harness): fall back to the plain file
        return fetch("instructions.json", { cache: "no-store" })
          .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
          .then(function (d) { bootWith(d, null); })
          .catch(function (e) {
            document.getElementById("answers").innerHTML =
              '<div class="card warn"><h3>الملف مش محمّل</h3><p>مش قادر أحمّل ملف التعليمات. اتأكد إن الإنترنت شغال وجرب تحدّث الصفحة.</p></div>';
            console.error(e);
          });
      });
  }

  function unlock(pass) {
    var btn = document.getElementById("gateBtn");
    if (btn) { btn.disabled = true; btn.textContent = "بيفتح…"; }
    return fetchVault()
      .then(function (vault) { return openVault(vault, pass); })
      .then(function (out) {
        return crypto.subtle.exportKey("raw", out.key).then(function (raw) {
          bootWith(out.data, b64(raw));
        });
      })
      .catch(function () {
        showGate("كلمة السر غلط. جرب تاني أو اسأل مدير الفرع.");
      })
      .then(function () {
        if (btn) { btn.disabled = false; btn.textContent = "دخول"; }
      });
  }

  function lockNow() {
    try { sessionStorage.removeItem(KEYSTORE); } catch (e) {}
    location.reload();
  }

  function prepare() {
    var freq = {}, rows = 0;
    DATA.companies.forEach(function (c) {
      c._aliases = (c.aliases || []).map(norm).filter(function (a) { return a.length >= 2; });
      c._vocab = {};
      c.rows.forEach(function (r) {
        var blob = (r.topic || "") + " " + (r.text || "") + " " + ((r.ask || []).join(" "));
        tokens(blob).forEach(function (t) { c._vocab[t] = 1; });
      });
      c._name = norm(c.name);
      c.rows.forEach(function (r) {
        rows++;
        r._topic = norm(r.topic);
        r._concept = r.concept || "other";
        r._say = r.say || "";
        r._ask = (r.ask || []).map(norm).filter(function (p) { return p.length >= 3; });
        r._ask.forEach(function (p) { tokens(p).forEach(function (t) { KEYVOCAB[t] = 1; }); });
        r._askToks = r._ask.map(function (p) { return tokens(p); });
        r._text = norm(r.text);
        r._topicTokens = tokens(r.topic);
        var toks = tokens(r.text);
        r._textTokens = {};
        toks.forEach(function (t) { r._textTokens[t] = 1; freq[t] = (freq[t] || 0) + 1; VOCAB[t] = 1; });
        r._topicTokens.forEach(function (t) { VOCAB[t] = 1; });
      });
    });
    NROWS = Math.max(rows, 1);
    FREQ = freq;
    // tokens present in most rows carry no meaning
    Object.keys(freq).forEach(function (t) {
      if (freq[t] > rows * 0.5) COMMON[t] = 1;
    });
    CONCEPTS = {};
    (DATA.concepts || []).forEach(function (con) {
      con._ask = (con.ask || []).map(norm).filter(function (p) { return p.length >= 3; });
      con._askToks = con._ask.map(function (p) { return tokens(p); });
      con._single = {};
      con._ask.forEach(function (p) {
        if (p.indexOf(" ") === -1) con._single[p] = 1;
        tokens(p).forEach(function (t) { KEYVOCAB[t] = 1; });
      });
      CONCEPTS[con.id] = con;
    });
    if (!CONCEPTS.other) CONCEPTS.other = { id: "other", label: "حاجات تانية", lead: "بص، التعليمات بتقول:", _ask: [], _single: {} };
    var df = {};
    Object.keys(CONCEPTS).forEach(function (k) {
      Object.keys(CONCEPTS[k]._single || {}).forEach(function (t) { df[t] = (df[t] || 0) + 1; });
    });
    Object.keys(CONCEPTS).forEach(function (k) {
      var sg = CONCEPTS[k]._single || {};
      var lbl = norm(CONCEPTS[k].label || "");
      Object.keys(sg).forEach(function (t) {
        if (df[t] > 1 && lbl.indexOf(t) === -1) { delete sg[t]; return; }   // shared word: keep it with its own concept
        sg[t] = 1 / (df[t] || 1);
      });
    });
    Object.keys(TOPIC_KEYS).forEach(function (k) {
      TOPICS[k] = TOPIC_KEYS[k].map(norm);
      TOPIC_KEYS[k].forEach(function (phrase) {
        tokens(phrase).forEach(function (t) { KEYVOCAB[t] = 1; });
      });
    });
    DATA.companies.forEach(function (c) {
      (c.aliases || []).concat([c.name]).forEach(function (a) {
        tokens(a).forEach(function (t) { VOCAB[t] = 1; });
      });
    });
    ("قديم قديمه عدي عدت عدى فات فاتت بقاله بقالها اكتر اقل شهرين اسبوعين يومين بكام لسه بيت نسي ناسي معاه معاها اخوه اخوها عايز عاوز محتاج ينفع ممكن اعمل نعمل يصرف اصرف بيصرف بيرصف رصف شغال حاجه موقف مشكله مشكلة ورقه ورقة جاي جايب رايح ياخد بياخد خلاص طيب تمام برضه تاني تانيه تانيين حد شخص زميل زميله صاحب صاحبه مسموح مسموحه يسمح ممنوع فاكر فاكره اخته اخت ابنه والده قريب قريبه كام قد فتره يوم اسبوع شهر سنه علبه علب شريط شرايط صنف دواء علاج دوا عميل مريض صيدليه صيدلي شركه تعاقد سيستم برنامج سرعه بسرعه حالا دلوقتي بكره امبارح خد واخد ناخد ياخدو بيقول قال كلام سؤال اسال اسأل جاوب جاوبني عرف عرفني").split(" ").forEach(function (w) { ALLOW[norm(w)] = 1; });
  }

  /* ---------- matching ---------- */
  function levenshtein(a, b) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 1) return 9;
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  function detectCompanies(qn, qTokens) {
    var hits = [];
    DATA.companies.forEach(function (c) {
      var score = 0;
      c._aliases.forEach(function (a) {
        if (!a) return;
        if (a.length <= 3) {
          // short names (وي) must be a whole word, never part of another word
          if (qTokens.indexOf(a) !== -1 || qTokens.indexOf(stem(a)) !== -1) score = Math.max(score, 5);
          return;
        }
        if (qn.indexOf(a) !== -1) score = Math.max(score, a.length);
      });
      if (qn.indexOf(c._name) !== -1) score = Math.max(score, c._name.length);
      if (!score) {
        // tolerate a typo in one word of the company name
        var words = c._name.split(" ");
        for (var i = 0; i < qTokens.length && !score; i++) {
          for (var w = 0; w < words.length; w++) {
            if (words[w].length >= 4 && levenshtein(qTokens[i], words[w]) <= 1) { score = 4; break; }
          }
        }
      }
      if (score) hits.push({ company: c, score: score });
    });
    hits.sort(function (a, b) { return b.score - a.score; });
    return hits.map(function (h) { return h.company; });
  }

  function scoreRow(r, qn, qTokens) {
    var score = 0, matched = {}, strong = 0, keyToks = {};
    var keys = (TOPICS[r.topic_id] || []).filter(function (k) {
      return k && k.length >= 3 && qn.indexOf(k) !== -1;
    });
    // the longest matching phrase is the real signal; extra phrases add a little
    keys.sort(function (a, b) { return b.length - a.length; });
    if (keys.length) {
      var k = keys[0];
      score += 2 + Math.max(1, Math.min(k.length / 6, 3));
      strong++;
      if (r._text.indexOf(k) !== -1) score += 1;       // the row itself talks about it
      tokens(k).forEach(function (t) { matched[t] = 1; keyToks[t] = 1; });
      score += Math.min((keys.length - 1) * 0.5, 1.5);
      keys.slice(1).forEach(function (k2) { tokens(k2).forEach(function (t) { matched[t] = 1; keyToks[t] = 1; }); });
    }
    qTokens.forEach(function (t) {
      if (COMMON[t]) return;
      if (r._topicTokens.indexOf(t) !== -1) { score += 1.5 + idf(t); strong++; matched[t] = 1; }
    });
    var body = 0;
    qTokens.forEach(function (t) {
      if (COMMON[t]) return;
      if (r._textTokens[t]) { body += 0.8 * idf(t); matched[t] = 1; }
    });
    score += Math.min(body, 2);
    return { score: score, strong: strong, matched: matched, keyTokens: keyToks };
  }

  /* run-together words: "صلاحيةالصرف" -> صلاحيه + الصرف (both known to the file) */
  function expandTokens(list) {
    var out = list.slice();
    var seen = {};
    out.forEach(function (t) { seen[t] = 1; });
    list.forEach(function (t) {
      if (t.length < 7 || VOCAB[t]) return;
      for (var i = 3; i <= t.length - 3; i++) {
        var a = t.slice(0, i), b = t.slice(i);
        var sa = stem(a), sb = stem(b);
        if ((VOCAB[a] || VOCAB[sa]) && (VOCAB[b] || VOCAB[sb])) {
          if (!seen[sa]) { seen[sa] = 1; out.push(sa); }
          if (!seen[sb]) { seen[sb] = 1; out.push(sb); }
          break;
        }
      }
    });
    return out;
  }
  function coverage(matched, qTokens) {
    var tot = 0, hit = 0;
    qTokens.forEach(function (t) {
      if (COMMON[t] || t.length < 3) return;
      tot++;
      if (matched[t]) hit++;
    });
    if (!tot) return 1;
    return hit / tot;
  }

  function knownWord(t) {
    if (COMMON[t] || ALLOW[t] || KEYVOCAB[t] || VOCAB[t]) return true;
    if (t.length < 4) return false;
    var keys = Object.keys(VOCAB);
    for (var i = 0; i < keys.length; i++) {
      if (Math.abs(keys[i].length - t.length) > 1) continue;
      if (levenshtein(t, keys[i]) <= 1) return true;
    }
    return false;
  }

  function unknownWords(qTokens) {
    var out = [];
    qTokens.forEach(function (t) {
      if (t.length < 3) return;
      if (!knownWord(t)) out.push(t);
    });
    return out;
  }

  function askedPhrases(qn) {
    var out = [];
    Object.keys(TOPICS).forEach(function (k) {
      TOPICS[k].forEach(function (phrase) {
        if (phrase && (phrase.indexOf(" ") !== -1 || phrase.length >= 12) && qn.indexOf(phrase) !== -1) out.push(phrase);
      });
    });
    return out;
  }

  /* ---------- concept layer (all phrasings come from data/instructions.json) ---------- */
  function conceptOf(r) { return CONCEPTS[r._concept] || CONCEPTS.other; }

  /* ---------- fuzzy matching: half questions, typos, prefixes ---------- */
  function tokMatch(a, b) {
    if (a === b) return 1;
    if (a.length >= 4 && b.length >= 4 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)) return 0.8;
    if (Math.abs(a.length - b.length) > 1) return 0;
    if (a.length >= 5 && levenshtein(a, b) <= 1) return 0.7;
    return 0;
  }
  function phraseScore(pt, qTokens) {
    if (!pt.length) return 0;
    var hit = 0, best = 0;
    for (var i = 0; i < pt.length; i++) {
      var m = 0;
      for (var j = 0; j < qTokens.length; j++) {
        var v = tokMatch(pt[i], qTokens[j]);
        if (v > m) m = v;
      }
      hit += m;
      if (m > best) best = m;
    }
    var cov = hit / pt.length;
    if (cov >= 0.99) return 1;          // every word of the phrasing is there
    if (cov >= 0.6) return 0.55 * cov;  // half the phrasing is enough to lean on
    return 0;
  }
  /* a phrase of N words must outrank N loose single-token hits: length first, IDF after */
  function phraseWeight(words) { return 2.6 + 1.15 * Math.min(words || 1, 5); }
  function scoreConceptRow(r, qn, qTokens) {
    var con = conceptOf(r);
    var score = 0, matched = {}, keyToks = {}, strong = 0, phraseLen = 0, phraseHits = 0;
    var hits = [];
    // phrasings written for this exact بند (added from real staff questions)
    var rowHit = 0, rowLen = 0, rowExact = 0, rowWords = 0;
    (r._ask || []).forEach(function (p, i) {
      var hit = qn.indexOf(p) !== -1 ? 1.4 : phraseScore(r._askToks[i] || [], qTokens);
      if (hit) {
        if (hit >= 1.4 && p.length > rowExact) rowExact = p.length;
        if (hit >= rowHit) { rowWords = (r._askToks[i] || []).length || 1; }
        rowHit = Math.max(rowHit, hit);
        rowLen = Math.max(rowLen, p.length);
        tokens(p).forEach(function (t) { matched[t] = 1; keyToks[t] = 1; });
      }
    });
    if (rowHit) {
      score += phraseWeight(rowWords) * Math.min(rowHit, 1);
      strong++;
    }
    var qStrip = qn.replace(/\b\d+\b/g, " ");
    con._ask.forEach(function (p, i) {
      if (p.indexOf(" ") === -1) return;
      if (qn.indexOf(p) !== -1) { hits.push(p); return; }
      var pStrip = p.replace(/\b\d+\b/g, " ").replace(/\s+/g, " ").trim();
      if (pStrip && pStrip.indexOf(" ") !== -1 && qStrip.indexOf(pStrip) !== -1) { hits.push(p); return; }
      var fz = phraseScore((con._askToks || [])[i] || [], qTokens);
      if (fz >= 0.55) hits.push(p);
    });
    hits.sort(function (a, b) { return b.length - a.length; });
    if (hits.length) {
      phraseHits = hits.length;
      phraseLen = hits[0].length;
      score += phraseWeight(hits[0].split(/\s+/).length) * (1 + 0.12 * Math.min(hits.length - 1, 3));
      if (r._text.indexOf(hits[0]) !== -1) score += 1;
      score += Math.min((hits.length - 1) * 0.6, 1.8);
      hits.forEach(function (p) { tokens(p).forEach(function (t) { matched[t] = 1; keyToks[t] = 1; }); });
      strong++;
    }
    qTokens.forEach(function (t) {
      if (COMMON[t]) return;
      var wgt = con._single[t] || con._single[stem(t)];
      if (wgt) { score += 0.8 + wgt * 1.0; matched[t] = 1; keyToks[t] = 1; strong++; }
    });
    qTokens.forEach(function (t) {
      if (COMMON[t]) return;
      if (r._topicTokens.indexOf(t) !== -1) { score += 1.1 + idf(t) * 0.9; matched[t] = 1; strong++; }
    });
    var body = 0;
    qTokens.forEach(function (t) {
      if (COMMON[t]) return;
      if (r._textTokens[t]) { body += 0.8 * idf(t); matched[t] = 1; }
    });
    score += Math.min(body, 2);
    if (rowLen > phraseLen) phraseLen = rowLen;
    return { score: score, strong: strong, matched: matched, keyTokens: keyToks, phraseLen: phraseLen, phraseHits: phraseHits, rowHit: rowHit, rowExact: rowExact };
  }

  function suggestFrom(closest) {
    if (!closest || !closest.length) return [];
    closest.sort(function (a, b) { return b.score - a.score; });
    var out = [], seen = {};
    for (var i = 0; i < closest.length && out.length < 3; i++) {
      var r = closest[i].row;
      var k = r._concept + "|" + r.topic;
      if (seen[k]) continue;
      seen[k] = 1;
      out.push(r);
    }
    return out;
  }

  /* a number or a latin word the company's own file never mentions: the company is silent on it,
     so we do not borrow another topic's row. */
  function hardTokens(qTokens) {
    return qTokens.filter(function (t) {
      if (/^\d{3,}$/.test(t)) return true;
      if (/^[a-z]{3,}$/.test(t)) return true;
      return false;
    });
  }

  /* سؤال عن فرق السعر بين الشركة والصيدلية: لو الشركة ملفها مافيهوش بند أسعار، مانجاوبش ببند تاني */
  function priceAsk(qn) {
    if (!/(سعر|اسعار|أسعار)/.test(qn)) return false;
    var ours = /(الصيدليه|الصيدلية|عندنا|عندهم|سيستم)/.test(qn);
    var cmp = /فرق/.test(qn) || (ours && /(اغلي|أغلى|اغلى|ارخص|أرخص|اعلي|أعلى|اقل|أقل|مختلف)/.test(qn));
    return cmp && /(الشركه|الشركة|الصيدليه|الصيدلية|سيستم|عندنا|عندهم)/.test(qn);
  }

  /* صلاحية الصرف حاجة، ومدة الصرف حاجة تانية — السؤال بيفصل بينهم قبل أي مطابقة */
  function fieldIntent(qn) {
    if (/صلاحي|صالح لمده|صالح لمدة|صالحة|لحد امتى|ينفع اصرف علي/.test(qn)) return "validity";
    if (/مده العلاج|مدة العلاج|مده الصرف|مدة الصرف|اقصى مده|أقصى مدة|نصرف كام يوم|كام يوم نصرف|مده صرف العلاج/.test(qn)) return "duration";
    return null;
  }

  /* أقوى قاعدة جروب على السؤال: من الشركة نفسها أو من بكيت القواعد العامة */
  function bestGroupHit(c, qn, qTokens) {
    var cands = [];
    function push(cc) {
      if (!cc) return;
      var m = matchConcepts(cc, qn, qTokens, "group");
      if (m.hits && m.hits.length) {
        m.hits.forEach(function (h) { if ((h.score || 0) >= 8 && (h.cov || 0) >= 0.4) cands.push(h); });
      }
    }
    push(c);
    if (c.id !== "general") {
      var gc = null;
      DATA.companies.forEach(function (x) { if (!gc && x.id === "general") gc = x; });
      push(gc);
    }
    if (!cands.length) return null;
    cands.sort(function (a, b) { return (b.score + b.cov * 2) - (a.score + a.cov * 2); });
    return cands[0];
  }

  function matchConcepts(c, qn, qTokens, mode) {
    var wantGroup = mode === "group";
    var intent = fieldIntent(qn);
    var unknown = unknownWords(qTokens);
    var perConcept = {}, anyPhrase = false, closest = [], scored = [];
    c.rows.forEach(function (r) {
      if (!!(r._concept === "group") !== wantGroup) return;
      if (intent === "validity" && r._concept === "duration") return;
      if (intent === "duration" && r._concept === "validity_dispense") return;
      var s = scoreConceptRow(r, qn, qTokens);
      if (s.phraseLen) anyPhrase = true;
      if (s.score > 0) closest.push({ row: r, score: s.score });
      if (s.score < 2.2 || s.strong < 1) return;
      var cov = coverage(s.matched, qTokens);
      var total = s.score + cov * 2;
      scored.push({ row: r, total: total, score: s.score, cov: cov, s: s });
      var cur = perConcept[r._concept];
      if (!cur || total > cur.total) perConcept[r._concept] = { row: r, total: total, score: s.score, cov: cov, s: s };
    });
    // a word the file never uses blocks the answer unless a phrasing from the file itself matched
    if (unknown.length && !anyPhrase) return { hits: [], suggest: suggestFrom(closest) };
    var silentTokens = hardTokens(qTokens).filter(function (t) { return !c._vocab[t]; });
    if (!wantGroup && priceAsk(qn) && !c.rows.some(function (r) { return r.concept === "price"; })) return { hits: [], suggest: suggestFrom(closest) };
    if (silentTokens.length) return { hits: [], suggest: suggestFrom(closest) };
    var list = Object.keys(perConcept).map(function (k) { return perConcept[k]; });
    list.sort(function (a, b) { return b.total - a.total; });
    if (!list.length) return { hits: [], suggest: suggestFrom(closest) };
    var exact = scored.filter(function (x) { return (x.s.rowExact || 0) >= 8; });
    if (exact.length) {
      exact.sort(function (a, b) {
        if (b.s.rowExact !== a.s.rowExact) return b.s.rowExact - a.s.rowExact;
        return b.total - a.total;
      });
      var picked = [{ row: exact[0].row, score: exact[0].score, cov: exact[0].cov }];
      for (var e = 1; e < exact.length && picked.length < 2; e++) {
        // a second بند only when it is a different concept (the question really asks two things)
        if (exact[e].row._concept !== exact[0].row._concept) {
          picked.push({ row: exact[e].row, score: exact[e].score, cov: exact[e].cov });
        }
      }
      // a second question in the same sentence, caught by a concept phrasing rather than an exact one
      if (picked.length < 2) {
        var pool = scored.slice().sort(function (a, b) { return b.total - a.total; });
        for (var q2 = 0; q2 < pool.length; q2++) {
          var cand = pool[q2];
          if (cand.row === exact[0].row) continue;
          if (cand.row._concept === exact[0].row._concept) continue;
          if ((cand.s.phraseLen || 0) < 10 || cand.score < 3.4) continue;
          var disj = true;
          Object.keys(cand.s.keyTokens).forEach(function (t) { if (exact[0].s.keyTokens[t]) disj = false; });
          if (disj) { picked.push({ row: cand.row, score: cand.score, cov: cand.cov }); break; }
        }
      }
      return { hits: picked };
    }
    var strong = list.filter(function (x) { return x.s.phraseLen >= 10 && x.score >= 3.4; });
    if (strong.length >= 2) {
      var toksA = Object.keys(strong[0].s.keyTokens), toksB = Object.keys(strong[1].s.keyTokens);
      var disj = true;
      toksA.forEach(function (t) { if (toksB.indexOf(t) !== -1) disj = false; });
      if (disj) {
        return { hits: [
          { row: strong[0].row, score: strong[0].score, cov: strong[0].cov },
          { row: strong[1].row, score: strong[1].score, cov: strong[1].cov }
        ] };
      }
    }
    var best = list[0];
    var minCov = best.s.phraseLen >= 10 ? 0.2 : 0.28;
    if (best.score < 2.9 || best.cov < minCov) return { hits: [], suggest: suggestFrom(closest) };
    var second = list[1];
    if (second && (best.total - second.total) < 0.6 && !best.s.phraseLen && !second.s.phraseLen) {
      var pick = null;
      [best, second].forEach(function (x) {
        var lbl = norm(conceptOf(x.row).label || "");
        var hit = 0;
        Object.keys(x.s.matched).forEach(function (t) { if (lbl.indexOf(t) !== -1) hit++; });
        if (!pick || hit > pick.hit) pick = { x: x, hit: hit };
      });
      if (pick && pick.hit > 0) return { hits: [{ row: pick.x.row, score: pick.x.score, cov: pick.x.cov }] };
    }
    if (second && (best.total - second.total) < 0.6) {
      var bTok = Object.keys(best.s.keyTokens), sTok = Object.keys(second.s.keyTokens);
      var disjoint = true;
      bTok.forEach(function (t) { if (sTok.indexOf(t) !== -1) disjoint = false; });
      var bothPhrase = best.s.phraseLen >= 10 && second.s.phraseLen >= 10;
      if (disjoint && bothPhrase) {
        // the question really asks two things (e.g. مفيش كارنيه + بيرصف لأخوه)
        return { hits: [
          { row: best.row, score: best.score, cov: best.cov },
          { row: second.row, score: second.score, cov: second.cov }
        ] };
      }
      return { tie: true, rows: [best.row, second.row] };
    }
    return { hits: [{ row: best.row, score: best.score, cov: best.cov }] };
  }

  function matchTopicForCompany(c, qn, qTokens) {
    if (unknownWords(qTokens).length) return [];   // the document never talks about this
    var phrases = askedPhrases(qn);
    var scored = [];
    c.rows.forEach(function (r) {
      var s = scoreRow(r, qn, qTokens);
      for (var i = 0; i < phrases.length; i++) {
        if (r._text.indexOf(phrases[i]) !== -1) {
          s.score += 3; s.strong++;
          phrases[i].split(" ").forEach(function (t) { s.matched[stem(t)] = 1; });
          break;
        }
      }
      if (s.score >= 3 && s.strong >= 1) {
        scored.push({ row: r, score: s.score, cov: coverage(s.matched, qTokens) });
      }
    });
    scored.sort(function (a, b) { return (b.score + b.cov * 2) - (a.score + a.cov * 2); });
    if (!scored.length) return [];
    var best = scored[0].score + scored[0].cov * 2;
    var picked = [scored[0]];
    var usedKeys = {};
    Object.keys(scored[0].keyTokens || {}).forEach(function (t) { usedKeys[t] = 1; });
    for (var i = 1; i < scored.length && picked.length < 3; i++) {
      var x = scored[i];
      var closeEnough = (x.score + x.cov * 2) >= Math.max(3, best * 0.5);
      // a second بنд the question is really asking about (different keyword, same query)
      var newKey = false;
      Object.keys(x.keyTokens || {}).forEach(function (t) { if (!usedKeys[t]) newKey = true; });
      if (closeEnough || (newKey && x.score >= 3)) {
        picked.push(x);
        Object.keys(x.keyTokens || {}).forEach(function (t) { usedKeys[t] = 1; });
      }
    }
    return picked;
  }

  function weakTopic(c, qn, qTokens) {
    // any distinctive body word hits, used only to point at the nearest بند
    var best = null;
    c.rows.forEach(function (r) {
      var hit = null;
      qTokens.forEach(function (t) {
        if (COMMON[t] || t.length < 4) return;
        if (r._textTokens[t] || r._topic.indexOf(t) !== -1) hit = t;
      });
      if (hit) {
        var s = scoreRow(r, qn, qTokens).score;
        if (!best || s > best.score) best = { row: r, score: s, word: hit };
      }
    });
    return best && best.score >= 2 ? best : null;
  }

  /* ---------- answering ---------- */
  function answerCore(query) {
    var qn = norm(query);
    var qTokens = expandTokens(tokens(query));
    if (!qn) return [];

    var allCompanies = /كل الشركات|كل التعاقدات|جميع الشركات|الشركات كلها/.test(qn);
    var companies = detectCompanies(qn, qTokens);
    /* بكيت «قواعد عامة» مش شركة: لو السؤال ماسمّاش شركة حقيقية، بنكمل بالشركة المختارة */
    var detReal = companies.filter(function (c) { return c.id !== "general"; });
    if (!detReal.length && selectedCompany && !allCompanies) {
      companies = [selectedCompany];
    } else if (detReal.length) {
      companies = detReal;
    }

    // a company name on its own -> show that company's topics
    if (companies.length === 1 && !allCompanies) {
      var rest = qn;
      companies[0]._aliases.concat([companies[0]._name]).forEach(function (a) {
        if (a) rest = rest.split(a).join(" ");
      });
      if (!tokens(rest).length) return [{ type: "company", company: companies[0] }];
    }

    if (!companies.length) {
      // general / meta question?
      var meta = /(الشركات|التعاقدات)\s*(اللي|كلها|جميع|المتاحه|فيه|عندنا)/.test(qn) || /(بيتكلم عن|فيه ايه|الملخص|ملخص|الكلام عن)/.test(qn);
      if (meta && !qTokens.length) return [{ type: "overview" }];
      if (meta) {
        var cr = crossCompany(qn, qTokens);
        return cr.length ? [{ type: "cross", rows: cr }] : [{ type: "overview" }];
      }
      var gc = null;
      DATA.companies.forEach(function (c) { if (!gc && c.id === "general") gc = c; });
      if (gc) {
        var gm2 = matchConcepts(gc, qn, qTokens, "group");
        if (gm2.hits && gm2.hits.length) {
          return [{ type: "answer", company: gc, prose: gm2.hits[0].row._say || "", hits: gm2.hits, group: true }];
        }
      }
      return [{ type: "askCompany" }];
    }

    if (allCompanies) {
      return [{ type: "cross", rows: crossCompany(qn, qTokens) }];
    }

    /* سؤال بيسمّي شركتين مختلفتين (مثال: كارنيه WE بنموذج جلوب ميد): ده مش بند في ملف شركة واحدة،
       فبند الملف مايتقراش كإجابة — بنشوف قواعد الجروب اللي بتتكلم عن العلاقة بين التعاقدين. */
    var realCo = companies.filter(function (c) { return c.id !== "general"; });
    if (realCo.length >= 2) {
      var gpick = null;
      realCo.forEach(function (c) {
        var gm = matchConcepts(c, qn, qTokens, "group");
        if (gm.hits && gm.hits.length && (gm.hits[0].score || 0) >= 4.5 && (gm.hits[0].cov || 0) >= 0.45) {
          if (!gpick || gm.hits[0].score > gpick.score) gpick = { c: c, hits: gm.hits, score: gm.hits[0].score };
        }
      });
      if (!gpick) {
        var gc1 = null;
        DATA.companies.forEach(function (c) { if (!gc1 && c.id === "general") gc1 = c; });
        if (gc1) {
          var g3 = matchConcepts(gc1, qn, qTokens, "group");
          if (g3.hits && g3.hits.length && (g3.hits[0].score || 0) >= 4.5 && (g3.hits[0].cov || 0) >= 0.45) gpick = { c: gc1, hits: g3.hits, score: g3.hits[0].score };
        }
      }
      if (gpick) return [{ type: "answer", company: gpick.c, prose: gpick.hits[0].row._say || "", hits: gpick.hits, group: true }];
    }

    /* الروشتة الخارجية والروشتة الإلكترونية نوعين مختلفين: لو السؤال ذكر الاتنين، اعرض البندين مع بعض */
    if (companies.length === 1) {
      var rxWord = /روشت/.test(qn);
      var extRx = rxWord && /(خارجي|ورقي|ورق)/.test(qn);
      var eRx = rxWord && /(الكتروني|إلكتروني|اليكتروني|الموبايل|موبايل)/.test(qn);
      var bothWords = /(النوعين|الاتنين|الاثنين)/.test(qn) && /(روشت|موافقه|موافقة|دوا|ادويه|أدويه)/.test(qn);
      if ((extRx && eRx) || bothWords) {
        var pair = companies[0].rows.filter(function (r) {
          return r.topic && (r.topic.indexOf("الروشتة الخارجية") === 0 || r.topic.indexOf("الروشتة الإلكترونية") === 0);
        });
        if (pair.length >= 2) return [{ type: "tie", company: companies[0], rows: pair.slice(0, 2), note: companies[0].rx_both_note || "" }];
      }
    }

    /* متابعة قصيرة بعد سؤال التعديل بالقلم: «والختم؟» تروح لبند استيفاء البيانات */
    if (companies.length === 1) {
      var fu = qn.replace(/[؟?]/g, " ").replace(/\s+/g, " ").trim();
      if (/^(و)?(ال)?(ختم|اختام|الاختام)( بس| كمان| بقى)?$/.test(fu)) {
        var stRow = null;
        companies[0].rows.forEach(function (r) {
          if (!stRow && r.topic_id === "data_complete" && r._text.indexOf("ختم") !== -1) stRow = r;
        });
        if (stRow) return [{ type: "answer", company: companies[0], prose: stRow._say || "", hits: [{ row: stRow }] }];
      }
    }

    var wantsContact = /(رقم التواصل|رقم تليفون|رقم تلفون|تليفون الشركه|نمره الشركه|رقم الشركه|(^|\s)اتصل(\s|$)|تواصل مع|هوت لاين|hotline)/.test(qn);
    var wantsService = /(بيتم ازاي|بصرف ازاي|اصرف ازاي|طريقه الصرف|ازاي بصرف|ازاي اصرف|نظام الصرف|الصرف بيتم)/.test(qn);
    var out = [];
    companies.forEach(function (c) {
      var m = matchConcepts(c, qn, qTokens);
      if (!(m.hits && m.hits.length) && !m.tie && wantsContact) { out.push({ type: "contact", company: c }); return; }
      if (!(m.hits && m.hits.length) && !m.tie && wantsService) { out.push({ type: "service", company: c }); return; }
      if (m.tie) {
        out.push({ type: "tie", company: c, rows: m.rows });
      } else if (m.hits && m.hits.length) {
        var hh = m.hits;
        /* بند الملف بيجاوب بتغطية ضعيفة، وفي قاعدة جروب قوية على نفس السؤال:
           بند الملف الأول (الملف بيحكم) وبعده كارت الجروب عشان الرد العملي ميضيعش */
        if (companies.length === 1) {
          var ghit = bestGroupHit(c, qn, qTokens);
          if (ghit) {
            /* بند الملف هو الإجابة لو بيغطي السؤال فعلاً (تغطية كويسة ومش أضعف بكتير من قاعدة الجروب)،
               وكارت الجروب ينزل تحته. لو الملف ماعندهوش صف على الموضوع (مطابقة ضعيفة أو لموضوع تاني)،
               قاعدة الجروب هي الإجابة. */
            var weakFile = (ghit.score || 0) >= 18 && (ghit.score || 0) >= 1.5 * (m.hits[0].score || 0);
            if (weakFile) {
              out.push({ type: "answer", company: c, prose: ghit.row._say || "", hits: [ghit], group: true });
              return;
            }
            hh = m.hits.slice(0, 1).concat([ghit]);
          }
        }
        out.push({ type: "answer", company: c, prose: m.hits[0].row._say || "", hits: hh });
      } else {
        {
          var gm = bestGroupHit(c, qn, qTokens);
          if (gm) {
            out.push({ type: "answer", company: c, prose: gm.row._say || "", hits: [gm], group: true });
            return;
          }
        }
        var w = weakTopic(c, qn, qTokens);
        if (m.suggest && m.suggest.length) {
          out.push({ type: "suggest", company: c, rows: m.suggest, nearest: w ? w.row : null });
        } else {
          out.push({ type: "missing", company: c, nearest: w ? w.row : null });
        }
      }
    });
    /* قاعدة صاحب الشغل: مفيش صرف من غير موافقة الشركة.
       لو السؤال عن الصرف بدون موافقة، ورد الشركة نفسه مش عن الموافقة، نرد بقاعدة صاحب الشغل. */
    if ((/(من غير|بدون|بلا)\s*(ال)?(موافقه|موافقة)/.test(qn) || /(موافقه|موافقة)\s*قبل\s*(ال)?صرف/.test(qn)) && !/vip|piv/.test(qn)) {
      out = out.map(function (o) {
        var keep = false;
        if (o.type === "answer" && o.hits && o.hits[0] && o.hits[0].row) {
          var cc0 = o.hits[0].row._concept;
          keep = !(cc0 === "not_listed" || cc0 === "substitute");
        }
        if (o.type === "contact" || o.type === "service") keep = true;
        if (keep) return o;
        var cc = o.company || selectedCompany;
        var anchorRow = null;
        if (cc) {
          cc.rows.forEach(function (r) {
            if (anchorRow) return;
            if (r._concept === "price") anchorRow = r;
          });
          if (!anchorRow) cc.rows.forEach(function (r) { if (!anchorRow && r._concept === "papers") anchorRow = r; });
        }
        return { type: "answer", company: cc,
          prose: "قاعدة صاحب الشغل في " + (cc ? cc.name : "") + ": مش بندخل الصنف ومش بنصرفه غير بعد ما ينزل في موافقة الشركة ونتأكد إنه اتوافق عليه.",
          hits: anchorRow ? [{ row: anchorRow }] : [] };
      });
    }
    return out;
  }

  /* كل إجابة بتعدي من هنا: سؤال فيه VIP/PIV لازم يوضّح بند PIV كمان */
  function answer(query) {
    var out = answerCore(query);
    var qn = norm(query);
    if (!/vip|piv/.test(qn) || !out || !out.length) return out;
    return out.map(function (o) {
      var cc = o.company || selectedCompany;
      if (!cc) return o;
      var piv = null;
      cc.rows.forEach(function (r) { if (!piv && r._concept === "piv") piv = r; });
      if (!piv) return o;
      var hits = (o.hits || []).slice();
      var hasPiv = false;
      hits.forEach(function (h) { if (h && h.row && h.row._concept === "piv") hasPiv = true; });
      var pivSay = piv._say || piv.say || "";
      if (!hasPiv) hits.push({ row: piv });
      var prose = o.prose || "";
      if (pivSay && prose.indexOf(pivSay.slice(0, 40)) === -1) prose = prose ? (prose + " " + pivSay) : pivSay;
      if (!prose && !hits.length) return o;
      return { type: "answer", company: cc, prose: prose, hits: hits };
    });
  }

  function crossCompany(qn, qTokens) {
    var rows = [];
    DATA.companies.forEach(function (c) {
      var m = matchConcepts(c, qn, qTokens);
      if (m.hits && m.hits.length) rows.push({ company: c, row: m.hits[0].row });
    });
    return rows;
  }

  /* ---------- rendering ---------- */
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function render() {
    var meta = DATA.meta || {};
    var srcText = "الملف الحالي: " + esc(meta.title || "تعليمات صرف التعاقدات") +
      (meta.document_date ? " — " + esc(meta.document_date) : "");
    document.getElementById("srcLine").innerHTML = srcText;
    document.getElementById("footSrc").textContent =
      "الإجابات من ملف التعليمات، وقواعد من صاحب الشغل مكتوب عليها كده.";

    var chips = document.getElementById("companyChips");
    chips.innerHTML = "";
    DATA.companies.forEach(function (c) {
      if (c.id === "general") return;
      var b = el("button", "chip", esc(c.name));
      b.type = "button";
      b.onclick = function () {
        selectedCompany = (selectedCompany === c) ? null : c;
        renderChipState();
        if (selectedCompany) showCompany(c);
      };
      b.dataset.cid = c.id;
      chips.appendChild(b);
    });

    var samples = [
      "أوراق أكسا المطلوبة إيه؟",
      "العميل نسي الكارنيه أعمل إيه؟",
      "صلاحية الصرف عند متاليف كام يوم؟",
      "لو الصنف مش موجود عندنا، بوبا؟",
      "العميل مش معاه الكارنيه وبيرصف لأخوه — نكست كير",
      "إيه الشركات اللي في الملف؟"
    ];
    var sc = document.getElementById("sampleChips");
    sc.innerHTML = "";
    samples.forEach(function (s) {
      var b = el("button", "chip", esc(s));
      b.type = "button";
      b.onclick = function () { ask(s); };
      sc.appendChild(b);
    });
  }

  function renderChipState() {
    var chips = document.querySelectorAll("#companyChips .chip");
    for (var i = 0; i < chips.length; i++) {
      var c = DATA.companies[i];
      chips[i].className = "chip" + (selectedCompany && selectedCompany.id === c.id ? " on" : "");
    }
  }

  function ask(text, noScroll) {
    var q = (text != null ? text : document.getElementById("q").value) || "";
    if (!String(q).trim()) return;
    document.getElementById("q").value = q;
    paintLoading(q);
    answerFull(q).then(function (res) { paint(q, res, noScroll); });
  }

  function paintLoading(q) {
    var box = document.getElementById("answers");
    box.innerHTML = "";
    box.appendChild(el("p", "q", "سؤالك: " + esc(q)));
    var d = el("div", "card info");
    d.appendChild(el("p", null, "بيدور في بنود التعليمات…"));
    box.appendChild(d);
  }

  // No model, no network: the answer comes from the concept layer and the row's own facts.
  function answerFull(q) {
    return Promise.resolve(answer(q));
  }

    function paint(q, res, noScroll) {
    var box = document.getElementById("answers");
    box.innerHTML = "";
    box.appendChild(el("p", "q", "سؤالك: " + esc(q)));

    res.forEach(function (r) {
      if (r.type === "askCompany") {
        var d = el("div", "card info");
        d.appendChild(el("h3", null, "السؤال ده بيختلف حسب الشركة"));
        d.appendChild(el("p", null, "التعليمات مختلفة من شركة لشركة، فمش هينفع أجاوب لكل الشركات مع بعض. اكتب اسم الشركة في سؤالك أو اختارها من فوق."));
        var wrap = el("div", "companies");
        DATA.companies.forEach(function (c) {
          var b = el("button", "chip", esc(c.name));
          b.type = "button";
          b.onclick = function () { selectedCompany = c; renderChipState(); showCompany(c); };
          wrap.appendChild(b);
        });
        d.appendChild(wrap);
        box.appendChild(d);
      } else if (r.type === "overview") {
        var o = el("div", "card info");
        o.appendChild(el("h3", null, "الملف بيغطي ٨ شركات"));
        o.appendChild(el("p", null, DATA.companies.map(function (c) { return c.name; }).join(" — ")));
        o.appendChild(el("p", null, "اختار شركة من فوق أو اكتب سؤالك مع اسم الشركة، وأنا أجاوبك من بنود تعليماتها."));
        box.appendChild(o);
      } else if (r.type === "contact") {
        var cc = el("div", "card");
        cc.appendChild(el("p", "co", esc(r.company.name)));
        cc.appendChild(el("h3", null, "أرقام التواصل"));
        cc.appendChild(el("p", null, r.company.contact
          ? esc(r.company.contact)
          : "ملف التعليمات مذكرش رقم تواصل لشركة " + esc(r.company.name) + "."));
        box.appendChild(cc);
      } else if (r.type === "service") {
        var sv = el("div", "card");
        sv.appendChild(el("p", "co", esc(r.company.name)));
        sv.appendChild(el("h3", null, "طريقة الصرف"));
        sv.appendChild(el("p", null, esc(r.company.service || "ملف التعليمات مذكرش تفاصيل الخدمة.")));
        box.appendChild(sv);
      } else if (r.type === "company") {
        paintCompany(box, r.company);
      } else if (r.type === "answer") {
        var card = el("div", r.group ? "card group" : "card");
        card.appendChild(el("p", "co", esc(r.company.name)));
        if (r.group) card.appendChild(el("p", "badge", "من جروب التعاقدات — مش بند من ملف التعليمات"));
        if (r.prose) card.appendChild(el("p", "prose", esc(r.prose)));
        var hits = r.hits || [];
        if (hits.length) {
          var det = document.createElement("details");
          var sum = document.createElement("summary");
          sum.textContent = r.group ? "نص الرد من جروب التعاقدات" : (r.prose ? "نص البند من ملف التعليمات" : "نص البند");
          det.appendChild(sum);
          hits.forEach(function (h) {
            if (!h || !h.row) return;
            det.appendChild(el("h3", null, esc(h.row.topic)));
            det.appendChild(el("p", null, esc(h.row.text)));
          });
          if (!r.prose) det.open = true;
          card.appendChild(det);
        }
        box.appendChild(card);
      } else if (r.type === "tie") {
        var tc = el("div", "card");
        tc.appendChild(el("p", "co", esc(r.company.name)));
        tc.appendChild(el("h3", null, "مش متأكد تقصد أنهي بند"));
        if (r.note) tc.appendChild(el("p", "note", esc(r.note)));
        tc.appendChild(el("p", null, "سؤالك ينفع يبقى عن أكتر من بند في تعليمات " + esc(r.company.name) + ". دي البنود اللي قريبة منه — دوس على اللي تقصده:"));
        tc.appendChild(candidateList(r.company, r.rows));
        box.appendChild(tc);
      } else if (r.type === "cross") {
        if (!r.rows.length) {
          box.appendChild(missingCard(null, null));
        } else {
          r.rows.forEach(function (x) {
            var c = el("div", "card");
            c.appendChild(el("p", "co", esc(x.company.name)));
            c.appendChild(el("h3", null, esc(x.row.topic)));
            c.appendChild(el("p", null, esc(x.row.text)));
            box.appendChild(c);
          });
        }
      } else if (r.type === "suggest") {
        box.appendChild(suggestCard(r.company, r.rows));
      } else if (r.type === "missing") {
        box.appendChild(missingCard(r.company, r.nearest));
      }
    });
    if (!noScroll) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* ---------- candidate list: numbered rows, not a pile of chips ---------- */
  function coverLine(row) {
    var t = String(row._say || "").replace(/\s+/g, " ").trim();
    if (!t) t = String(row.text || "").replace(/\s+/g, " ").trim();
    var m = t.match(/^.{12,110}?[.؟!](\s|$)/);
    if (m) t = m[0].trim();
    if (t.length > 112) t = t.slice(0, 109).replace(/[\s،,]+$/, "") + "…";
    return t;
  }
  function candidateList(company, rows) {
    var wrap = el("div", "cand");
    var ol = document.createElement("ol");
    ol.className = "candList";
    rows.forEach(function (row, i) {
      var li = document.createElement("li");
      var b = el("button", "candRow");
      b.type = "button";
      b.appendChild(el("span", "candNum", String(i + 1)));
      var txt = el("span", "candText");
      txt.appendChild(el("span", "candTopic", esc(row.topic)));
      txt.appendChild(el("span", "candLine", esc(coverLine(row))));
      b.appendChild(txt);
      b.onclick = function () {
        paint("الموضوع: " + row.topic + " — " + company.name, [{
          type: "answer", company: company, prose: row._say || "", hits: [{ row: row, score: 99 }]
        }]);
      };
      li.appendChild(b);
      ol.appendChild(li);
    });
    wrap.appendChild(ol);
    return wrap;
  }

  function suggestCard(company, rows) {
    var d = el("div", "card warn");
    d.appendChild(el("h3", null, "مفيش إجابة مؤكدة — يمكن تقصد واحدة من دول؟"));
    d.appendChild(el("p", null, "دورت في بنود " + esc(company.name) + " كلها. مفيش بند بيطابق سؤالك بالظبط، وأقرب حاجات في ملف التعليمات:"));
    d.appendChild(candidateList(company, rows));
    return d;
  }

  function missingCard(company, nearest) {
    var d = el("div", "card warn");
    d.appendChild(el("h3", null, "مفيش إجابة عن السؤال ده في ملف التعليمات"));
    d.appendChild(el("p", null,
      "دورت في كل بنود " + (company ? esc(company.name) : "الملف") +
      " وفي المواضيع اللي زيها، والسؤال ده مش موجود في " + esc((DATA.meta && DATA.meta.title) || "ملف التعليمات") +
      (DATA.meta && DATA.meta.document_date ? " إصدار " + esc(DATA.meta.document_date) : "") + ". " +
      "فمش هجاوب من برّه الملف."));
    if (company) {
      if (nearest) {
        d.appendChild(el("p", null, "أقرب بند في تعليمات " + esc(company.name) + " لسؤالك:"));
        d.appendChild(candidateList(company, [nearest]));
      }
      var det = document.createElement("details");
      det.appendChild(el("summary", null, "كل بنود تعليمات " + esc(company.name)));
      var wrap = el("div", "chips");
      var seen = {};
      company.rows.forEach(function (row) {
        if (seen[row.topic]) return;
        seen[row.topic] = 1;
        var b = el("button", "chip", esc(row.topic));
        b.type = "button";
        b.onclick = function () {
          paint("الموضوع: " + row.topic + " — " + company.name, [{
            type: "answer", company: company, prose: row._say || "", hits: [{ row: row, score: 99 }]
          }]);
        };
        wrap.appendChild(b);
      });
      det.appendChild(wrap);
      d.appendChild(det);
    }
    return d;
  }

  function showCompany(c) {
    var box = document.getElementById("answers");
    box.innerHTML = "";
    paintCompany(box, c);
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function paintCompany(box, c) {
    var head = el("div", "card info");
    head.appendChild(el("h3", null, esc(c.name)));
    if (c.service) head.appendChild(el("p", null, esc(c.service)));
    if (c.contact) head.appendChild(el("p", null, "أرقام التواصل: " + esc(c.contact)));
    box.appendChild(head);
    var wrap = el("div", "chips");
    var seen = {};
    c.rows.forEach(function (row) {
      if (seen[row.topic]) return;
      seen[row.topic] = 1;
      var b = el("button", "chip", esc(row.topic));
      b.type = "button";
      b.onclick = function () {
        paint("الموضوع: " + row.topic + " — " + c.name, [{
          type: "answer", company: c, hits: [{ row: row, score: 99 }]
        }]);
      };
      wrap.appendChild(b);
    });
    box.appendChild(wrap);
  }

  /* ---------- wiring ---------- */
  document.getElementById("send").onclick = function () { ask(); };
  document.getElementById("q").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); }
  });

  var gateBtn = document.getElementById("gateBtn");
  if (gateBtn) gateBtn.addEventListener("click", function () {
    var p = (document.getElementById("pass") || {}).value || "";
    if (p) unlock(p);
  });
  var passInp = document.getElementById("pass");
  if (passInp) passInp.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter") { ev.preventDefault(); var p = passInp.value || ""; if (p) unlock(p); }
  });
  var lockBtn = document.getElementById("lockBtn");
  if (lockBtn) lockBtn.addEventListener("click", lockNow);

  load().then(function () {
    // shareable question link: #q=...
    var h = location.hash || "";
    if (h.indexOf("#q=") === 0) {
      try { ask(decodeURIComponent(h.slice(3)), true); } catch (e) {}
    }
  });

  // expose for tests
  window.__contracts = {
    debug: function (q) {
      var qn = norm(q), qt = tokens(q), out = [];
      var cs = detectCompanies(qn, qt);
      if (!cs.length && selectedCompany) cs = [selectedCompany];
      cs.forEach(function (c) {
        c.rows.forEach(function (r) {
          var sc = scoreRow(r, qn, qt);
          out.push({ co: c.name, topic: r.topic, score: +sc.score.toFixed(2), strong: sc.strong, cov: +coverage(sc.matched, qt).toFixed(2), keys: Object.keys(sc.matched).join(",") });
        });
      });
      out.sort(function (a, b) { return b.score - a.score; });
      return { unknown: unknownWords(qt), tokens: qt, top: out.slice(0, 6) };
    },
    ask: ask,
    answer: function (q) { return answer(q); },
    concepts: function () { return CONCEPTS; },
    matchDebug: function (c, q) {
      var qn = norm(q), qt = tokens(q);
      var out = { qTokens: qt, rows: [] };
      c.rows.forEach(function (r) {
        var sc = scoreConceptRow(r, qn, qt);
        if (sc.score > 0) out.rows.push({ n: r.n, concept: r._concept, score: +sc.score.toFixed(2), phraseLen: sc.phraseLen, rowExact: sc.rowExact, keys: Object.keys(sc.keyTokens) });
      });
      out.rows.sort(function (a, b) { return b.score - a.score; });
      out.rows = out.rows.slice(0, 6);
      out.result = matchConcepts(c, qn, qt);
      return out;
    },
    rowConcept: function (name, n) {
      var out = null;
      DATA.companies.forEach(function (c) {
        if (c.name !== name) return;
        c.rows.forEach(function (r) { if (r.n === n) out = r._concept; });
      });
      return out;
    },
    select: function (name) {
      selectedCompany = null;
      if (name) DATA.companies.forEach(function (c) { if (c.name === name || c.id === name) selectedCompany = c; });
      return selectedCompany ? selectedCompany.name : null;
    },
    match: function (c, q) { return matchConcepts(c, norm(q), tokens(q)); },
    score: function (c, q) {
      var qn = norm(q), qt = tokens(q);
      return c.rows.map(function (r) {
        var s = scoreConceptRow(r, qn, qt);
        return { topic: r.topic, concept: r._concept, score: +s.score.toFixed(2), strong: s.strong, cov: +coverage(s.matched, qt).toFixed(2), phraseLen: s.phraseLen };
      }).sort(function (a, b) { return b.score - a.score; }).slice(0, 6);
    },
    answerFull: function (q) { return answerFull(q); },
    unlock: function (p) { return unlock(p); },
    locked: function () { return !DATA; },
    ready: function () { return !!DATA; },
    data: function () { return DATA; }
  };
})();
