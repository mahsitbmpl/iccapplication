/**
 * Version 5.2: Emergency (ER) module — register, follow-up calls, night call report, LAMA tracker, summary.
 */
(function () {
  'use strict';
  var I = window.ICC, h = I.h, S = I.State;
  var Views = window.Views = window.Views || {};
  var IST = 5.5 * 3600000;

  function today() { return new Date(Date.now() + IST).toISOString().slice(0, 10); }
  function dmy(day) { return day ? day.slice(8, 10) + '-' + day.slice(5, 7) + '-' + day.slice(0, 4) : ''; }
  function istDay(ms) { return ms ? new Date(Number(ms) + IST).toISOString().slice(0, 10) : ''; }
  function istHM(ms) { return ms ? new Date(Number(ms) + IST).toISOString().slice(11, 16) : ''; }
  function fromParts(day, hm) { return day && hm ? Date.parse(day + 'T' + hm + ':00Z') - IST : ''; }
  function t12(ms) {
    if (!ms) return '';
    var hm = istHM(ms), hh = Number(hm.slice(0, 2));
    return ((hh + 11) % 12 + 1) + ':' + hm.slice(3) + (hh < 12 ? ' AM' : ' PM');
  }
  function loading(box) { I.clear(box).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…')); }
  function fail(box, e) { I.clear(box).appendChild(h('div', { class: 'msg err' }, I.errText(e))); }
  function ageSex(v) { return [v.age, v.sex].filter(String).join('/'); }
  function prevDay(d) { return new Date(Date.parse(d + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10); }
  var LEFT = ['LAMA', 'DAMA', 'Referred out'];
  var ADMITTED = ['Admitted - Ward', 'Admitted - ICU', 'Cath lab / OT'];
  var TRIAGE_CLS = { Red: 'bad', Yellow: 'warn', Green: 'ok', Blue: 'grey', 'Brought dead': 'bad' };
  var lastLists = null;
  /** 5.8: the lists open on "Others": SOCH and Chemo patients are not part of ER. */
  function grp0() { var g = sessionStorage.getItem('icc.ergrp'); return g === null ? 'Others' : g; }
  /** Feedback typed on the visit and the follow-up call, in one line. */
  function fbText(v) { return [v.fb_text, v.fu_status ? 'Call: ' + v.fu_status + (v.fu_note ? ': ' + v.fu_note : '') : ''].filter(String).join(' · '); }
  function fbSent(v) { return v.fb_sentiment || (/positive/.test(v.fu_status || '') ? 'Positive' : /negative/.test(v.fu_status || '') ? 'Negative' : ''); }
  function fbLine(v) {
    var t = fbText(v), st = fbSent(v);
    return t || st ? h('div', { class: 'small erfb' }, st ? h('span', { class: 'badge ' + (st === 'Positive' ? 'ok' : 'bad') }, st) : null, t ? ' Feedback: ' + t : '') : null;
  }

  /** 5.4: the Excel library loads only when a file is read or made. */
  function withXlsx() { return I.loadLib('xlsx'); }
  function tabsBar(cur) {
    var t = h('div', { class: 'tabs scroll' });
    [['reg', 'Register'], ['ipd', 'IPD'], ['opd', 'OPD'], ['calls', 'Follow-up calls'], ['night', 'Night report'], ['lama', 'LAMA / DAMA'], ['sum', 'Summary']].forEach(function (x) {
      t.appendChild(h('button', { class: x[0] === cur ? 'on' : '', onclick: function () { I.go('er/' + x[0]); } }, x[1]));
    });
    return t;
  }

  Views.er = function (main, arg) {
    var parts = String(arg || '').split('/');
    var tab = ['reg', 'ipd', 'opd', 'calls', 'night', 'lama', 'sum'].indexOf(parts[0]) >= 0 ? parts[0] : 'reg';
    var sub = h('div', { class: 'sub' }, '');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Emergency (ER)'), sub)));
    main.appendChild(tabsBar(tab));
    if (tab === 'ipd' || tab === 'opd') { ipdOpd(main, tab, parts.slice(1), sub); return; }
    ({ reg: register, calls: calls, night: night, lama: lamaTab, sum: summary })[tab](main, parts[1], sub, parts[2]);
  };

  /* ================= REGISTER ================= */

  function register(main, d0, sub, d1) {
    var day = /^\d{4}-\d{2}-\d{2}$/.test(d0 || '') ? d0 : today();
    // 5.5: From–To. One day shows the day's register; several days list every visit of those days.
    var toDay = /^\d{4}-\d{2}-\d{2}$/.test(d1 || '') && d1 > day ? d1 : day;
    var dayIn = h('input', { type: 'date', value: day, max: today(), 'aria-label': 'From' });
    var toIn = h('input', { type: 'date', value: toDay, max: today(), 'aria-label': 'To' });
    var addBtn = h('button', { class: 'btn primary' }, '+ ER patient');
    var sq = h('input', { type: 'search', placeholder: 'Search ER patients: name, mobile, MR No, IP No', 'aria-label': 'Search ER patients' });
    main.appendChild(h('div', { class: 'toolbar wrap' }, addBtn, h('div', { class: 'searchbox grow' }, I.icon('search', 16), sq),
      h('label', { class: 'f inline' }, h('span', null, 'From'), dayIn), h('label', { class: 'f inline' }, h('span', null, 'To'), toIn)));
    var goRange = function () {
      var a = dayIn.value || today(), b = toIn.value || a;
      if (b < a) { var x = a; a = b; b = x; }
      I.go('er/reg/' + a + (b !== a ? '/' + b : ''));
    };
    toIn.addEventListener('change', goRange);
    if (toDay !== day) { dayIn.addEventListener('change', goRange); registerRange(main, day, toDay, sub, sq); return; }
    var found = h('div');
    main.appendChild(found);
    var box = h('div');
    main.appendChild(box);
    // 5.4: search the register (last 120 days)
    var st = null;
    sq.addEventListener('input', function () {
      clearTimeout(st);
      var qv = sq.value.trim();
      if (qv.length < 2) { I.clear(found); box.style.display = ''; return; }
      st = setTimeout(function () {
        I.clear(found).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Searching…'));
        I.Api.call('erSearch', { q: qv }).then(function (d) {
          if (sq.value.trim() !== qv) return;
          I.clear(found);
          box.style.display = 'none';
          var c = h('div', { class: 'card' }, h('h2', null, d.visits.length + (d.more ? '+' : '') + ' ER visit(s) found'));
          var ul = h('ul', { class: 'list erlist' });
          d.visits.forEach(function (v) { ul.appendChild(row(v, true)); });
          if (!d.visits.length) c.appendChild(h('p', { class: 'muted' }, 'No ER visit matches. Press + ER patient to add one.'));
          c.appendChild(ul);
          found.appendChild(c);
        }).catch(function (e) { fail(found, e); });
      }, 300);
    });
    var data = null, pending = [];
    loading(box);

    function load() {
      return I.swr('erDay', { day: day }, function (d) { if (I.route().page === 'er') { data = d; lastLists = d.lists; draw(); } })
        .catch(function (e) { fail(box, e); });
    }
    var grpSel = grp0();
    var grpBar = h('div', { class: 'chips', role: 'group', 'aria-label': 'Group' });
    main.insertBefore(grpBar, found);
    function drawGrp() {
      I.clear(grpBar);
      [['Others', 'ER patients'], ['SOCH', 'SOCH'], ['Chemo', 'Chemo'], ['', 'All']].forEach(function (g) {
        var n = data ? data.visits.filter(function (v) { return !g[0] || v.grp === g[0]; }).length : '';
        grpBar.appendChild(h('button', { class: 'chip' + (g[0] === grpSel ? ' on' : ''), onclick: function () {
          grpSel = g[0]; sessionStorage.setItem('icc.ergrp', grpSel); draw();
        } }, g[1] + (data ? ' ' : ''), data ? h('span', { class: 'cnt' }, String(n)) : null));
      });
    }
    function draw() {
      I.clear(box);
      drawGrp();
      var vs = data.visits.filter(function (v) { return !grpSel || v.grp === grpSel; });
      window._erNames = vs.map(function (v) { return v.name; });
      var inEr = vs.filter(function (v) { return !v.outcome; }).length + data.open.length;
      sub.textContent = dmy(day) + ' · ' + vs.length + ' ER visit' + (vs.length === 1 ? '' : 's') +
        (vs.length ? ' · ' + vs.filter(function (v) { return v.shift === 'Night'; }).length + ' at night · ' +
          vs.filter(function (v) { return ADMITTED.indexOf(v.outcome) >= 0; }).length + ' admitted' : '') + (inEr ? ' · ' + inEr + ' still in ER' : '');
      if (data.open.length) {
        var oc = h('div', { class: 'card' }, h('h2', null, 'Still in ER from earlier'), h('p', { class: 'small muted' }, 'No outcome yet. Tap to close the visit.'));
        var ul0 = h('ul', { class: 'list erlist' });
        data.open.forEach(function (v) { ul0.appendChild(row(v, true)); });
        oc.appendChild(ul0);
        box.appendChild(oc);
      }
      // 5.4: today's admissions not linked to an ER visit: tap the ones that came through ER.
      var adm = data.hisAdmissions || [];
      if (adm.length) {
        var ac = h('details', { class: 'card admcard' }, h('summary', null, h('b', null, 'Not in the ER register: ' + adm.length + ' admission' + (adm.length === 1 ? '' : 's') + ' of ' + dmy(day)),
          h('span', { class: 'small muted' }, ' · SOCH and Chemo are left out by themselves; tap "Add ER details" if one is needed')));
        var ul1 = h('ul', { class: 'list erlist' });
        adm.forEach(function (a) {
          ul1.appendChild(h('li', null, h('div', { class: 'pt-row' }, h('span', { class: 'bed ertime' }, t12(a.ts)),
            h('div', null, h('div', { class: 'nm' }, a.name + ' ', a.grp ? h('span', { class: 'badge navy' }, a.grp) : null), h('div', { class: 'small muted' }, [a.admn_no, a.bed ? 'bed ' + a.bed : '', a.ward, a.consultant].filter(String).join(' · '))),
            h('button', { class: 'btn small', onclick: function (e) {
              e.stopPropagation();
              erDialog(null, data.lists, adm, saved, day, { prefill: { name: a.name, age: a.age, sex: a.sex, mobile: a.mobile, mr_no: a.umr_no, admn_no: a.admn_no,
                consultant: a.consultant, bed: a.bed, outcome: a.icu ? 'Admitted - ICU' : 'Admitted - Ward', in_ts: a.ts, out_ts: a.ts }, fromAdmission: true });
            } }, 'Add ER details'))));
        });
        ac.appendChild(ul1);
        box.appendChild(ac);
      }
      var c = h('div', { class: 'card' });
      if (!vs.length && !pending.length) c.appendChild(h('p', { class: 'muted' }, 'No ER patients on this day yet. Press + ER patient to add one.'));
      var ul = h('ul', { class: 'list erlist' });
      pending.forEach(function (p) { ul.appendChild(h('li', { class: 'saving' }, h('div', { class: 'pt-row' }, h('span', { class: 'bed' }, t12(p.in_ts) || '—'),
        h('div', null, h('div', { class: 'nm' }, p.name), h('span', { class: 'badge saving' }, 'Saving…'))))); });
      vs.forEach(function (v) { ul.appendChild(row(v, false)); });
      c.appendChild(ul);
      box.appendChild(c);
    }
    function row(v, showDay) {
      var badges = [];
      if (v.triage) badges.push(h('span', { class: 'badge ' + (TRIAGE_CLS[v.triage] || 'grey') }, v.triage));
      badges.push(h('span', { class: 'badge ' + (v.outcome ? (LEFT.indexOf(v.outcome) >= 0 ? 'warn' : 'grey') : 'bad') }, v.outcome || 'In ER'));
      if (v.admn_no) badges.push(h('span', { class: 'badge grey' }, v.admn_no));
      if (v.grp && v.grp !== 'Others') badges.push(h('span', { class: 'badge navy' }, v.grp));
      if (v.src === 'HIS' && !v.updated_ts) badges.push(h('span', { class: 'badge warn' }, 'From HIS: add ER details'));
      if (typeof v.tat === 'number') badges.push(h('span', { class: 'small muted' }, 'TAT ' + v.tat + ' min'));
      return h('li', { tabindex: 0, onclick: function () { edit(v); }, onkeydown: function (e) { if (e.key === 'Enter') edit(v); } },
        h('div', { class: 'pt-row' }, h('span', { class: 'bed ertime' }, (showDay ? dmy(istDay(v.in_ts)).slice(0, 5) + ' ' : '') + t12(v.in_ts)),
          h('div', null, h('div', { class: 'nm' }, v.name, v.shift === 'Night' ? h('span', { class: 'small muted' }, ' · night') : null),
            h('div', { class: 'small muted' }, [ageSex(v), v.diagnosis, v.case_type, v.consultant].filter(String).join(' · ')), fbLine(v),
            h('div', { class: 'badges' }, badges))));
    }
    function edit(v) { erDialog(v, data.lists, data.hisAdmissions, saved); }
    function saved(res, temp) {
      if (temp) { pending.push(temp); draw(); return; }
      pending = [];
      load();
    }
    addBtn.addEventListener('click', function () {
      erDialog(null, data ? data.lists : lastLists, data ? data.hisAdmissions : [], saved, day);
    });
    dayIn.addEventListener('change', function () { if (dayIn.value) I.go('er/reg/' + dayIn.value); });
    load();
  }

  /** 5.5: every ER visit of several days (newest first), with the group chips. */
  function registerRange(main, from, to, sub, sq) {
    var grpSel = grp0();
    var grpBar = h('div', { class: 'chips', role: 'group', 'aria-label': 'Group' });
    var box = h('div');
    main.appendChild(grpBar);
    main.appendChild(box);
    loading(box);
    var data = null;
    function load() {
      I.swr('erList', { from: from, to: to, kind: 'all' }, function (d) { if (I.route().page === 'er') { data = d; draw(); } }).catch(function (e) { fail(box, e); });
    }
    function draw() {
      I.clear(grpBar);
      [['Others', 'ER patients'], ['SOCH', 'SOCH'], ['Chemo', 'Chemo'], ['', 'All']].forEach(function (g) {
        grpBar.appendChild(h('button', { class: 'chip' + (g[0] === grpSel ? ' on' : ''), onclick: function () { grpSel = g[0]; sessionStorage.setItem('icc.ergrp', grpSel); draw(); } },
          g[1] + ' ', h('span', { class: 'cnt' }, String(data.rows.filter(function (v) { return !g[0] || v.grp === g[0]; }).length))));
      });
      var vs = data.rows.filter(function (v) { return !grpSel || v.grp === grpSel; }).slice().reverse();
      sub.textContent = dmy(from) + ' to ' + dmy(to) + ' · ' + vs.length + ' ER visit' + (vs.length === 1 ? '' : 's') + ' · ' +
        vs.filter(function (v) { return ADMITTED.indexOf(v.outcome) >= 0; }).length + ' admitted';
      I.clear(box);
      var ul = h('ul', { class: 'list erlist' });
      vs.forEach(function (v) {
        var badges = [h('span', { class: 'badge ' + (v.outcome ? (LEFT.indexOf(v.outcome) >= 0 ? 'warn' : 'grey') : 'bad') }, v.outcome || 'In ER')];
        if (v.grp && v.grp !== 'Others') badges.push(h('span', { class: 'badge navy' }, v.grp));
        if (v.admn_no) badges.push(h('span', { class: 'badge grey' }, v.admn_no));
        ul.appendChild(h('li', { tabindex: 0, onclick: function () { erDialog(v, lastLists, [], function () { I.swrClear(); load(); }); } },
          h('div', { class: 'pt-row' }, h('span', { class: 'bed ertime' }, dmy(istDay(v.in_ts)).slice(0, 5) + ' ' + t12(v.in_ts)),
            h('div', null, h('div', { class: 'nm' }, v.name, v.shift === 'Night' ? h('span', { class: 'small muted' }, ' · night') : null),
              h('div', { class: 'small muted' }, [ageSex(v), v.diagnosis, v.case_type, v.consultant].filter(String).join(' · ')), fbLine(v),
              h('div', { class: 'badges' }, badges)))));
      });
      box.appendChild(h('div', { class: 'card' }, vs.length ? ul : h('p', { class: 'muted' }, 'No ER visits on these days.')));
    }
    sq.parentNode.style.display = 'none';            // search covers 120 days on the one-day view
    load();
  }

  /** Add or change an ER visit. New visits close at once and save in the background. */
  function erDialog(v, lists, hisAdm, onSaved, day, opts) {
    opts = opts || {};
    lists = lists || {};
    var isNew = !v;
    v = v || opts.prefill || {};
    var body = h('div', { class: 'form erform' });
    var err = h('div');
    if (opts.error) err.appendChild(h('div', { class: 'msg err' }, 'Not saved: ' + opts.error + ' Your entries are still here.'));
    body.appendChild(err);
    var f = {};
    function txt(k, label, attrs) {
      f[k] = h('input', Object.assign({ type: 'text', value: v[k] === undefined || v[k] === null ? '' : v[k] }, attrs || {}));
      return h('label', { class: 'f' + (attrs && attrs.wide ? ' wide2' : '') }, h('span', null, label), f[k]);
    }
    function sel(k, label, list, blank) {
      var cur = v[k] || '';
      var opts2 = [h('option', { value: '' }, blank || '—')].concat((list || []).map(function (o) { return h('option', { value: o, selected: o === cur }, o); }));
      if (cur && (list || []).indexOf(cur) < 0) opts2.push(h('option', { value: cur, selected: true }, cur));
      f[k] = h('select', null, opts2);
      return h('label', { class: 'f' }, h('span', null, label), f[k]);
    }
    function seg(k, label, list) {
      var wrap = h('div', { class: 'seg' }), cur = v[k] || '';
      f[k] = { get value() { return cur; }, set value(x) {
        cur = x || '';
        Array.prototype.forEach.call(wrap.children, function (b) { b.classList.toggle('on', b.textContent === cur); });
      } };
      list.forEach(function (o) {
        var b = h('button', { type: 'button', class: o === cur ? 'on' : '' }, o);
        b.addEventListener('click', function () {
          cur = cur === o ? '' : o;
          Array.prototype.forEach.call(wrap.children, function (x) { x.classList.toggle('on', x.textContent === cur); });
          if (k === 'outcome') sync();
        });
        wrap.appendChild(b);
      });
      return h('div', { class: 'f' }, h('span', null, label), wrap);
    }
    function when(k, label, def, chips) {
      var ms = v[k] || def || '';
      var d = h('input', { type: 'date', value: ms ? istDay(ms) : (day || today()), max: today(), 'aria-label': label + ' date' });
      var t = h('input', { type: 'time', value: ms ? istHM(ms) : '', 'aria-label': label + ' time' });
      f[k] = { get value() { return fromParts(d.value, t.value); }, set value(x) { d.value = x ? istDay(x) : d.value; t.value = x ? istHM(x) : ''; } };
      var quick = null;
      if (chips) {
        // 5.4: entered later in the day? one tap sets the time back from now.
        quick = h('div', { class: 'chips small timechips' });
        [['Now', 0], ['−15 min', 15], ['−30 min', 30], ['−1 h', 60], ['−2 h', 120], ['−3 h', 180]].forEach(function (x) {
          quick.appendChild(h('button', { type: 'button', class: 'chip small', onclick: function () { f[k].value = Date.now() - x[1] * 60000; } }, x[0]));
        });
      }
      return h('div', { class: 'f' }, h('span', null, label), h('div', { class: 'dt' }, d, t), quick);
    }
    var nowDefault = isNew && !opts.prefill ? (day && day !== today() ? '' : Date.now()) : '';
    // 5.4: find the patient in the HIS list (UMR No, IP No, name, mobile) and fill the form.
    if (isNew && !opts.fromAdmission) {
      var fq = h('input', { type: 'search', placeholder: 'Find patient in HIS list: UMR No, IP No, name or mobile', 'aria-label': 'Find patient in HIS list' });
      var fres = h('ul', { class: 'list findres' });
      fq.addEventListener('input', function () {
        I.clear(fres);
        var qv = fq.value.trim();
        if (qv.length < 3) return;
        I.searchIndex(qv).slice(0, 6).forEach(function (o) {
          var erDayStart = Date.parse((day || today()) + 'T00:00:00+05:30');
          var admittedNow = o.admn_dt >= erDayStart - 86400000 && o.admn_dt < erDayStart + 2 * 86400000;
          fres.appendChild(h('li', { tabindex: 0, onclick: function () { pick(o, admittedNow); } },
            h('div', { class: 'pt-row' }, h('span', { class: 'bed' }, o.bed || '—'), h('div', null, h('div', { class: 'nm' }, o.name),
              h('div', { class: 'small muted' }, o.admn_no + ' · ' + o.umr_no + ' · admitted ' + I.fmtD(o.admn_dt) + (o.status !== 'IN' ? ' · discharged' : ''))),
              h('span', { class: 'badge ' + (admittedNow ? 'navy' : 'grey') }, admittedNow ? 'Admitted from ER' : 'Copy details'))));
        });
        if (!fres.children.length) fres.appendChild(h('li', { class: 'muted small' }, 'Not in the HIS list. Type the details below.'));
      });
      body.appendChild(h('div', { class: 'findbox' }, h('div', { class: 'searchbox' }, I.icon('search', 16), fq), fres));
    }
    function pick(o, admitted) {
      I.clear(fres); fq.value = '';
      var tel = String(o.mobile || '').replace(/[^\d+]/g, '');
      f.name.value = o.name; f.mobile.value = tel.replace(/\D/g, '').length >= 10 ? tel : ''; f.mr_no.value = o.umr_no || '';
      if (admitted) {
        if (!Array.prototype.some.call(f.admn_no.options, function (op) { return op.value === o.admn_no; })) {
          f.admn_no.appendChild(h('option', { value: o.admn_no }, o.admn_no + (o.bed ? ' · bed ' + o.bed : '')));
        }
        f.admn_no.value = o.admn_no;
        f.outcome.value = /icu/i.test(o.group || '') ? 'Admitted - ICU' : 'Admitted - Ward';
        f.out_ts.value = o.admn_dt;
        if (!f.in_ts.value) f.in_ts.value = o.admn_dt;
        sync();
      }
      // age and sex from the patient card (cached on the server)
      I.Api.call('getPatient', { admn_no: o.admn_no }).then(function (p) {
        if (!f.age.value) f.age.value = String((p.fields.age && p.fields.age.value) || '').replace(/\D+$/, '');
        var g = String((p.fields.gender && p.fields.gender.value) || '');
        if (!f.sex.value) f.sex.value = /^f/i.test(g) ? 'F' : /^m/i.test(g) ? 'M' : '';
        if (!f.consultant.value) f.consultant.value = (p.fields.consultant && p.fields.consultant.value) || '';
      }).catch(function () { /* the rest is filled */ });
      I.toast(admitted ? 'Filled from HIS: admitted as IP ' + o.admn_no : 'Details copied from HIS');
    }
    var dl = h('datalist', { id: 'er-docs' }, (lists.doctors || []).map(function (x) { return h('option', { value: x }); }));
    body.appendChild(dl);

    var g1 = h('div', { class: 'formgrid' },
      txt('name', 'Patient name *', { autocomplete: 'off' }), txt('age', 'Age', { inputmode: 'numeric', placeholder: 'years' }),
      seg('sex', 'Sex', ['M', 'F', 'Other']), txt('mobile', 'Contact No', { inputmode: 'tel' }),
      txt('diagnosis', 'Diagnosis', { wide: true }), sel('case_type', 'Case type', lists.er_case_type),
      seg('triage', 'Triage', lists.er_triage || []), sel('arrival_mode', 'Arrival mode', lists.er_arrival),
      when('in_ts', 'ER in-time *', nowDefault, true));
    if (isNew && !v.arrival_mode) f.arrival_mode.value = (lists.er_arrival || [])[0] || '';
    body.appendChild(g1);

    var more = h('details', { class: 'ermore' }, h('summary', null, 'More details (MR No, area, referral, payer, doctors)'),
      h('div', { class: 'formgrid' },
        txt('mr_no', 'MR No'), txt('area', 'Residency area'), txt('call_108', '108 call no'),
        txt('referred_by', 'Referred by (doctor / hospital)', { list: 'er-docs' }), sel('how_know', 'How patient came to know', lists.er_how_know),
        seg('mlc', 'MLC', ['Yes', 'No']), sel('payer', 'Payer', lists.er_payer), txt('er_doctor', 'ER duty doctor', { list: 'er-docs' }),
        txt('consultant', 'Consulting doctor', { list: 'er-docs' }), txt('remarks', 'Remarks', { wide: true }),
        seg('er_group', 'Group (empty = from the consultant\'s unit' + (v.grp ? ', now ' + v.grp : '') + ')', ['SOCH', 'Chemo', 'Others'])));
    if (!isNew && (v.mr_no || v.area || v.referred_by || v.payer || v.er_doctor || v.consultant || v.remarks || v.er_group)) more.open = true;
    body.appendChild(more);

    // Outcome
    var outBox = h('div', { class: 'card sub2' }, h('h3', null, 'Outcome'));
    var og = h('div', { class: 'formgrid' }, sel('outcome', 'Outcome', lists.er_outcome, 'Still in ER'), when('out_ts', 'ER out-time'));
    outBox.appendChild(og);
    var admOpts = [h('option', { value: '' }, v.admn_no ? '—' : 'Linked by itself when HIS has the admission')];
    if (v.admn_no) admOpts.push(h('option', { value: v.admn_no, selected: true }, v.admn_no + (v.bed ? ' · bed ' + v.bed : '')));
    (hisAdm || []).forEach(function (a) { admOpts.push(h('option', { value: a.admn_no }, a.admn_no + ' · ' + a.name + ' · ' + a.at)); });
    f.admn_no = h('select', null, admOpts);
    var admBox = h('label', { class: 'f wide2' }, h('span', null, 'IP No (admitted)'), f.admn_no);
    var leftBox = h('div', { class: 'formgrid' }, sel('reason', 'LAMA / DAMA / refer reason *', lists.er_reasons), txt('counselled_by', 'Counselling by'),
      txt('referred_to', 'Hospital name / went where'));
    var billBox = h('div', { class: 'formgrid' }, txt('bill_amount', 'Bill amount (₹)', { inputmode: 'decimal' }));
    outBox.appendChild(admBox); outBox.appendChild(leftBox); outBox.appendChild(billBox);
    body.appendChild(outBox);
    f.outcome.addEventListener('change', function () {
      sync();
      // Out-time: same date as the in-time; the time is filled with "now" only for a visit of today.
      var outs = outBox.querySelectorAll('.dt input'), ins = g1.querySelectorAll('.dt input');
      if (f.outcome.value && outs[1] && !outs[1].value) {
        outs[0].value = ins[0].value || today();
        if (ins[0].value === today()) outs[1].value = istHM(Date.now());
      }
    });
    function sync() {
      var o = f.outcome.value;
      admBox.style.display = ADMITTED.indexOf(o) >= 0 ? '' : 'none';
      leftBox.style.display = LEFT.indexOf(o) >= 0 ? '' : 'none';
      billBox.style.display = o && ADMITTED.indexOf(o) < 0 ? '' : 'none';
    }
    sync();

    // Feedback (ward visit for admitted patients; follow-up call result shown for those sent home)
    if (!isNew) {
      var fbBox = h('div', { class: 'card sub2' }, h('h3', null, 'Feedback'));
      var fbg = h('div', { class: 'formgrid' });
      f.fb_text = h('textarea', { rows: 2 }, v.fb_text || '');
      f.reassessment = h('textarea', { rows: 2 }, v.reassessment || '');
      fbg.appendChild(h('label', { class: 'f wide2' }, h('span', null, 'Feedback (met patient / relative)'), f.fb_text));
      fbg.appendChild(seg('fb_sentiment', 'Positive / negative', ['Positive', 'Negative']));
      fbg.appendChild(h('label', { class: 'f wide2' }, h('span', null, 'Re-assessment ward / ICU'), f.reassessment));
      fbBox.appendChild(fbg);
      if (v.fu_status) fbBox.appendChild(h('p', { class: 'small' }, 'Follow-up call: ' + v.fu_status + (v.fu_note ? ': ' + v.fu_note : '') + (v.fu_by ? ' · ' + v.fu_by : '')));
      if (v.fb_by) fbBox.appendChild(h('p', { class: 'small muted' }, 'Feedback by ' + v.fb_by));
      body.appendChild(fbBox);
      body.appendChild(h('p', { class: 'small muted' }, (v.src === 'HIS' ? 'Added from the HIS admission. ' : '') + 'Saved by ' + (v.updated_by || v.created_by || '—')));
    }

    function collect() {
      var out = {};
      Object.keys(f).forEach(function (k) { out[k] = f[k].value; });
      // IP No is sent only when changed by hand (otherwise the server links it by itself).
      if (!isNew && out.admn_no === (v.admn_no || '')) delete out.admn_no;
      if (isNew && !out.admn_no) delete out.admn_no;
      return out;
    }
    var buttons = [{ label: 'Cancel' }];
    if (!isNew) buttons.unshift({ label: 'Remove', onClick: function () {
      var why = window.prompt('Why remove this ER visit? (e.g. typed twice)');
      if (!why) return false;
      return I.Api.call('erVoid', { er_id: v.er_id, reason: why }).then(function () { I.toast('Removed'); onSaved({}); return true; })
        .catch(function (e) { I.toast(I.errText(e), true); return false; });
    } });
    buttons.push({ label: 'Save', primary: true, onClick: function () {
      var val = collect();
      I.clear(err);
      if (!String(val.name).trim()) { err.appendChild(h('div', { class: 'msg err' }, 'Type the patient\'s name.')); return false; }
      if (!val.in_ts) { err.appendChild(h('div', { class: 'msg err' }, 'Fill the ER in-time.')); return false; }
      if (LEFT.indexOf(val.outcome) >= 0 && !val.reason) { err.appendChild(h('div', { class: 'msg err' }, 'Choose the reason for ' + val.outcome + '.')); return false; }
      if (isNew) {
        // Close at once; the list shows "Saving…" until the server has it.
        var same = (window._erNames || []).filter(function (n) { return n.toLowerCase() === String(val.name).trim().toLowerCase(); });
        if (same.length && !window.confirm(val.name + ' is already in today\'s register. Add again?')) return false;
        onSaved(null, { name: val.name, in_ts: val.in_ts });
        I.Api.call('erSave', { visit: val }).then(function (d) { I.toast('Saved ' + d.visit.name); onSaved(d); })
          .catch(function (e) { onSaved({}); I.toast('Not saved: ' + I.errText(e), true); erDialog(null, lists, hisAdm, onSaved, day, { prefill: val, error: I.errText(e) }); });
        return true;
      }
      return I.Api.call('erSave', { er_id: v.er_id, visit: val }).then(function (d) { I.toast('Saved'); onSaved(d); return true; })
        .catch(function (e) { I.clear(err).appendChild(h('div', { class: 'msg err' }, I.errText(e))); return false; });
    } });
    var m = I.modal(isNew ? 'New ER patient' : 'ER visit · ' + (v.name || ''), body, buttons);
    m.box.classList.add('wide');
    setTimeout(function () { if (isNew && f.name && !f.name.value) f.name.focus(); }, 50);
  }

  /* ================= FOLLOW-UP CALLS ================= */

  function calls(main, _a, sub) {
    var box = h('div');
    main.appendChild(h('p', { class: 'small muted' }, 'Patients who left ER without admission (sent home, LAMA, DAMA, referred) in the last 7 days. ' +
      'Separate from discharge feedback calls. "Not connected" comes back the next day, up to 3 tries.'));
    main.appendChild(box);
    var data = null;
    loading(box);
    function load() {
      return I.swr('erCalls', {}, function (d) { if (I.route().page === 'er') { data = d; draw(); } }).catch(function (e) { fail(box, e); });
    }
    function draw() {
      I.clear(box);
      sub.textContent = data.due.length + ' to call · ' + data.done.length + ' done today';
      var c1 = h('div', { class: 'card' }, h('h2', null, 'To call (' + data.due.length + ')'));
      if (!data.due.length) c1.appendChild(h('p', { class: 'muted' }, 'Nothing to call now.'));
      var ul = h('ul', { class: 'list erlist' });
      data.due.forEach(function (v) { ul.appendChild(callRow(v, true)); });
      c1.appendChild(ul);
      box.appendChild(c1);
      var c2 = h('div', { class: 'card' }, h('h2', null, 'Done today (' + data.done.length + ')'));
      var ul2 = h('ul', { class: 'list erlist' });
      data.done.forEach(function (v) { ul2.appendChild(callRow(v, false)); });
      c2.appendChild(ul2);
      box.appendChild(c2);
    }
    function callRow(v, due) {
      var tel = String(v.mobile || '').replace(/[^\d+]/g, '');
      return h('li', null, h('div', { class: 'pt-row' }, h('span', { class: 'bed ertime' }, dmy(istDay(v.in_ts)).slice(0, 5) + ' ' + t12(v.in_ts)),
        h('div', null, h('div', { class: 'nm' }, v.name),
          h('div', { class: 'small muted' }, [ageSex(v), v.diagnosis, v.outcome, v.fu_tries ? 'try ' + (v.fu_tries + 1) : ''].filter(String).join(' · ')),
          due ? h('div', { class: 'actions-inline' },
            tel ? h('a', { class: 'btn', href: 'tel:' + tel }, I.icon('phone', 16), 'Call ' + v.mobile) : h('span', { class: 'badge warn' }, 'No contact number'),
            h('button', { class: 'btn primary', onclick: function () { resultDialog(v); } }, 'Result'))
            : h('div', { class: 'small' }, v.fu_status + (v.fu_note ? ': ' + v.fu_note : '') + ' · ' + v.fu_by))));
    }
    function resultDialog(v) {
      var body = h('div', { class: 'form' });
      var err = h('div');
      body.appendChild(h('div', { class: 'formpt' }, h('b', null, v.name), ' · ER ' + dmy(istDay(v.in_ts)) + ' ' + t12(v.in_ts) + ' · ' + (v.outcome || '')));
      body.appendChild(err);
      var cur = '';
      var wrap = h('div', { class: 'seg' });
      data.statuses.forEach(function (s) {
        var b = h('button', { type: 'button' }, s);
        b.addEventListener('click', function () { cur = s; Array.prototype.forEach.call(wrap.children, function (x) { x.classList.toggle('on', x === b); }); });
        wrap.appendChild(b);
      });
      body.appendChild(h('div', { class: 'f' }, h('span', null, 'Call result'), wrap));
      var note = h('textarea', { rows: 3, placeholder: 'What the patient or family said' });
      body.appendChild(h('label', { class: 'f' }, h('span', null, 'Feedback'), note));
      var mob = h('input', { type: 'text', inputmode: 'tel', value: v.mobile || '' });
      if (!v.mobile) body.appendChild(h('label', { class: 'f' }, h('span', null, 'Contact No (if found)'), mob));
      I.modal('ER follow-up call', body, [{ label: 'Cancel' }, { label: 'Save result', primary: true, onClick: function () {
        if (!cur) { I.clear(err).appendChild(h('div', { class: 'msg err' }, 'Choose the call result.')); return false; }
        return I.Api.call('erCallResult', { er_id: v.er_id, status: cur, note: note.value, mobile: v.mobile ? undefined : mob.value })
          .then(function () { I.toast('Saved'); load(); return true; })
          .catch(function (e) { I.clear(err).appendChild(h('div', { class: 'msg err' }, I.errText(e))); return false; });
      } }]);
    }
    load();
  }

  /* ================= NIGHT CALL REPORT ================= */

  function night(main, d0, sub) {
    var day = /^\d{4}-\d{2}-\d{2}$/.test(d0 || '') ? d0 : prevDay(today());
    var dayIn = h('input', { type: 'date', value: day, max: today(), 'aria-label': 'Night starting' });
    var dl = h('button', { class: 'btn' }, I.icon('file', 16), 'Download Excel');
    main.appendChild(h('div', { class: 'toolbar' }, h('label', { class: 'f inline' }, h('span', null, 'Night starting'), dayIn), h('span', { class: 'spacer' }), dl));
    var box = h('div');
    main.appendChild(box);
    var data = null;
    loading(box);
    function load() {
      return I.swr('erNight', { day: day }, function (d) { if (I.route().page === 'er') { data = d; draw(); } }).catch(function (e) { fail(box, e); });
    }
    function tableOf(head, rows, onRow) {
      var tb = h('tbody');
      rows.forEach(function (r, i) { tb.appendChild(h('tr', { class: 'click', onclick: function () { onRow(i); } }, r.map(function (c) { return h('td', null, c === undefined ? '' : String(c)); }))); });
      return h('div', { class: 'tablewrap' }, h('table', { class: 't' }, h('thead', null, h('tr', null, head.map(function (x) { return h('th', null, x); }))), tb));
    }
    function draw() {
      I.clear(box);
      sub.textContent = 'Night of ' + dmy(day) + ' (8 PM to 8 AM) · ' + data.admissions.length + ' admitted · ' + data.opd.length + ' OPD';
      var reload = function () { load(); };
      // 5.5: the same columns as ER > IPD / OPD and their Excel sheets
      [['ipd', 'Night IPD (admitted)', data.admissions], ['opd', 'Night OPD (sent home, LAMA, DAMA, referred)', data.opd]].forEach(function (x) {
        var cols = Views._erCols(x[0]);
        box.appendChild(h('div', { class: 'card' }, h('h2', null, x[1] + ' · ' + x[2].length),
          x[2].length ? tableOf(['#'].concat(cols.map(function (c) { return c[0]; })), x[2].map(function (v, i) {
            return [i + 1].concat(cols.map(function (c) { var y = typeof c[1] === 'function' ? c[1](v) : v[c[1]]; return y === undefined || y === null ? '' : y; }));
          }), function (i) { erDialog(x[2][i], lastLists, [], reload); }) : h('p', { class: 'muted' }, 'None.')));
      });
    }
    dayIn.addEventListener('change', function () { if (dayIn.value) I.go('er/night/' + dayIn.value); });
    dl.addEventListener('click', function () {
      if (!data) return;
      withXlsx().then(function () { return window.XlsxExport.save(window.XlsxExport.buildErNight(data), 'ER Night Call Report ' + dmy(day) + '.xlsx', { title: 'ER Night Call Report', period: dmy(day) }); })
        .catch(function (e) { I.toast(I.errText(e), true); });
    });
    load();
  }

  /* ================= 5.5: IPD / OPD with Day and Night ================= */

  /** Columns of the IPD / OPD lists, the Day / Night Excel sheets and the night register. */
  Views._erCols = function (kind) {
    return kind === 'ipd'
      ? [['Date', function (v) { return dmy(istDay(v.in_ts)); }], ['In time', function (v) { return t12(v.in_ts); }], ['Shift', 'shift'], ['Patient', 'name'],
        ['Age/Sex', ageSex], ['Contact', 'mobile'], ['IP No', 'admn_no'], ['Group', 'grp'], ['Diagnosis', 'diagnosis'], ['Triage', 'triage'],
        ['Consultant', 'consultant'], ['Referred by', 'referred_by'], ['Outcome', 'outcome'], ['Bed', 'bed'], ['Out time', function (v) { return t12(v.out_ts); }],
        ['TAT (min)', 'tat'], ['Feedback', 'fb_text'], ['Re-assessment', 'reassessment'], ['Positive/Negative', 'fb_sentiment'], ['Feedback by', 'fb_by'], ['Remarks', 'remarks']]
      : [['Date', function (v) { return dmy(istDay(v.in_ts)); }], ['In time', function (v) { return t12(v.in_ts); }], ['Shift', 'shift'], ['Patient', 'name'],
        ['Age/Sex', ageSex], ['Contact', 'mobile'], ['Feedback', 'fb_text'], ['Positive/Negative', fbSent], ['Feedback by', 'fb_by'], ['MR No', 'mr_no'], ['Group', 'grp'], ['Diagnosis', 'diagnosis'], ['Triage', 'triage'],
        ['ER doctor', function (v) { return v.er_doctor || v.consultant; }], ['Outcome', 'outcome'], ['Reason', 'reason'], ['Out time', function (v) { return t12(v.out_ts); }],
        ['TAT (min)', 'tat'], ['Bill (₹)', 'bill_amount'], ['Follow-up call', 'fu_status'], ['Follow-up feedback', 'fu_note'], ['Call by', 'fu_by'], ['Remarks', 'remarks']];
  };

  function ipdOpd(main, kind, parts, sub) {
    var shift = parts[0] === 'night' ? 'Night' : parts[0] === 'all' ? '' : 'Day';
    var saved = {};
    try { saved = JSON.parse(sessionStorage.getItem('icc.erio') || '{}'); } catch (e) { saved = {}; }
    var from = h('input', { type: 'date', value: saved.from || today(), max: today(), 'aria-label': 'From' });
    var to = h('input', { type: 'date', value: saved.to || today(), max: today(), 'aria-label': 'To' });
    var seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Day or night' });
    [['day', 'Day (8 AM–8 PM)', 'Day'], ['night', 'Night (8 PM–8 AM)', 'Night'], ['all', 'Both', '']].forEach(function (x) {
      seg.appendChild(h('button', { class: x[2] === shift ? 'on' : '', onclick: function () { I.go('er/' + kind + '/' + x[0]); } }, x[1]));
    });
    var grpSel = grp0();
    var grpBar = h('div', { class: 'chips', role: 'group', 'aria-label': 'Group' });
    var dl = h('button', { class: 'btn' }, I.icon('file', 16), 'Excel');
    main.appendChild(h('div', { class: 'toolbar wrap' }, seg, h('label', { class: 'f inline' }, h('span', null, 'From'), from),
      h('label', { class: 'f inline' }, h('span', null, 'To'), to), h('span', { class: 'spacer' }), dl));
    main.appendChild(grpBar);
    var box = h('div');
    main.appendChild(box);
    var data = null;
    var cols = Views._erCols(kind);
    function val(c, v) { var x = typeof c[1] === 'function' ? c[1](v) : v[c[1]]; return x === undefined || x === null ? '' : x; }
    function load() {
      sessionStorage.setItem('icc.erio', JSON.stringify({ from: from.value, to: to.value }));
      loading(box);
      I.swr('erList', { from: from.value, to: to.value, kind: kind, shift: shift }, function (d) { if (I.route().page === 'er') { data = d; draw(); } })
        .catch(function (e) { fail(box, e); });
    }
    function rows() { return data.rows.filter(function (v) { return !grpSel || v.grp === grpSel; }); }
    function draw() {
      I.clear(grpBar);
      [['Others', 'ER patients'], ['SOCH', 'SOCH'], ['Chemo', 'Chemo'], ['', 'All']].forEach(function (g) {
        grpBar.appendChild(h('button', { class: 'chip' + (g[0] === grpSel ? ' on' : ''), onclick: function () { grpSel = g[0]; sessionStorage.setItem('icc.ergrp', grpSel); draw(); } },
          g[1] + ' ', h('span', { class: 'cnt' }, String(data.rows.filter(function (v) { return !g[0] || v.grp === g[0]; }).length))));
      });
      var list = rows();
      sub.textContent = (kind === 'ipd' ? 'IPD (admitted from ER)' : 'OPD (sent home, LAMA, DAMA, referred)') + ' · ' + (shift || 'Day and night') + ' · ' +
        dmy(data.from) + (data.to !== data.from ? ' to ' + dmy(data.to) : '') + ' · ' + list.length + ' patient' + (list.length === 1 ? '' : 's');
      I.clear(box);
      if (!list.length) { box.appendChild(h('div', { class: 'card' }, h('p', { class: 'muted' }, 'No ' + kind.toUpperCase() + ' patients for these dates.'))); return; }
      var tb = h('tbody');
      list.forEach(function (v, i) {
        tb.appendChild(h('tr', { class: 'click', onclick: function () { erDialog(v, lastLists, [], function () { I.swrClear(); load(); }); } },
          [h('td', null, String(i + 1))].concat(cols.map(function (c) { return h('td', null, String(val(c, v))); }))));
      });
      box.appendChild(h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't' },
        h('thead', null, h('tr', null, [h('th', null, '#')].concat(cols.map(function (c) { return h('th', null, c[0]); })))), tb))));
    }
    from.addEventListener('change', load); to.addEventListener('change', load);
    dl.addEventListener('click', function () {
      if (!data) return;
      var name = (shift ? shift + ' ' : '') + kind.toUpperCase() + ' ' + dmy(data.from) + (data.to !== data.from ? ' to ' + dmy(data.to) : '');
      withXlsx().then(function () {
        return window.XlsxExport.save(window.XlsxExport.buildErList(rows(), cols, 'ER ' + name), 'ER ' + name + '.xlsx', { title: 'ER ' + name, period: dmy(data.from) + ' to ' + dmy(data.to), freezeCols: 5 });
      }).catch(function (e) { I.toast(I.errText(e), true); });
    });
    load();
  }

  /* ================= LAMA / DAMA / REFERRED ================= */

  function monthPicker(m0) {
    var m = /^\d{4}-\d{2}$/.test(m0 || '') ? m0 : today().slice(0, 7);
    return h('input', { type: 'month', value: m, max: today().slice(0, 7), 'aria-label': 'Month' });
  }

  function lamaTab(main, m0, sub) {
    var mIn = monthPicker(m0);
    var dl = h('button', { class: 'btn' }, I.icon('file', 16), 'Download LAMA Tracker');
    main.appendChild(h('div', { class: 'toolbar' }, h('label', { class: 'f inline' }, h('span', null, 'Month'), mIn), h('span', { class: 'spacer' }), dl));
    var box = h('div');
    main.appendChild(box);
    var data = null;
    loading(box);
    function load() {
      return I.swr('erMonth', { month: mIn.value }, function (d) { if (I.route().page === 'er') { data = d; draw(); } }).catch(function (e) { fail(box, e); });
    }
    function draw() {
      I.clear(box);
      var rows = data.rows.filter(function (v) { return LEFT.indexOf(v.outcome) >= 0; });
      sub.textContent = 'LAMA / DAMA / referred out · ' + rows.length + ' in ' + mIn.value;
      if (!rows.length) { box.appendChild(h('div', { class: 'card' }, h('p', { class: 'muted' }, 'None this month.'))); return; }
      var tb = h('tbody');
      rows.forEach(function (v) {
        tb.appendChild(h('tr', { class: 'click', onclick: function () { erDialog(v, lastLists, [], load); } },
          [dmy(istDay(v.in_ts)), v.name, v.mr_no || v.admn_no, v.diagnosis, v.outcome, v.reason, v.counselled_by, v.referred_to, v.fu_status || '—']
            .map(function (c) { return h('td', null, c || ''); })));
      });
      box.appendChild(h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't' },
        h('thead', null, h('tr', null, ['Date', 'Patient', 'MR / IP No', 'Diagnosis', 'Type', 'Reason', 'Counselling by', 'Hospital / went', 'Follow-up'].map(function (x) { return h('th', null, x); }))), tb))));
    }
    mIn.addEventListener('change', load);
    dl.addEventListener('click', function () {
      dl.disabled = true;
      Promise.all([I.Api.call('erMonth', { month: mIn.value, excel: 'lama' }), withXlsx()]).then(function (all) {
        var d = all[0];
        return window.XlsxExport.save(window.XlsxExport.buildErLama(d), 'LAMA Tracker ' + mIn.value + '.xlsx', { title: 'LAMA Tracker', period: mIn.value });
      }).catch(function (e) { I.toast(I.errText(e), true); }).then(function () { dl.disabled = false; });
    });
    load();
  }

  /* ================= SUMMARY ================= */

  function tile(label, n, s) { return h('div', { class: 'tile' }, h('div', { class: 'tn' }, String(n)), h('div', { class: 'tl' }, label), s ? h('div', { class: 'tsg' }, s) : null); }
  function bars(title, list) {
    var max = list.reduce(function (n, x) { return Math.max(n, x[1]); }, 1);
    var ul = h('ul', { class: 'barlist' });
    list.forEach(function (x) {
      ul.appendChild(h('li', null, h('span', null, x[0]), h('span', { class: 'bar' }, h('i', { style: 'width:' + Math.round(x[1] / max * 100) + '%' })), h('b', null, x[1])));
    });
    return h('div', { class: 'card' }, h('h2', null, title), list.length ? ul : h('p', { class: 'muted small' }, 'No data.'));
  }

  function summary(main, m0, sub) {
    var mIn = monthPicker(m0);
    var dl = h('button', { class: 'btn' }, I.icon('file', 16), 'Download ER Footfall Excel');
    main.appendChild(h('div', { class: 'toolbar' }, h('label', { class: 'f inline' }, h('span', null, 'Month'), mIn), h('span', { class: 'spacer' }), dl));
    var box = h('div');
    main.appendChild(box);
    loading(box);
    function load() {
      return I.swr('erMonth', { month: mIn.value }, function (d) { if (I.route().page === 'er') draw(d); }).catch(function (e) { fail(box, e); });
    }
    function draw(d) {
      I.clear(box);
      var s = d.summary;
      sub.textContent = 'Summary of ' + mIn.value + ' · ' + s.total + ' visits';
      box.appendChild(h('div', { class: 'tiles' },
        tile('ER visits', s.total, s.days ? Math.round(s.total / s.days * 10) / 10 + ' a day' : ''),
        tile('Admitted', s.admitted, s.admittedPct + '% of visits'),
        tile('Day / night', s.day + ' / ' + s.night),
        tile('ER TAT (median)', s.tatMedian === '' ? '—' : s.tatMedian + ' min', s.tatCount + ' with out-time'),
        tile('LAMA / DAMA / referred', s.left)));
      var cols = h('div', { class: 'cols' });
      cols.appendChild(bars('Outcome', s.outcome));
      cols.appendChild(bars('Case type', s.caseType));
      box.appendChild(cols);
      var cols2 = h('div', { class: 'cols' });
      cols2.appendChild(bars('Payer', s.payer));
      cols2.appendChild(bars('Arrival mode', s.arrival));
      box.appendChild(cols2);
      var cols3 = h('div', { class: 'cols' });
      cols3.appendChild(bars('Triage', s.triage));
      cols3.appendChild(bars('LAMA / DAMA / refer reasons', s.reasons));
      box.appendChild(cols3);
      var cols4 = h('div', { class: 'cols' });
      cols4.appendChild(bars('Top referring doctors / hospitals', s.referrers));
      cols4.appendChild(bars('Follow-up calls', s.followUp));
      box.appendChild(cols4);
      box.appendChild(bars('Visits per day', s.perDay.map(function (x) { return [dmy(x[0]).slice(0, 5), x[1]]; })));
    }
    mIn.addEventListener('change', load);
    dl.addEventListener('click', function () {
      dl.disabled = true;
      Promise.all([I.Api.call('erMonth', { month: mIn.value, excel: 'footfall' }), withXlsx()]).then(function (all) {
        var d = all[0];
        return window.XlsxExport.save(window.XlsxExport.buildErFootfall(d), 'ER Footfall Tracker ' + mIn.value + '.xlsx', { title: 'ER Footfall Tracker', period: mIn.value, freezeCols: 5 });
      }).catch(function (e) { I.toast(I.errText(e), true); }).then(function () { dl.disabled = false; });
    });
    load();
  }
})();
