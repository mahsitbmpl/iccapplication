/**
 * Version 5.3: Feedback section.
 *  - All feedback: floor round / active feedback, Google reviews, discharge calls and tablet feedback in one
 *    list, with filters (dates, type, floor, unit, negative only, not resolved), resolve and send to HOD.
 *  - Discharge Feedback (Tablet): 5.7 the form filled on the tablet in the app (and older tablet software files).
 */
(function () {
  'use strict';
  var I = window.ICC, h = I.h, S = I.State;
  var Views = window.Views = window.Views || {};
  var IST = 5.5 * 3600000;
  function dayOf(ms) { return new Date(ms + IST).toISOString().slice(0, 10); }
  function today() { return dayOf(Date.now()); }
  function dmy(day) { return day ? day.slice(8, 10) + '-' + day.slice(5, 7) + '-' + day.slice(0, 4) : ''; }
  var TYPES = [['', 'All types'], ['round', 'Floor round'], ['active_feedback', 'Active feedback (older)'], ['google_review', 'Google review'],
    ['discharge_call', 'Discharge Feedback Call'], ['tablet', 'Discharge Feedback (Tablet)']];
  var TYPE_LABEL = { round: 'Floor round', active_feedback: 'Active feedback', google_review: 'Google review', discharge_call: 'Discharge Feedback Call', tablet: 'Discharge Feedback (Tablet)' };

  function typeOf(r) { return r.k === 'active_feedback' && r.data && r.data.round ? 'round' : r.k; }
  function unitNow() {
    var m = {};
    I.indexObjects().forEach(function (o) { m[o.admn_no] = o.unit; });
    return m;
  }
  function textOf(r) {
    var d = r.data || {};
    if (r.k === 'tablet') return (d.src === 'app' ? 'NPS ' + d.nps : 'Score ' + d.score) + (d.feedback ? ' · ' + d.feedback : '');
    if (r.k === 'google_review') return (d.stars ? d.stars + '★ · ' : '') + (d.review || '');
    return d.feedback || d.outcome || Views._summary(r.k, d) || '';
  }

  /** Every feedback in one list. arg 'open' = negative and not resolved. */
  Views.feedback = function (main, arg) {
    var saved = {};
    try { saved = JSON.parse(sessionStorage.getItem('icc.fbf') || '{}'); } catch (e) { saved = {}; }
    var f = Object.assign({ from: dayOf(Date.now() - 6 * 86400000), to: today(), type: '', floor: '', unit: '', neg: false, open: false, q: '' }, saved);
    if (arg === 'open') { f.neg = true; f.open = true; f.from = dayOf(Date.now() - 7 * 86400000); f.to = today(); }
    var from = h('input', { type: 'date', value: f.from, max: today(), 'aria-label': 'From' });
    var to = h('input', { type: 'date', value: f.to, max: today(), 'aria-label': 'To' });
    var type = h('select', { 'aria-label': 'Type' });
    TYPES.forEach(function (t) { type.appendChild(h('option', { value: t[0], selected: t[0] === f.type ? 'selected' : null }, t[1])); });
    var floor = h('select', { 'aria-label': 'Floor' }, h('option', { value: '' }, 'All floors'));
    (S.boot.settings.report_groups || []).forEach(function (g) { floor.appendChild(h('option', { value: g.name, selected: g.name === f.floor ? 'selected' : null }, g.name)); });
    var unit = h('select', { 'aria-label': 'Unit' }, h('option', { value: '' }, 'All units'));
    (S.boot.settings.units || []).concat(['Unassigned']).forEach(function (u) { unit.appendChild(h('option', { value: u, selected: u === f.unit ? 'selected' : null }, u)); });
    var neg = h('input', { type: 'checkbox', checked: f.neg });
    var open = h('input', { type: 'checkbox', checked: f.open });
    var q = h('input', { type: 'search', placeholder: 'Search name, bed, IP No, text', value: f.q });
    var kpis = h('div', { class: 'fbkpis' });
    var box = h('div');
    var xl = h('button', { class: 'btn' }, I.icon('file', 16), 'Excel');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'All feedback'),
      h('div', { class: 'sub' }, 'Floor round, Google reviews, discharge feedback calls and Discharge Feedback (Tablet). Tap a row to resolve or send to the HOD.')), xl));
    main.appendChild(h('div', { class: 'card' },
      h('div', { class: 'toolbar wrap' }, h('label', { class: 'f inline' }, h('span', null, 'From'), from), h('label', { class: 'f inline' }, h('span', null, 'To'), to),
        type, floor, unit,
        h('label', { class: 'check' }, neg, ' Negative only'), h('label', { class: 'check' }, open, ' Not resolved')),
      h('div', { class: 'searchbox' }, I.icon('search'), q), kpis, box));
    var acts = null, tabs = null, shown = 60;

    function keep() {
      f = { from: from.value, to: to.value, type: type.value, floor: floor.value, unit: unit.value, neg: neg.checked, open: open.checked, q: q.value };
      sessionStorage.setItem('icc.fbf', JSON.stringify(f));
    }
    function load() {
      keep();
      acts = null; tabs = null;
      I.clear(box).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…'));
      var p = { from: from.value, to: to.value, kinds: ['active_feedback', 'google_review', 'discharge_call'] };
      I.swr('listActivities', p, function (d) { acts = d.records; draw(); }).catch(function (e) { I.clear(box).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
      I.swr('listTablet', { from: from.value, to: to.value }, function (d) {
        tabs = d.records.map(function (t) {
          return { id: 'TF:' + t.admn + ':' + t.ts, k: 'tablet', d: t.day, ts: t.ts, admn: t.admn, umr: t.umr, name: t.name, st: t.sentiment,
            data: { src: t.src, nps: t.nps, score: t.score, feedback: t.feedback, ratings: t.ratings, comments: t.comments, doctor: t.doctor }, floor: '', u: t.by || 'Tablet' };
        });
        draw();
      }).catch(function () { tabs = []; draw(); });
    }
    function rows() {
      var units = unitNow(), groups = S.boot.settings.units || [];
      var all = (acts || []).filter(function (r) { return r.k !== 'discharge_call' || (r.data && (r.data.feedback || r.st)); }).concat(tabs || []);
      var words = q.value.trim().toLowerCase().split(/\s+/).filter(String);
      return all.map(function (r) {
        var sn = (r.data && r.data.snap) || {};
        r._unit = sn.unit || units[r.admn] || '';
        r._bed = sn.bed || '';
        r._floor = r.floor || sn.report_group || '';
        r._type = typeOf(r);
        return r;
      }).filter(function (r) {
        if (f.type && r._type !== f.type) return false;
        if (f.floor && r._floor !== f.floor) return false;
        if (f.unit === 'Unassigned' && r._unit && groups.indexOf(r._unit) >= 0) return false;
        if (f.unit && f.unit !== 'Unassigned' && r._unit !== f.unit) return false;
        if (f.neg && r.st !== 'Negative') return false;
        if (f.open && (r.data && (r.data.resolved === 'Yes' || r.data.cs === 'closed'))) return false;
        if (words.length) {
          var hay = [r.name, r.admn, r.umr, r._bed, textOf(r), r.dep, r._unit].join(' ').toLowerCase();
          if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) return false;
        }
        return true;
      }).sort(function (a, b) { return b.ts - a.ts; });
    }
    function draw() {
      if (I.route().page !== 'feedback') return;
      keep();
      if (!acts) return;
      var list = rows();
      var negs = list.filter(function (r) { return r.st === 'Negative'; });
      var openNeg = negs.filter(function (r) { return !(r.data && (r.data.resolved === 'Yes' || r.data.cs === 'closed')); });
      I.clear(kpis);
      [[list.length, 'feedback'], [list.filter(function (r) { return r.st === 'Positive'; }).length, 'positive'], [negs.length, 'negative'], [openNeg.length, 'negative not resolved']]
        .forEach(function (k, i) { kpis.appendChild(h('div', { class: 'fbk' + (i === 3 && k[0] ? ' bad' : '') }, h('b', null, String(k[0])), h('span', null, k[1]))); });
      I.clear(box);
      if (!list.length) { box.appendChild(h('p', { class: 'muted' }, 'No feedback with these filters.')); return; }
      var ul = h('ul', { class: 'reclist fblist' });
      list.slice(0, shown).forEach(function (r) {
        ul.appendChild(h('li', { 'data-act': r.id, tabindex: 0, class: r.st === 'Negative' ? 'neg' : null, onclick: function () { open1(r); } },
          h('div', { class: 'recmain' }, h('span', { class: 'badge grey' }, TYPE_LABEL[r._type] || r.k),
            h('span', { class: 'rectext' }, textOf(r)), Views._stBadge(r)),
          h('div', { class: 'small muted' }, dmy(r.d) + ' · ' + (r.name || (r.data && r.data.reviewer) || 'On floor') + (r._bed ? ' · bed ' + r._bed : '') +
            (r.admn ? ' · IP ' + r.admn : '') + (r._floor ? ' · ' + r._floor : '') + (r._unit ? ' · ' + r._unit : '') + (r.dep ? ' · ' + r.dep : '') + ' · ' + r.u)));
      });
      box.appendChild(ul);
      if (list.length > shown) box.appendChild(h('button', { class: 'btn small', onclick: function () { shown += 60; draw(); } }, 'Show more (' + (list.length - shown) + ')'));
    }
    function open1(r) {
      if (r.k === 'tablet') {
        // Tablet rows go to the HOD from the patient card (they belong to an admission).
        if (r.admn) { I.go('patient/' + encodeURIComponent(r.admn)); return; }
        Views._showRecord(r, load, null);
        return;
      }
      Views._showRecord(r, function () { I.swrClear(); load(); }, null);
    }
    [from, to].forEach(function (x) { x.addEventListener('change', load); });
    [type, floor, unit, neg, open].forEach(function (x) { x.addEventListener('change', function () { shown = 60; draw(); }); });
    var t = null;
    q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { shown = 60; draw(); }, 150); });
    xl.addEventListener('click', function () {
      if (!acts) return;
      xl.disabled = true;
      I.loadLib('xlsx').then(function () { return window.XlsxExport.feedbackWorkbook(rows(), { from: from.value, to: to.value, filters: f, typeLabel: TYPE_LABEL }); })
        .then(function () { I.toast('Excel ready'); }).catch(function (e) { I.toast(I.errText(e), true); }).then(function () { xl.disabled = false; });
    });
    load();
  };

  /* ================= 5.7: Discharge Feedback (Tablet) ================= */

  function tform() { return (S.boot.settings && S.boot.settings.tablet_form) || { questions: [], nps_key: 'recommend', detractor_max: 6, passive_max: 8 }; }
  function band(n, f) {
    if (n === '' || n === null || n === undefined) return '';
    return n <= f.detractor_max ? 'Detractor' : (n <= f.passive_max ? 'Passive' : 'Promoter');
  }
  /** NPS figures of a list of forms: {forms, n, pro, pas, det, nps}. */
  function npsOf(list, f) {
    var o = { forms: list.length, n: 0, pro: 0, pas: 0, det: 0, nps: null };
    list.forEach(function (t) {
      var b = band(t.nps, f);
      if (!b) return;
      o.n++;
      if (b === 'Promoter') o.pro++; else if (b === 'Passive') o.pas++; else o.det++;
    });
    if (o.n) o.nps = Math.round((o.pro - o.det) / o.n * 100);
    return o;
  }
  Views._npsOf = npsOf;

  /** Forms and NPS for a date range; "New feedback form" opens the patient list for the tablet. */
  Views.tablet = function (main) {
    var from = h('input', { type: 'date', value: dayOf(Date.now() - 6 * 86400000), max: today(), 'aria-label': 'From' });
    var to = h('input', { type: 'date', value: today(), max: today(), 'aria-label': 'To' });
    var kpis = h('div', { class: 'fbkpis npskpis' });
    var box = h('div');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Discharge Feedback (Tablet)'),
      h('div', { class: 'sub' }, 'Forms the patients fill on the tablet. Tap a form to see every answer.')),
      I.can('active_feedback') ? h('a', { class: 'btn primary', href: '#/tabletform' }, I.icon('plus', 16), 'New feedback form') : null));
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'toolbar' }, h('label', { class: 'f inline' }, h('span', null, 'From'), from),
      h('label', { class: 'f inline' }, h('span', null, 'To'), to)), kpis, box,
      I.can('upload') ? h('p', { class: 'small muted' }, 'Forms from the old tablet software can still be uploaded on the ', h('a', { href: '#/upload' }, 'Upload page'), '.') : null));
    function load() {
      I.clear(box).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…'));
      I.swr('listTablet', { from: from.value, to: to.value }, function (d) {
        var f = d.form || tform();
        var st = npsOf(d.records, f);
        I.clear(kpis);
        [[st.nps === null ? '—' : String(st.nps), 'NPS', st.nps === null ? '' : (st.nps >= 50 ? ' good' : st.nps < 0 ? ' bad' : '')],
          [String(st.forms), 'forms', ''], [st.pro + (st.n ? ' · ' + Math.round(st.pro / st.n * 100) + '%' : ''), 'promoters (' + (f.passive_max + 1) + '–10)', ''],
          [st.pas + (st.n ? ' · ' + Math.round(st.pas / st.n * 100) + '%' : ''), 'passives (' + (f.detractor_max + 1) + '–' + f.passive_max + ')', ''],
          [st.det + (st.n ? ' · ' + Math.round(st.det / st.n * 100) + '%' : ''), 'detractors (0–' + f.detractor_max + ')', st.det ? ' bad' : '']]
          .forEach(function (k) { kpis.appendChild(h('div', { class: 'fbk' + k[2] }, h('b', null, k[0]), h('span', null, k[1]))); });
        I.clear(box);
        if (!d.records.length) { box.appendChild(h('p', { class: 'muted' }, 'No feedback for these dates.')); return; }
        var ul = h('ul', { class: 'reclist' });
        d.records.forEach(function (t) {
          var b = t.src === 'app' ? band(t.nps, f) : '';
          var rec = { id: 'TF' + t.ts.toString(36) + t.admn, k: 'tablet', d: t.day, ts: t.ts, admn: t.admn, umr: t.umr, name: t.name, st: t.sentiment, u: t.by || 'Tablet',
            data: { src: t.src, nps: t.nps, score: t.score, feedback: t.feedback, ratings: t.ratings, comments: t.comments } };
          ul.appendChild(h('li', { tabindex: 0, class: t.sentiment === 'Negative' ? 'neg' : null, onclick: function () { Views._showRecord(rec, load, null); } },
            h('div', { class: 'recmain' }, h('span', { class: 'rectext' }, t.name + ' · ' + (t.src === 'app' ? 'NPS ' + t.nps : 'score ' + t.score) + (t.feedback ? ' · ' + t.feedback : '')),
              b ? h('span', { class: 'badge ' + (b === 'Promoter' ? 'ok' : b === 'Passive' ? 'grey' : 'bad') }, b)
                : (t.sentiment ? h('span', { class: 'badge ' + (t.sentiment === 'Positive' ? 'ok' : t.sentiment === 'Neutral' ? 'grey' : 'bad') }, t.sentiment) : null)),
            h('div', { class: 'small muted' }, dmy(t.day) + ' ' + I.t12(t.ts) + (t.admn ? ' · IP ' + t.admn : '') + (t.doctor ? ' · ' + t.doctor : '') +
              (t.src === 'app' ? ' · on the tablet' + (t.by ? ' (' + t.by + ')' : '') : ' · tablet software file'))));
        });
        box.appendChild(ul);
      }).catch(function (e) { I.clear(box).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }
    from.addEventListener('change', load); to.addEventListener('change', load);
    load();
  };

  /**
   * The form on the tablet, full screen. No patient chosen: the list to pick from (staff).
   * After Submit: thank-you screen, then the next patient.
   */
  Views.tabletform = function (main, admn) {
    if (!I.can('active_feedback')) { main.appendChild(h('div', { class: 'msg err' }, 'No permission.')); return; }
    if (!admn) return picker(main);
    var o = I.indexObjects().filter(function (x) { return x.admn_no === admn; })[0];
    if (!o) { main.appendChild(h('div', { class: 'msg err' }, 'Patient ' + admn + ' not found on this device. Go back and search again.')); return; }
    form(main, o);
  };

  function exitBar(onClose) {
    return h('div', { class: 'tf-exit' }, h('button', { class: 'btn small', onclick: onClose, 'aria-label': 'Close the form' }, I.icon('x', 16), 'Close'));
  }

  function picker(main) {
    var q = h('input', { type: 'search', placeholder: 'Search name, bed, IP No', autofocus: true });
    var box = h('div');
    main.appendChild(exitBar(function () { I.go('tablet'); }));
    main.appendChild(h('div', { class: 'card tf-pick' }, h('h1', null, 'Discharge Feedback (Tablet)'),
      h('p', { class: 'muted' }, 'Choose the patient, then hand the tablet to the patient or relative.'),
      h('div', { class: 'searchbox' }, I.icon('search'), q), box));
    var since = Date.now() - 3 * 86400000;
    function draw() {
      var words = q.value.trim().toLowerCase().split(/\s+/).filter(String);
      var list = I.indexObjects().filter(function (x) {
        if (!(x.status === 'IN' || (x.dis_dt && x.dis_dt >= since))) return false;
        return words.every(function (w) { return x._s.indexOf(w) >= 0; });
      }).sort(function (a, b) {
        // discharged today first (the usual moment for this form), then by bed
        var da = a.status === 'IN' ? 0 : a.dis_dt, db = b.status === 'IN' ? 0 : b.dis_dt;
        if (da !== db) return db - da;
        return String(a.bed).localeCompare(String(b.bed), undefined, { numeric: true });
      }).slice(0, 80);
      I.clear(box);
      if (!list.length) { box.appendChild(h('p', { class: 'muted' }, 'No patient found.')); return; }
      var ul = h('ul', { class: 'reclist' });
      list.forEach(function (x) {
        ul.appendChild(h('li', { tabindex: 0, onclick: function () { I.go('tabletform/' + encodeURIComponent(x.admn_no)); } },
          h('div', { class: 'recmain' }, h('span', { class: 'rectext' }, (x.bed ? x.bed + ' · ' : '') + x.name),
            h('span', { class: 'badge ' + (x.status === 'IN' ? 'ok' : 'grey') }, x.status === 'IN' ? 'In-house' : 'Discharged ' + dmy(dayOf(x.dis_dt)))),
          h('div', { class: 'small muted' }, 'IP ' + x.admn_no + ' · UMR ' + x.umr_no + (x.group ? ' · ' + x.group : ''))));
      });
      box.appendChild(ul);
    }
    var t = null;
    q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(draw, 120); });
    draw();
  }

  function form(main, o) {
    var f = tform();
    var qs = f.questions.filter(function (x) { return x.on !== false; });
    var ratings = {}, comments = {}, dirty = false;
    var err = h('div', { role: 'alert' });
    var who = h('div', { class: 'tf-who' });
    function whoRow(k, v) { return v ? h('div', null, h('span', null, k), h('b', null, v)) : null; }
    function fillWho(age) {
      I.clear(who);
      [whoRow('Patient', o.name), whoRow('UHID', o.umr_no), whoRow('IPD No', o.admn_no), whoRow('Age / Sex', age), whoRow('Bed', o.bed)]
        .forEach(function (x) { if (x) who.appendChild(x); });
    }
    fillWho(S.patients[o.admn_no] && S.patients[o.admn_no].age_sex);
    if (!(S.patients[o.admn_no] && S.patients[o.admn_no].age_sex)) {
      I.Api.call('getPatient', { admn_no: o.admn_no }).then(function (p) { S.patients[o.admn_no] = p; fillWho(p.age_sex); }).catch(function () {});
    }
    main.appendChild(exitBar(function () {
      if (dirty && !window.confirm('Close the form? The answers are not saved.')) return;
      I.go('tabletform');
    }));
    var wrap = h('div', { class: 'tf' });
    wrap.appendChild(h('div', { class: 'tf-head' },
      h('div', { class: 'tf-hosp' }, 'Marengo Asia Hospitals · ' + S.boot.branch.name),
      h('h1', null, 'Patient Feedback Form'),
      h('p', null, 'Your feedback helps us improve the care we give. Score each service from 0 to 10.'),
      h('p', { class: 'gu' }, 'દરેક સેવાને 0 થી 10 સુધી ગુણ આપો.'),
      who));
    var npsCard = null;
    qs.forEach(function (x, i) {
      var isNps = x.key === f.nps_key;
      var btns = [];
      var scale = h('div', { class: 'tf-scale', role: 'radiogroup', 'aria-label': x.en });
      for (var n = 0; n <= 10; n++) (function (n) {
        var b = h('button', { type: 'button', class: 'tf-n', role: 'radio', 'aria-checked': 'false', 'aria-label': x.en + ': ' + n, onclick: function () {
          ratings[x.key] = n; dirty = true; I.clear(err);
          btns.forEach(function (y, k) { y.classList.toggle('on', k === n); y.setAttribute('aria-checked', k === n ? 'true' : 'false'); });
          card.classList.remove('missing');
        } }, String(n));
        btns.push(b);
        scale.appendChild(b);
      })(n);
      var com = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Comment (optional) / ટિપ્પણી', oninput: function () { comments[x.key] = com.value; dirty = true; } });
      var comWrap = h('div', { class: 'tf-com hidden' }, com);
      var comBtn = h('button', { type: 'button', class: 'linkbtn small', onclick: function () { comWrap.classList.remove('hidden'); comBtn.classList.add('hidden'); com.focus(); } }, '+ Add a comment');
      var card = h('section', { class: 'tf-q' + (isNps ? ' nps' : '') },
        h('div', { class: 'tf-qt' }, h('span', { class: 'tf-no' }, String(i + 1)),
          h('div', null, h('div', { class: 'en' }, x.en, isNps ? h('span', { class: 'req' }, ' *') : null), x.gu ? h('div', { class: 'gu' }, x.gu) : null)),
        scale,
        isNps ? h('div', { class: 'tf-ends' }, h('span', null, 'Not at all likely'), h('span', null, 'Extremely likely')) : h('div', { class: 'tf-ends' }, h('span', null, 'Poor'), h('span', null, 'Excellent')),
        comBtn, comWrap);
      if (isNps) npsCard = card;
      wrap.appendChild(card);
    });
    var sugg = h('textarea', { rows: 3, maxlength: 2000, oninput: function () { dirty = true; } });
    wrap.appendChild(h('section', { class: 'tf-q' }, h('div', { class: 'tf-qt' }, h('div', null,
      h('div', { class: 'en' }, f.suggestions_en || 'Any other suggestions'), f.suggestions_gu ? h('div', { class: 'gu' }, f.suggestions_gu) : null)), sugg));
    var pad = Views._sigPad(null, 'Signature of the patient / relative · સહી');
    pad.el.querySelector('canvas').addEventListener('pointerdown', function () { dirty = true; I.clear(err); pad.el.parentNode.classList.remove('missing'); });
    wrap.appendChild(h('section', { class: 'tf-q tf-sig' }, pad.el));
    var submit = h('button', { class: 'btn primary tf-submit', onclick: send }, 'Submit feedback');
    wrap.appendChild(err);
    wrap.appendChild(submit);
    if (f.closing) wrap.appendChild(h('div', { class: 'tf-closing' }, f.closing));
    main.appendChild(wrap);
    setTimeout(function () { pad.resize(); }, 60);

    function fail(msg, el) {
      I.clear(err).appendChild(h('div', { class: 'msg err' }, msg));
      if (el) { el.classList.add('missing'); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    }
    function send() {
      I.clear(err);
      if (ratings[f.nps_key] === undefined) return fail('Please answer the question marked * (how likely you are to recommend us).', npsCard);
      var sig = pad.dataUrl();
      if (!sig) return fail('Please sign in the box.', pad.el.parentNode);
      submit.disabled = true;
      submit.textContent = 'Saving…';
      var body = { admn_no: o.admn_no, ratings: ratings, comments: comments, suggestion: sugg.value, sig: sig };
      I.saveOrQueue('saveTabletFeedback', body, 'Discharge Feedback (Tablet) · ' + o.name).then(function (r) {
        delete S.patients[o.admn_no];
        I.swrClear && I.swrClear();
        thanks(main, r && r.queued);
        if (!(r && r.queued)) window.App.dataChanged();
      }).catch(function (e) { submit.disabled = false; submit.textContent = 'Submit feedback'; fail(I.errText(e)); });
    }
  }

  function thanks(main, queued) {
    var f = tform();
    I.clear(main);
    window.scrollTo(0, 0);
    main.appendChild(h('div', { class: 'tf-thanks' },
      h('div', { class: 'tf-tick' }, I.icon('check', 40)),
      h('h1', null, 'Thank you'), h('p', { class: 'gu big' }, 'આભાર'),
      h('p', null, 'Your feedback has been received.'),
      f.closing ? h('div', { class: 'tf-closing' }, f.closing) : null,
      queued ? h('p', { class: 'msg warn small' }, 'No connection: the form is kept on this tablet and is sent when the connection is back.') : null,
      h('div', { class: 'row gap' },
        h('a', { class: 'btn primary', href: '#/tabletform' }, 'Next patient'),
        h('a', { class: 'btn', href: '#/tablet' }, 'Done'))));
  }
})();
