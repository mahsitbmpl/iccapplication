/**
 * Version 5.5: ICC Records. Every ICC record type with its count for a From–To range.
 * Tap a type (DAMA/DOR, Room Upgradation, ...) to see its patients; tap a patient to open the record.
 */
(function () {
  'use strict';
  var I = window.ICC, h = I.h, S = I.State;
  var Views = window.Views = window.Views || {};
  var IST = 5.5 * 3600000;

  function today() { return new Date(Date.now() + IST).toISOString().slice(0, 10); }
  function addDays(d, n) { return new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function dmy(day) { return day ? day.slice(8, 10) + '-' + day.slice(5, 7) + '-' + day.slice(0, 4) : ''; }
  function forms() { return (S.boot && S.boot.forms && S.boot.forms.forms) || []; }
  function formDef(kind) {
    var m = /^day_(ipd|opd)$/.exec(kind);
    if (m) { var n = formDef('night_' + m[1]); return n && Object.assign({}, n, { kind: kind, label: n.label.replace(/^Night/, 'Day') }); }
    return forms().filter(function (f) { return f.kind === kind; })[0];
  }

  /** The range shared by ICC Records, the Dashboard links and the Home links. */
  function range() {
    var r = {};
    try { r = JSON.parse(sessionStorage.getItem('icc.recrange') || '{}'); } catch (e) { r = {}; }
    var t = today();
    return { from: r.from && r.from <= t ? r.from : t, to: r.to && r.to <= t ? r.to : t };
  }
  function setRange(from, to) { sessionStorage.setItem('icc.recrange', JSON.stringify({ from: from, to: to })); }

  /** Open ICC Records for a type and range (used by the Dashboard and Home). */
  Views._openRecords = function (kind, from, to) {
    if (from) setRange(from, to || from);
    I.go('records' + (kind ? '/' + kind : ''));
  };

  /** From / To with quick choices. onChange(from, to). */
  Views._rangeBar = function (from0, to0, onChange, extra) {
    var t = today();
    var from = h('input', { type: 'date', value: from0, max: t, 'aria-label': 'From' });
    var to = h('input', { type: 'date', value: to0, max: t, 'aria-label': 'To' });
    function fire() {
      if (from.value > to.value) { var x = from.value; from.value = to.value; to.value = x; }
      onChange(from.value, to.value);
    }
    from.addEventListener('change', fire); to.addEventListener('change', fire);
    var quick = h('div', { class: 'chips quick' });
    [['Today', t, t], ['Yesterday', addDays(t, -1), addDays(t, -1)], ['7 days', addDays(t, -6), t], ['This month', t.slice(0, 8) + '01', t],
      ['Last month', addDays(t.slice(0, 8) + '01', -1).slice(0, 8) + '01', addDays(t.slice(0, 8) + '01', -1)]].forEach(function (q) {
      quick.appendChild(h('button', { class: 'chip' + (from0 === q[1] && to0 === q[2] ? ' on' : ''), onclick: function () { from.value = q[1]; to.value = q[2]; fire(); } }, q[0]));
    });
    return h('div', { class: 'rangebar' }, h('div', { class: 'toolbar wrap' }, h('label', { class: 'f inline' }, h('span', null, 'From'), from),
      h('label', { class: 'f inline' }, h('span', null, 'To'), to), h('span', { class: 'spacer' }), extra || null), quick);
  };

  Views.records = function (main, arg) {
    var kind = String(arg || '').split('/')[0];
    var r = range();
    var sub = h('div', { class: 'sub' }, 'Loading…');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, kind ? h('a', { href: '#/records', class: 'backlink' }, I.icon('back', 18)) : null,
      kind ? ' ' + Views._label(kind) : 'ICC Records'), sub)));
    // 5.7.1: records are added here too
    var redo = function () { I.swrClear(); load(); };
    var addable = Views._addKinds().filter(function (d) { return !kind || d.kind === kind; });
    if (I.can('active_feedback') && (!kind || kind === 'tablet')) addable.push({ kind: 'tablet' });       // 5.8: opens the tablet form
    var addOne = function (k) { if (k === 'tablet') I.go('tabletform'); else Views._addRecord(k, redo); };
    if (addable.length) main.lastChild.appendChild(h('button', { class: 'btn primary', onclick: function () {
      if (kind) { addOne(kind); return; }
      var m, chips = h('div', { class: 'chips' });
      addable.forEach(function (d) { chips.appendChild(h('button', { class: 'chip', onclick: function () { m.close(); addOne(d.kind); } }, '+ ' + Views._label(d.kind))); });
      m = I.modal('Add record', chips, [{ label: 'Cancel' }]);
    } }, I.icon('plus', 16), kind ? 'Add ' + Views._label(kind) : 'Add record'));
    var xl = kind ? h('button', { class: 'btn' }, I.icon('file', 16), 'Excel') : null;
    main.appendChild(Views._rangeBar(r.from, r.to, function (f, t) { setRange(f, t); I.clear(main); Views.records(main, arg); }, xl));
    var box = h('div');
    main.appendChild(box);
    I.clear(box).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…'));
    var data = null;
    function period() { return dmy(r.from) + (r.to !== r.from ? ' to ' + dmy(r.to) : ''); }
    function load() {
      I.swr('recordsView', kind ? { from: r.from, to: r.to, kind: kind } : { from: r.from, to: r.to }, function (d) {
        if (I.route().page !== 'records') return;
        data = d;
        if (kind) drawList(); else drawTypes();
      }).catch(function (e) { I.clear(box).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }
    function drawTypes() {
      I.clear(box);
      sub.textContent = data.total + ' record' + (data.total === 1 ? '' : 's') + ' · ' + period();
      var grid = h('div', { class: 'rectypes' });
      data.types.forEach(function (t) {
        grid.appendChild(h('button', { class: 'rectype' + (t.n ? '' : ' zero'), onclick: function () { I.go('records/' + t.kind); } },
          h('span', { class: 'n' }, String(t.n)), h('span', { class: 'l' }, t.label),
          t.pos || t.neg ? h('span', { class: 'pn' }, t.pos ? h('span', { class: 'ok' }, t.pos + ' positive') : null, t.neg ? h('span', { class: 'bad' }, t.neg + ' negative') : null) : null));
      });
      box.appendChild(grid);
    }
    function who(rec) {
      var m = rec.data && rec.data.manual;
      return m && m.name ? m.name : rec.name || '';
    }
    function drawList() {
      I.clear(box);
      var rows = data.rows;
      sub.textContent = rows.length + ' record' + (rows.length === 1 ? '' : 's') + ' · ' + period();
      if (!rows.length) { box.appendChild(h('div', { class: 'card' }, h('p', { class: 'muted' }, 'No ' + data.label + ' records for these dates.'))); return; }
      var q = h('input', { type: 'search', placeholder: 'Search name, bed, IP No', 'aria-label': 'Search records' });
      var ul = h('ul', { class: 'reclist' });
      rows.forEach(function (rec) {
        var bed = rec.bed || (rec.data && rec.data.snap && rec.data.snap.bed) || '';
        var li = h('li', { tabindex: 0, 'data-q': [who(rec), bed, rec.admn, rec.umr, rec.floor].join(' ').toLowerCase(),
          onclick: function () { Views._showRecord(rec, function () { I.swrClear(); load(); }); },
          onkeydown: function (e) { if (e.key === 'Enter') Views._showRecord(rec, function () { I.swrClear(); load(); }); } },
          h('div', { class: 'recmain' }, h('span', { class: 'bed' }, bed || '—'),
            h('span', { class: 'rectext' }, h('b', null, who(rec) || data.label), rec.admn ? h('span', { class: 'small muted' }, ' · ' + rec.admn) : null,
              h('div', { class: 'small' }, Views._summary(rec.k, rec.data) || '')),
            Views._stBadge(rec), rec.manual ? h('span', { class: 'badge warn' }, 'Not from HIS') : null),
          h('div', { class: 'small muted' }, [dmy(rec.d) + ' ' + I.t12(rec.ts), rec.floor, rec.unit, rec.u].filter(String).join(' · '),
            rec.admn ? h('a', { href: '#/patient/' + encodeURIComponent(rec.admn), class: 'cardlink', onclick: function (e) { e.stopPropagation(); } }, ' · Patient card') : null));
        ul.appendChild(li);
      });
      q.addEventListener('input', function () {
        var w = q.value.trim().toLowerCase();
        ul.querySelectorAll('li').forEach(function (li) { li.style.display = !w || li.getAttribute('data-q').indexOf(w) >= 0 ? '' : 'none'; });
      });
      box.appendChild(h('div', { class: 'card' }, h('div', { class: 'searchbox' }, I.icon('search', 16), q), ul));
    }
    if (xl) xl.addEventListener('click', function () {
      if (!data || !data.rows) return;
      xl.disabled = true;
      var def = formDef(kind) || { fields: kind === 'tablet' ? [{ k: 'nps', l: 'NPS' }, { k: 'score', l: 'Score' }, { k: 'feedback', l: 'Feedback' }] : [] };
      var fields = def.fields.filter(function (f) { return ['occupations', 'sdpe'].indexOf(f.t) < 0 && !f.old; });
      var head = ['Sr No', 'Date', 'Time', 'Patient', 'IP No', 'UMR / UHID', 'Bed', 'Floor', 'Unit'].concat(fields.map(function (f) { return f.l; }))
        .concat(['Positive/Negative', 'Department', 'By']);
      var val = function (v) { return v === undefined || v === null ? '' : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? '' : v; };
      var rows = data.rows.map(function (rec, i) {
        var m = (rec.data && rec.data.manual) || {}, sn = (rec.data && rec.data.snap) || {};
        return [i + 1, dmy(rec.d), I.t12(rec.ts), who(rec), rec.admn, rec.umr || m.uhid || '', rec.bed || sn.bed || '', rec.floor, rec.unit || sn.unit || '']
          .concat(fields.map(function (f) { return val(rec.data[f.k]); })).concat([rec.st, rec.dep, rec.u]);
      });
      Promise.all([I.loadLib('xlsx'), I.Api.call('recordsView', { from: r.from, to: r.to, kind: kind, excel: true }).catch(function () {})]).then(function () {
        var X = window.XlsxExport, title = data.label + ' · ' + period();
        return X.save(X.buildTable(data.label, title, head, rows), data.label + ' ' + period() + '.xlsx', { title: data.label, period: period(), freezeCols: 4 });
      }).catch(function (e) { I.toast(I.errText(e), true); }).then(function () { xl.disabled = false; });
    });
    load();
  };
})();
