/**
 * Version 5.3: Feedback section.
 *  - All feedback: floor round / active feedback, Google reviews, discharge calls and tablet feedback in one
 *    list, with filters (dates, type, floor, unit, negative only, not resolved), resolve and send to HOD.
 *  - Tablet feedback: the uploaded tablet survey rows.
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
    ['discharge_call', 'Discharge call'], ['tablet', 'Tablet']];
  var TYPE_LABEL = { round: 'Floor round', active_feedback: 'Active feedback', google_review: 'Google review', discharge_call: 'Discharge call', tablet: 'Tablet' };

  function typeOf(r) { return r.k === 'active_feedback' && r.data && r.data.round ? 'round' : r.k; }
  function unitNow() {
    var m = {};
    I.indexObjects().forEach(function (o) { m[o.admn_no] = o.unit; });
    return m;
  }
  function textOf(r) {
    var d = r.data || {};
    if (r.k === 'tablet') return 'Score ' + d.score + (d.feedback ? ' · ' + d.feedback : '');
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
      h('div', { class: 'sub' }, 'Floor round, Google reviews, discharge calls and tablet feedback. Tap a row to resolve or send to the HOD.')), xl));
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
            data: { score: t.score, feedback: t.feedback, ratings: t.ratings, doctor: t.doctor }, floor: '', u: 'Tablet' };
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

  /** Tablet survey rows (uploaded on the Upload page). */
  Views.tablet = function (main) {
    var from = h('input', { type: 'date', value: dayOf(Date.now() - 6 * 86400000), max: today(), 'aria-label': 'From' });
    var to = h('input', { type: 'date', value: today(), max: today(), 'aria-label': 'To' });
    var box = h('div');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Tablet feedback'),
      h('div', { class: 'sub' }, 'Rows from the tablet survey software. Upload the file on the Upload page.')),
      I.can('upload') ? h('a', { class: 'btn', href: '#/upload' }, I.icon('upload', 16), 'Upload tablet file') : null));
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'toolbar' }, h('label', { class: 'f inline' }, h('span', null, 'From'), from),
      h('label', { class: 'f inline' }, h('span', null, 'To'), to)), box));
    function load() {
      I.clear(box).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…'));
      I.swr('listTablet', { from: from.value, to: to.value }, function (d) {
        I.clear(box);
        if (!d.records.length) { box.appendChild(h('p', { class: 'muted' }, 'No tablet feedback for these dates.')); return; }
        var ul = h('ul', { class: 'reclist' });
        d.records.forEach(function (t) {
          ul.appendChild(h('li', { tabindex: 0, onclick: function () { if (t.admn) I.go('patient/' + encodeURIComponent(t.admn)); } },
            h('div', { class: 'recmain' }, h('span', { class: 'rectext' }, t.name + ' · score ' + t.score + (t.feedback ? ' · ' + t.feedback : '')),
              t.sentiment ? h('span', { class: 'badge ' + (t.sentiment === 'Positive' ? 'ok' : 'bad') }, t.sentiment) : null),
            h('div', { class: 'small muted' }, dmy(t.day) + (t.admn ? ' · IP ' + t.admn : '') + (t.umr ? ' · UMR ' + t.umr : '') + (t.doctor ? ' · ' + t.doctor : ''))));
        });
        box.appendChild(ul);
      }).catch(function (e) { I.clear(box).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }
    from.addEventListener('change', load); to.addEventListener('change', load);
    load();
  };
})();
