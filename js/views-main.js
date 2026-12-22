/**
 * Main screens: Home (today at a glance), Patients (search + quick lists),
 * Patient card (locked + editable fields, edit trail), Upload (4 HIS boxes), Data quality, More.
 */
(function () {
  'use strict';
  var I = window.ICC, h = I.h, S = I.State;
  var Views = window.Views = window.Views || {};
  function p2(n) { n = Number(n) || 0; return (n < 10 ? '0' : '') + n; }

  /* ================= HOME ================= */
  Views.home = function (main) {
    var objs = I.indexObjects();
    var start = I.dayStart();
    var inHouse = objs.filter(function (o) { return o.status === 'IN'; });
    var k = {
      inhouse: inHouse.length,
      admitted: objs.filter(function (o) { return o.admn_dt >= start; }).length,
      transferred: objs.filter(function (o) { return o.last_transfer_dt >= start; }).length,
      discharged: objs.filter(function (o) { return o.status === 'DISCHARGED' && o.dis_dt >= start; }).length,
      notin: inHouse.filter(function (o) { return o.in_latest === 'N'; }).length
    };
    var day = new Date(Date.now() + 5.5 * 3600000).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
    main.appendChild(h('div', { class: 'pagehead' },
      h('div', null, h('h1', null, 'Today'), h('div', { class: 'sub' }, day + ', ' + I.fmtD(Date.now()))),
      S.index ? h('div', { class: 'small muted' }, 'Patient list as of ' + I.fmtDT(S.index.builtAt).slice(11)) : null));

    function tile(ico, n, label, list) {
      return h('button', { onclick: function () { I.go('patients/' + list); } },
        h('span', { class: 'ic' }, I.icon(ico, 20)), h('span', null, h('span', { class: 'n' }, n), h('span', { class: 'l' }, label)));
    }
    var todo = Views._todoCard();
    if (todo) main.appendChild(todo);
    main.appendChild(h('div', { class: 'today' }, tile('bed', k.inhouse, 'In-house', 'inhouse'), tile('admitted', k.admitted, 'Admitted today', 'admitted'),
      tile('transfer', k.transferred, 'Transferred today', 'transferred'), tile('discharged', k.discharged, 'Discharged today', 'discharged')));
    if (k.notin) {
      main.appendChild(h('div', { class: 'msg warn', style: 'cursor:pointer', onclick: function () { I.go('patients/notin'); } }, I.icon('alert'),
        h('span', null, k.notin + ' in-house patient' + (k.notin > 1 ? 's are' : ' is') + ' missing from the latest bed list and no discharge has arrived yet. Open the list.')));
    }

    // The building: report groups from the top floor down, Stay = in-house now.
    var groups = S.boot.settings.report_groups || [];
    var floors = h('ul', { class: 'floors' });
    groups.forEach(function (gr) {
      var mine = objs.filter(function (o) { return o.group === gr.name; });
      var stay = mine.filter(function (o) { return o.status === 'IN'; });
      var chips = h('div', { class: 'unitchips' });
      if (gr.units && gr.units.length) {
        // 5.5: each number opens its list
        var openU = function (u) { return function (e) { e.stopPropagation(); Views._openPatients({ quick: 'inhouse', floor: gr.name, unit: u, title: gr.name + ' · ' + u }); }; };
        gr.units.forEach(function (u) { chips.appendChild(h('button', { class: 'unitchip', onclick: openU(u) }, u + ' ' + p2(stay.filter(function (o) { return o.unit === u; }).length))); });
        var un = stay.filter(function (o) { return !o.unit || gr.units.indexOf(o.unit) < 0; }).length;
        if (un) chips.appendChild(h('button', { class: 'unitchip un', onclick: openU('Unassigned') }, 'Unassigned ' + p2(un)));
      }
      var m = String(gr.name).match(/^(\d+)/);
      floors.appendChild(h('li', { class: 'tap', tabindex: 0, role: 'button', 'aria-label': 'Open ' + gr.name + ' patients',
        onclick: function () { I.go('patients/floor/' + encodeURIComponent(gr.name)); },
        onkeydown: function (e) { if (e.key === 'Enter') I.go('patients/floor/' + encodeURIComponent(gr.name)); } },
        h('span', { class: 'plate' }, h('b', null, m ? m[1] : gr.name.slice(0, 3)), h('span', null, m ? 'floor' : '')),
        h('div', { class: 'floor-main' }, h('div', { class: 'stay' }, p2(stay.length), h('small', null, 'in-house · ' + gr.name)), chips),
        h('div', { class: 'floor-move' },
          h('button', { class: 'mv', onclick: function (e) { e.stopPropagation(); Views._openPatients({ quick: 'adm', floor: gr.name, title: gr.name + ' · admitted today' }); } },
            I.icon('admitted', 14), p2(mine.filter(function (o) { return o.admn_dt >= start; }).length) + ' in'),
          h('button', { class: 'mv', onclick: function (e) { e.stopPropagation(); Views._openPatients({ quick: 'dis', floor: gr.name, title: gr.name + ' · discharged today' }); } },
            I.icon('discharged', 14), p2(mine.filter(function (o) { return o.status === 'DISCHARGED' && o.dis_dt >= start; }).length) + ' out'))));
    });
    var left = h('div', null, h('div', { class: 'card' }, h('h2', null, 'Floors'), floors));

    // HIS uploads checklist
    var up = (S.boot.uploads && S.boot.uploads.boxes) || {};
    var cl = h('ul', { class: 'checklist' });
    ['admission', 'bed_occupancy', 'transfer', 'discharge'].forEach(function (ft) {
      var b = up[ft];
      if (!b) return;
      var lastU = b.last || b.Evening || b.Morning, n = b.count || (b.Morning ? 1 : 0) + (b.Evening ? 1 : 0);
      cl.appendChild(h('li', null, h('span', { class: 'fname' }, b.label),
        h('span', { class: 'slotpill ' + (lastU ? 'done' : 'missing'), title: lastU ? (lastU.src === 'auto' ? 'HIS robot' : lastU.by) + ' · ' + lastU.rows + ' rows' : 'Not uploaded yet' },
          I.icon(lastU ? 'check' : 'circle', 13), lastU ? (lastU.src === 'auto' ? 'Auto ' : 'Manual ') + I.t12(lastU.at) + (n > 1 ? ' · ' + n + ' today' : '') : 'Not uploaded today')));
    });
    var right = h('div', null, h('div', { class: 'card' }, h('div', { class: 'row between' }, h('h2', null, 'HIS uploads today'),
      I.can('upload') ? h('a', { href: '#/upload', class: 'small' }, 'Upload files') : null), cl));

    // Admissions today by payment category
    var cats = S.boot.paymentCategories.concat(['Unassigned']);
    var adm = objs.filter(function (o) { return o.admn_dt >= start; });
    var counts = cats.map(function (c) { return adm.filter(function (o) { return (o.payment_cat || 'Unassigned') === c; }).length; });
    var max = Math.max.apply(null, counts.concat([1]));
    var bars = h('ul', { class: 'bars' });
    cats.forEach(function (c, i) {
      if (c === 'Unassigned' && !counts[i]) return;
      bars.appendChild(h('li', { class: 'tap', tabindex: 0, role: 'button', onclick: function () { Views._openPatients({ quick: 'adm', cat: c, title: c + ' · admitted today' }); } },
        h('span', null, c), h('span', { class: 'track' }, h('span', { class: 'fill', style: 'display:block;width:' + Math.round(counts[i] / max * 100) + '%' })),
        h('span', { class: 'v' }, p2(counts[i]))));
    });
    bars.appendChild(h('li', { class: 'total tap', role: 'button', onclick: function () { I.go('patients/admitted'); } }, h('span', null, 'Admission details'), h('span'), h('span', { class: 'v' }, p2(adm.length))));
    right.appendChild(h('div', { class: 'card' }, h('h2', null, 'Admissions today by payment category'), bars));
    right.appendChild(h('p', { class: 'small' }, h('a', { href: '#/quality' }, 'Open the data-quality list'), '  ·  ',
      h('a', { href: '#', onclick: function (e) { e.preventDefault(); window.App.showChangePassword(false); } }, 'Change my password')));
    var pend = Views._pendingCard();
    if (pend) main.appendChild(pend);
    main.appendChild(h('div', { class: 'cols' }, left, right));
  };

  /* ================= HOME TO-DO (version 5.3) ================= */

  /** What is left today, in big buttons for the tablet: floor round per floor, open negatives, complaints, uploads. */
  Views._todoCard = function () {
    var box = h('div', { class: 'todo' });
    var card = h('section', { class: 'card todocard', 'aria-label': 'To do today' }, h('div', { class: 'row between' }, h('h2', null, 'To do today'),
      I.can('upload') ? h('a', { class: 'btn primary', href: '#/upload' }, I.icon('upload', 16), 'Upload HIS files') : null), box);
    function item(ico, big, label, sub, href, tone) {
      return h('a', { class: 'todoitem' + (tone ? ' ' + tone : ''), href: '#/' + href }, h('span', { class: 'ti-ico' }, I.icon(ico, 20)),
        h('span', { class: 'ti-txt' }, h('b', null, big), h('span', null, label), sub ? h('small', null, sub) : null));
    }
    function draw(d) {
      I.clear(box);
      // HIS uploads still missing today
      var up = (S.boot.uploads && S.boot.uploads.boxes) || {}, miss = [];
      ['admission', 'bed_occupancy', 'transfer', 'discharge'].forEach(function (ft) {
        var b = up[ft];
        if (b && !b.Morning && !b.last) miss.push(b.label);
      });
      if (I.can('upload') && miss.length) box.appendChild(item('upload', miss.length + ' file' + (miss.length > 1 ? 's' : ''), 'HIS upload due', miss.join(', '), 'upload', 'warn'));
      (d ? d.round : []).forEach(function (f) {
        var left = Math.max(0, f.inHouse - f.done - f.skipped);
        box.appendChild(item('feedback', f.done + ' / ' + f.inHouse, 'Floor round · ' + f.floor, left ? left + ' left' + (f.skipped ? ', ' + f.skipped + ' not in room' : '') : 'Done' + (f.skipped ? ' (' + f.skipped + ' not in room)' : ''),
          'round/' + encodeURIComponent(f.floor), left ? '' : 'done'));
      });
      if (d && d.negOpen) box.appendChild(item('alert', String(d.negOpen), 'Negative feedback not resolved', 'last 7 days', 'feedback/open', 'bad'));
      if (d && d.complaintsOpen) box.appendChild(item('clipboard', String(d.complaintsOpen), 'Complaints open', 'with HOD or awaiting closure', 'complaints', 'warn'));
      if (d && d.tempWaiting) box.appendChild(item('patients', String(d.tempWaiting), 'Temporary cards', 'waiting for HIS', 'patients/temp', ''));
      if (!box.children.length) box.appendChild(h('p', { class: 'muted small' }, d ? 'Nothing pending right now.' : 'Loading…'));
    }
    draw(null);
    I.swr('todo', {}, function (d) { draw(d); window.App.setBadges(d); }).catch(function () { if (!box.children.length || /Loading/.test(box.textContent)) draw({ round: [] }); });
    return card;
  };

  /** Temporary card for a patient not in the HIS files yet (version 5.3). */
  Views._tempPatient = function (prefill) {
    var err = h('div');
    var f = {};
    function inp(k, label, attrs) {
      f[k] = h('input', Object.assign({ type: 'text', autocomplete: 'off' }, attrs || {}));
      return h('label', { class: 'f' }, h('span', null, label), f[k]);
    }
    var bedDl = h('datalist', { id: 'tmp-beds' }), docDl = h('datalist', { id: 'tmp-docs' });
    var body = h('div', null,
      h('p', { class: 'small muted' }, 'For a patient who is not in the HIS files yet. The card shows "Waiting for HIS" and joins the HIS record at the next upload: same IP No, or same UMR No admitted within 7 days.'),
      err,
      h('div', { class: 'grid2' },
        inp('admn_no', 'IP No (Admn No)', { autocapitalize: 'characters', value: (prefill && prefill.admn_no) || '' }),
        inp('umr_no', 'UMR No', { autocapitalize: 'characters' }),
        inp('name', 'Patient name', { autocapitalize: 'words' }),
        inp('bed', 'Bed', { list: 'tmp-beds', autocapitalize: 'characters' }),
        inp('consultant', 'Consultant', { list: 'tmp-docs' }),
        inp('mobile', 'Mobile (optional)', { inputmode: 'tel' })),
      bedDl, docDl);
    Promise.all([I.Api.call('listBeds'), I.Api.call('listDoctors')]).then(function (r) {
      r[0].filter(function (b) { return b.active === 'Y'; }).forEach(function (b) { bedDl.appendChild(h('option', { value: String(b.bed_no) })); });
      r[1].filter(function (d) { return d.active !== 'N' && !d.merged_into; }).forEach(function (d) { docDl.appendChild(h('option', { value: d.display_name })); });
    }).catch(function () {});
    I.modal('Patient not in HIS yet', body, [
      { label: 'Cancel' },
      { label: 'Make card', primary: true, onClick: function () {
        var patient = {};
        Object.keys(f).forEach(function (k) { patient[k] = f[k].value.trim(); });
        I.clear(err);
        return I.Api.call('addTempPatient', { patient: patient }).then(function (d) {
          S.patients[d.patient.admn_no] = d.patient;
          I.toast('Temporary card made');
          window.App.dataChanged();
          I.go('patient/' + encodeURIComponent(d.patient.admn_no));
          return true;
        }).catch(function (e) {
          err.appendChild(h('div', { class: 'msg err' }, I.errText(e), e.extra && e.extra.admn_no ? h('span', null, ' ',
            h('a', { href: '#/patient/' + encodeURIComponent(e.extra.admn_no), onclick: function () { var m = document.querySelector('.modal-bg'); if (m) m.remove(); } }, 'Open that patient')) : null));
          return false;
        });
      } }
    ]);
  };

  /* ================= PATIENTS ================= */
  var QUICK = [
    ['inhouse', 'In-house'], ['admitted', 'Admitted today'], ['transferred', 'Transferred today'],
    ['discharged', 'Discharged today'], ['night', 'Night admissions (8 PM–8 AM)'], ['notin', 'Not in latest bed list'], ['repeat', 'Repeat admissions'],
    ['temp', 'Waiting for HIS'], ['range', 'Admitted from–to']
  ];
  var IST_MS = 5.5 * 3600000;
  function dayStartOf(d) { return Date.parse(d + 'T00:00:00Z') - IST_MS; }

  /**
   * 5.5: open the Patients list with a filter (from the Dashboard and Home).
   * f: {quick: 'inhouse'|'adm'|'dis', from, to, floor, ddept, unit, cat, title}
   */
  Views._openPatients = function (f) {
    sessionStorage.setItem('icc.pf', JSON.stringify(f || {}));
    sessionStorage.removeItem('icc.q');
    I.go('patients/list/' + Date.now().toString(36));
  };

  Views.patients = function (main, arg) {
    var q = sessionStorage.getItem('icc.q') || '';
    // 5.4: floor (report group) and unit filter; patients/floor/<name> opens a floor as tiles.
    var floorSel = sessionStorage.getItem('icc.pfloor') || '', unitSel = '';
    if (/^floor\//.test(arg || '')) { floorSel = arg.slice(6); arg = 'inhouse'; q = ''; sessionStorage.removeItem('icc.q'); }
    if (floorSel && !(S.boot.settings.report_groups || []).some(function (g) { return g.name === floorSel; })) floorSel = '';
    // 5.5: a filter from the Dashboard / Home, and Admitted from–to.
    var pf = null;
    if (/^list\//.test(arg || '')) {
      try { pf = JSON.parse(sessionStorage.getItem('icc.pf') || 'null'); } catch (e) { pf = null; }
      arg = pf ? (pf.quick === 'adm' ? 'range' : pf.quick === 'dis' ? 'disrange' : 'inhouse') : 'inhouse';
      floorSel = pf && pf.floor ? pf.floor : ''; q = '';
    }
    var rFrom = pf ? (pf.from || I.todayKey()) : (sessionStorage.getItem('icc.pfrom') || I.todayKey());
    var rTo = pf ? (pf.to || pf.from || I.todayKey()) : (sessionStorage.getItem('icc.pto') || I.todayKey());
    var quick = arg || (q ? '' : 'inhouse');
    var pageSize = 50, shown = pageSize, deptFilter = '';
    var rangeBox = h('div');
    var pfBox = h('div');
    var input = h('input', { type: 'search', placeholder: 'Search by bed, name, IP no, UMR no or mobile', value: q, 'aria-label': 'Search patients' });
    var chips = h('div', { class: 'chips' });
    var listBox = h('div');
    var olderBox = h('div');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Patients'),
      h('div', { class: 'sub' }, I.indexObjects().filter(function (o) { return o.status === 'IN'; }).length + ' in-house now')),
      I.can('edit_patient') || I.can('active_feedback') ? h('button', { class: 'btn', onclick: function () { Views._tempPatient(); } }, I.icon('plus', 16), 'Patient not in HIS yet') : null));
    var floorBar = h('div', { class: 'chips floorchips', role: 'group', 'aria-label': 'Floor' });
    var unitBar = h('div', { class: 'chips', role: 'group', 'aria-label': 'Unit' });
    var recentBox = h('div');
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'searchbox' }, I.icon('search'), input), floorBar, unitBar, chips, rangeBox, pfBox, recentBox, listBox, olderBox));
    function renderRange() {
      I.clear(rangeBox);
      if ((quick !== 'range' && quick !== 'disrange') || input.value.trim()) return;
      var t = I.todayKey();
      var f = h('input', { type: 'date', value: rFrom, max: t, 'aria-label': 'From' }), to = h('input', { type: 'date', value: rTo, max: t, 'aria-label': 'To' });
      var go = function () {
        if (f.value > to.value) { var x = f.value; f.value = to.value; to.value = x; }
        rFrom = f.value; rTo = to.value; sessionStorage.setItem('icc.pfrom', rFrom); sessionStorage.setItem('icc.pto', rTo); shown = pageSize; render();
      };
      f.addEventListener('change', go); to.addEventListener('change', go);
      rangeBox.appendChild(h('div', { class: 'toolbar wrap' }, h('span', { class: 'small' }, quick === 'disrange' ? 'Discharged' : 'Admitted'),
        h('label', { class: 'f inline' }, h('span', null, 'From'), f), h('label', { class: 'f inline' }, h('span', null, 'To'), to),
        h('span', { class: 'small muted' }, 'Patients of the last 30 days; older ones: search with "Include older records".')));
    }
    function renderPf() {
      I.clear(pfBox);
      if (!pf || !(pf.ddept || pf.unit || pf.cat || pf.title)) return;
      pfBox.appendChild(h('div', { class: 'msg info filterbar' }, h('span', null, 'Showing: ' + (pf.title || [pf.floor, pf.ddept, pf.unit, pf.cat].filter(String).join(' · '))),
        h('button', { class: 'btn small', onclick: function () { pf = null; sessionStorage.removeItem('icc.pf'); render(); } }, 'Clear')));
    }
    function pfFilter(list) {
      if (!pf) return list;
      return list.filter(function (o) {
        if (pf.ddept && String(o.ddept || o.department || '') !== pf.ddept) return false;
        if (pf.unit && (pf.unit === 'Unassigned' ? !!o.unit : o.unit !== pf.unit)) return false;
        if (pf.cat && (o.payment_cat || 'Unassigned') !== pf.cat) return false;
        return true;
      });
    }
    function renderFloors() {
      I.clear(floorBar); I.clear(unitBar);
      var inH = I.indexObjects().filter(function (o) { return o.status === 'IN'; });
      [{ name: '' }].concat(S.boot.settings.report_groups || []).forEach(function (g) {
        var n = g.name ? inH.filter(function (o) { return o.group === g.name; }).length : inH.length;
        floorBar.appendChild(h('button', { class: 'chip' + (g.name === floorSel ? ' on' : ''), 'aria-pressed': g.name === floorSel ? 'true' : 'false', onclick: function () {
          floorSel = g.name; unitSel = ''; sessionStorage.setItem('icc.pfloor', floorSel); shown = pageSize; render();
        } }, (g.name || 'All floors') + ' ', h('span', { class: 'cnt' }, String(n))));
      });
      var gr = (S.boot.settings.report_groups || []).filter(function (g) { return g.name === floorSel; })[0];
      if (gr && gr.units && gr.units.length) {
        [''].concat(gr.units).concat(['Unassigned']).forEach(function (u) {
          unitBar.appendChild(h('button', { class: 'chip small' + (u === unitSel ? ' on' : ''), onclick: function () { unitSel = u; render(); } }, u || 'All units'));
        });
      }
    }
    function floorFilter(list) {
      if (!floorSel) return list;
      var gr = (S.boot.settings.report_groups || []).filter(function (g) { return g.name === floorSel; })[0] || { units: [] };
      return list.filter(function (o) {
        if (o.group !== floorSel) return false;
        if (!unitSel) return true;
        if (unitSel === 'Unassigned') return !o.unit || (gr.units || []).indexOf(o.unit) < 0;
        return o.unit === unitSel;
      });
    }
    function renderChips() {
      I.clear(chips);
      QUICK.forEach(function (c) {
        chips.appendChild(h('button', { class: 'chip' + (quick === c[0] && !input.value ? ' on' : ''), onclick: function () {
          input.value = ''; sessionStorage.removeItem('icc.q'); quick = c[0]; pf = null; shown = pageSize; render();
        } }, c[1]));
      });
    }
    function quickList() {
      var start = I.dayStart();
      var all = I.indexObjects();
      var f = {
        inhouse: function (o) { return o.status === 'IN'; },
        admitted: function (o) { return o.admn_dt >= start; },
        transferred: function (o) { return o.last_transfer_dt >= start; },
        discharged: function (o) { return o.status === 'DISCHARGED' && o.dis_dt >= start; },
        notin: function (o) { return o.status === 'IN' && o.in_latest === 'N'; },
        // admitted between 8 PM yesterday and 8 AM today (IST): the Night IPD feedback list
        night: function (o) { return o.admn_dt >= start - 4 * 3600000 && o.admn_dt < start + 8 * 3600000; },
        repeat: function (o) { return o.flags.indexOf('R') >= 0 && (!deptFilter || o.department === deptFilter); },
        temp: function (o) { return o.status === 'IN' && o.flags.indexOf('M') >= 0; },
        range: function (o) { return o.admn_dt >= dayStartOf(rFrom) && o.admn_dt < dayStartOf(rTo) + 86400000; },
        disrange: function (o) { return o.status === 'DISCHARGED' && o.dis_dt >= dayStartOf(rFrom) && o.dis_dt < dayStartOf(rTo) + 86400000; }
      }[quick] || function () { return false; };
      return all.filter(f).sort(function (a, b) { return String(a.bed).localeCompare(String(b.bed), undefined, { numeric: true }); });
    }
    function render() {
      renderFloors();
      renderChips();
      renderRange();
      renderPf();
      I.clear(listBox); I.clear(olderBox); I.clear(recentBox);
      var qv = input.value.trim();
      var list = floorFilter(qv ? I.searchIndex(qv) : pfFilter(quickList()));
      if (!qv && !floorSel && !pf) recentBox.appendChild(Views._recentBar());
      if (!qv && floorSel && quick === 'inhouse' && !(pf && (pf.ddept || pf.unit || pf.cat))) { floorTiles(list); return; }
      if (!qv && quick === 'repeat') {
        var depts = {};
        I.indexObjects().forEach(function (o) { if (o.flags.indexOf('R') >= 0 && o.department) depts[o.department] = 1; });
        var sel = h('select', { onchange: function () { deptFilter = sel.value; shown = pageSize; render(); } }, h('option', { value: '' }, 'All departments'));
        Object.keys(depts).sort().forEach(function (d) { sel.appendChild(h('option', { value: d, selected: d === deptFilter ? 'selected' : null }, d)); });
        listBox.appendChild(h('div', { style: 'margin-bottom:8px' }, sel));
      }
      listBox.appendChild(h('div', { class: 'muted small' }, list.length + ' patient(s)'));
      var ul = h('ul', { class: 'list' });
      list.slice(0, shown).forEach(function (o) { ul.appendChild(patientRow(o)); });
      listBox.appendChild(ul);
      if (list.length > shown) listBox.appendChild(h('button', { class: 'btn small', onclick: function () { shown += pageSize; render(); } }, 'Show more'));
      if (qv.length >= 3) {
        olderBox.appendChild(h('button', { class: 'btn small', style: 'margin-top:10px', onclick: function () { searchOlder(qv); } }, 'Include older records (History)'));
      }
    }
    /** A floor as tiles, bed by bed (like the floor round); tap a tile for the patient card. */
    function floorTiles(list) {
      listBox.appendChild(h('div', { class: 'muted small' }, list.length + ' in-house on ' + floorSel + (unitSel ? ' · ' + unitSel : '')));
      var grid = h('div', { class: 'rgrid ptgrid' });
      var roundDone = {};
      function draw() {
        I.clear(grid);
        list.forEach(function (o) {
          var flags = [o.payment_cat, o.flags.indexOf('V') >= 0 ? 'VIP' : '', o.flags.indexOf('M') >= 0 ? 'Waiting for HIS' : ''].filter(String).join(' · ');
          var rd = roundDone[o.admn_no];
          grid.appendChild(h('button', { class: 'rtile' + (rd ? (rd === 'Negative' ? ' neg' : ' done') : ''), onclick: function () { I.go('patient/' + encodeURIComponent(o.admn_no)); } },
            h('span', { class: 'rt-bed' }, o.bed || '—'), h('span', { class: 'rt-name' }, o.name),
            h('span', { class: 'rt-meta' }, (o.unit || 'No unit') + (flags ? ' · ' + flags : '')),
            rd ? h('span', { class: 'rt-st' }, I.icon(rd === 'Negative' ? 'alert' : 'check', 14), 'Round ' + (rd === 'skip' ? 'not in room' : 'done')) : null));
        });
      }
      draw();
      listBox.appendChild(grid);
      if (I.can('active_feedback')) {
        I.swr('roundList', { floor: floorSel, day: I.todayKey() }, function (d) {
          roundDone = {};
          d.patients.forEach(function (x) { if (x.status) roundDone[x.admn] = x.status === 'skipped' ? 'skip' : (x.rec && x.rec.st) || 'Positive'; });
          if (document.body.contains(grid)) draw();
        }).catch(function () { /* the tiles still work */ });
      }
    }
    function searchOlder(qv) {
      I.clear(olderBox).appendChild(h('div', { class: 'muted small' }, h('span', { class: 'spin' }), ' Searching older records…'));
      I.Api.call('searchHistory', { q: qv }).then(function (d) {
        I.clear(olderBox);
        olderBox.appendChild(h('h3', null, 'Older records (' + d.results.length + ')' + (d.yearsSearched.length ? ' · ' + d.yearsSearched.join(', ') : ' · no history yet')));
        var ul = h('ul', { class: 'list' });
        d.results.forEach(function (o) { ul.appendChild(patientRow({ admn_no: o.admn_no, umr_no: o.umr_no, name: o.name, bed: o.bed,
          status: o.status, admn_dt: o.admn_dt, dis_dt: o.dis_dt, flags: '', payment_cat: '', unit: '', group: o.year })); });
        olderBox.appendChild(ul);
      }).catch(function (e) { I.clear(olderBox).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }
    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { sessionStorage.setItem('icc.q', input.value); shown = pageSize; render(); }, 120);
    });
    render();
    if (!arg && !floorSel && !window.matchMedia('(pointer: coarse)').matches) input.focus();
  };

  /* 5.4: recently opened patients (IP numbers only, on this device). */
  Views._remember = function (admn) {
    var key = 'recent.' + (S.profile ? S.profile.user.user_id : '');
    var l = I.Store.get(key, []).filter(function (x) { return x !== admn; });
    l.unshift(admn);
    I.Store.set(key, l.slice(0, 10));
  };
  Views._recentBar = function () {
    var l = I.Store.get('recent.' + (S.profile ? S.profile.user.user_id : ''), []);
    var byA = {};
    I.indexObjects().forEach(function (o) { byA[o.admn_no] = o; });
    var items = l.map(function (a) { return byA[a]; }).filter(Boolean);
    if (!items.length) return h('span');
    var bar = h('div', { class: 'recent' }, h('span', { class: 'small muted' }, 'Recent:'));
    items.forEach(function (o) {
      bar.appendChild(h('a', { class: 'chip small', href: '#/patient/' + encodeURIComponent(o.admn_no) }, (o.bed ? o.bed + ' · ' : '') + String(o.name).split(' ')[0]));
    });
    return bar;
  };

  function patientRow(o) {
    var badges = [];
    if (o.status !== 'IN') badges.push(h('span', { class: 'badge grey' }, 'Discharged ' + I.fmtD(o.dis_dt)));
    if (o.status !== 'IN' && o.dtype && o.dtype !== 'Discharge') badges.push(h('span', { class: 'badge bad' }, o.dtype));   // DAMA, DOR, Expired
    if (o.flags && o.flags.indexOf('V') >= 0) badges.push(h('span', { class: 'badge warn' }, 'VIP'));
    if (o.flags && o.flags.indexOf('R') >= 0) badges.push(h('span', { class: 'badge' }, 'Repeat'));
    if (o.flags && o.flags.indexOf('M') >= 0) badges.push(h('span', { class: 'badge warn' }, 'Waiting for HIS'));
    if (o.status === 'IN' && o.in_latest === 'N') badges.push(h('span', { class: 'badge warn' }, 'Not in latest bed list'));
    if (o.payment_cat) badges.push(h('span', { class: 'badge grey' }, o.payment_cat));
    if (o.unit) badges.push(h('span', { class: 'badge grey' }, o.unit));
    return h('li', { onclick: function () { I.go('patient/' + encodeURIComponent(o.admn_no)); } },
      h('div', { class: 'pt-row' }, h('span', { class: 'bed' }, o.bed || '—'),
        h('div', null, h('div', { class: 'nm' }, o.name), h('div', { class: 'small muted' }, o.admn_no + '  ·  ' + o.umr_no + (o.group ? '  ·  ' + o.group : '') + '  ·  admitted ' + I.fmtD(o.admn_dt)),
          badges.length ? h('div', null, badges) : null), h('span', { class: 'chev' }, I.icon('chevron'))));
  }

  /* ================= PATIENT CARD ================= */
  var FIELD_ORDER = ['bed', 'ward', 'room', 'consultant', 'ref_doctor', 'department', 'payment_cat', 'unit', 'organisation',
    'patient_group', 'ward_category', 'discharge_type', 'vip', 'gender', 'age'];

  Views.patient = function (main, admn, noFetch) {
    var box = h('div');
    Views._remember(admn);
    // 5.4: walk the floor bed by bed without going back.
    var me = I.indexObjects().filter(function (x) { return x.admn_no === admn; })[0];
    var top = h('div', { class: 'cardnav' });
    var floorName = me && me.status === 'IN' ? me.group : '';
    top.appendChild(h('a', { class: 'backlink', href: floorName ? '#/patients/floor/' + encodeURIComponent(floorName) : '#/patients' }, I.icon('back', 16), floorName || 'Patients'));
    if (floorName) {
      var sib = I.indexObjects().filter(function (o) { return o.status === 'IN' && o.group === floorName; })
        .sort(function (a, b) { return String(a.bed).localeCompare(String(b.bed), undefined, { numeric: true }); });
      var i = sib.map(function (o) { return o.admn_no; }).indexOf(admn);
      var prev = sib[i - 1], next = sib[i + 1];
      top.appendChild(h('span', { class: 'bednav' },
        prev ? h('a', { class: 'btn small', href: '#/patient/' + encodeURIComponent(prev.admn_no), 'aria-label': 'Previous bed ' + prev.bed }, '◀ ' + prev.bed) : null,
        h('span', { class: 'small muted' }, (i + 1) + ' of ' + sib.length),
        next ? h('a', { class: 'btn small', href: '#/patient/' + encodeURIComponent(next.admn_no), 'aria-label': 'Next bed ' + next.bed }, next.bed + ' ▶') : null));
    }
    main.appendChild(top);
    main.appendChild(box);
    var cached = S.patients[admn];
    if (cached) renderCard(box, cached);
    else {
      var o = I.indexObjects().filter(function (x) { return x.admn_no === admn; })[0];
      box.appendChild(h('div', { class: 'card' }, h('h1', null, o ? o.name : admn), h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…')));
    }
    if (noFetch && cached) return;
    I.Api.call('getPatient', { admn_no: admn }).then(function (p) {
      S.patients[admn] = p;
      if (I.route().arg === admn) renderCard(I.clear(box), p);
    }).catch(function (e) { I.clear(box).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
  };

  function renderCard(box, p) {
    I.clear(box);
    var lb = S.boot.labels;
    var b = p.badges;
    var head = h('div', { class: 'card' }, h('div', { class: 'pt-head' },
      h('span', { class: 'bedplate' }, h('b', null, p.fields.bed.value || '—'), h('span', null, p.report_group || 'bed')),
      h('div', null,
        h('h1', null, p.name),
        h('div', { class: 'pt-ids' }, h('span', null, 'IP ' + p.admn_no), h('span', null, 'UMR ' + p.umr_no), p.fields.consultant.value ? h('span', null, p.fields.consultant.value) : null),
        h('div', null,
          h('span', { class: 'badge ' + (p.status === 'IN' ? 'ok' : 'grey') }, p.status === 'IN' ? 'In-house' : 'Discharged ' + p.dis_dt_f),
          p.status !== 'IN' && p.fields.discharge_type.value && p.fields.discharge_type.value !== 'Discharge' ? h('span', { class: 'badge bad' }, p.fields.discharge_type.value) : null,
          b.vip ? h('span', { class: 'badge warn' }, 'VIP') : null,
          b.readmission ? h('span', { class: 'badge bad' }, 'Re-admission (' + b.readmissionDays + ' days)') : (b.repeat ? h('span', { class: 'badge' }, 'Repeat admission') : null),
          h('span', { class: 'badge navy' }, b.payment_cat || 'Payment: unassigned'),
          h('span', { class: 'badge ' + (b.unit === 'Unassigned' ? 'warn' : 'grey') }, 'Unit: ' + b.unit),
          b.er ? h('span', { class: 'badge' }, 'Via ER') : null,
          p.source === 'MANUAL' ? h('span', { class: 'badge warn', title: 'Typed in by ICC. Joins the HIS record at the next upload (same IP No, or same UMR No within 7 days).' }, 'Waiting for HIS') : null,
          p.status === 'IN' && p.in_latest === 'N' ? h('span', { class: 'badge warn' }, 'Not in latest bed list since ' + p.not_in_list_since) : null,
          p.fromHistory ? h('span', { class: 'badge grey' }, 'History ' + p.fromHistory) : null))));
    box.appendChild(head);
    var onChange = function (d) {
      if (d && d.patient) S.patients[d.patient.admn_no] = d.patient;
      rerender(p.admn_no);
      if (d && d.patient) window.App.dataChanged();
    };
    box.appendChild(Views._sections(p, onChange));

    var locked = h('div', { class: 'card' }, h('h2', null, 'From HIS'), h('p', { class: 'small muted', style: 'margin:-6px 0 6px' }, 'These come from HIS and cannot be edited.'));
    var lg = h('div', { class: 'fieldgrid' });
    function lockRow(k, v) { lg.appendChild(h('div', { class: 'fld' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v || '—'), h('span', { class: 'lock', title: 'From HIS, not editable' }, I.icon('lock', 14)))); }
    lockRow('UMR No', p.umr_no);
    lockRow('IP No', p.admn_no);
    lockRow('Name', p.name);
    var tel = String(p.mobile || '').replace(/[^\d+]/g, '');
    lg.appendChild(h('div', { class: 'fld' }, h('span', { class: 'k' }, 'Mobile'),
      h('span', { class: 'v' }, tel.length >= 10 ? h('a', { href: 'tel:' + tel }, p.mobile) : (p.mobile || '—')), h('span', { class: 'lock' }, I.icon('lock', 14))));
    lockRow('Address', p.address);
    lockRow('Area', p.area);
    lockRow('Responsible person / alternate', p.alt_contact);
    lockRow('Admission', p.admn_dt_f);
    lockRow('Discharge', p.dis_dt_f + (p.dschrg_status ? ' (' + p.dschrg_status + ')' : ''));
    if (p.prev_admn_no) lockRow('Previous admission', p.prev_admn_no + ' · ' + p.prev_admn_dt_f);
    locked.appendChild(lg);
    box.appendChild(locked);

    var ed = h('div', { class: 'card' }, h('h2', null, 'Details'), h('p', { class: 'small muted', style: 'margin:-6px 0 6px' }, 'Edit a value when HIS is wrong. HIS uploads never overwrite your edit.'));
    var eg = h('div', { class: 'fieldgrid' });
    var canEdit = I.can('edit_patient') && !p.fromHistory;
    FIELD_ORDER.forEach(function (f) {
      var fd = p.fields[f];
      eg.appendChild(h('div', { class: 'fld' }, h('span', { class: 'k' }, lb[f] || f),
        h('span', { class: 'v' }, fd.value || (f === 'unit' ? 'Unassigned' : '—'),
          fd.differs ? h('span', { class: 'hisdiff' }, 'HIS differs: ' + (fd.his || 'blank')) : null),
        canEdit ? h('button', { class: 'btn small', 'aria-label': 'Edit ' + (lb[f] || f), onclick: function () { editField(p, f); } }, I.icon('edit', 14), 'Edit') : null));
    });
    ed.appendChild(eg);
    box.appendChild(ed);


    var events = [];
    events.push({ ts: p.admn_dt, text: 'Admitted' + (p.fields.bed.his ? ' · bed ' + p.fields.bed.his : '') });
    if (p.dis_dt) events.push({ ts: p.dis_dt, text: 'Discharged' + (p.fields.discharge_type.value ? ' · ' + p.fields.discharge_type.value : '') });
    (p.timeline || []).forEach(function (e) {
      events.push({ ts: e.ts, text: (e.kind === 't' ? 'Bed transfer ' : '') + e.text, extra: e.kind === 't' ? Views._upgradeFromHop(p, e.text, onChange) : null });
    });
    events.sort(function (a, b2) { return b2.ts - a.ts; });
    var tl = h('ul', { class: 'timeline' });
    events.forEach(function (e) { tl.appendChild(h('li', null, h('div', { class: 'small muted' }, I.fmtDT(e.ts)), e.text, e.extra ? h('div', null, e.extra) : null)); });
    box.appendChild(h('div', { class: 'card' }, h('h2', null, 'Timeline'), tl));
  }

  function rerender(admn) {
    if (I.route().page === 'patient' && I.route().arg === admn) Views.patient(I.clear(document.getElementById('main')), admn, true);
  }

  /** Lists used by the edit dialog, loaded once per session. */
  function lists() {
    if (S._lists) return Promise.resolve(S._lists);
    return Promise.all([I.Api.call('listBeds'), I.Api.call('listDoctors'), I.Api.call('listDepartments')]).then(function (r) {
      S._lists = { beds: r[0], doctors: r[1], departments: r[2] };
      return S._lists;
    });
  }

  function editField(p, f) {
    var fd = p.fields[f];
    var lb = S.boot.labels[f] || f;
    var input;
    var note = h('input', { type: 'text', placeholder: 'Reason (optional)' });
    var body = h('div', null, h('p', { class: 'small muted' }, 'HIS value: ' + (fd.his || 'blank')));
    var holder = h('div', null, h('span', { class: 'spin' }));
    body.appendChild(holder);
    body.appendChild(h('label', { class: 'f' }, h('span', null, 'Note'), note));
    function select(options, cur) {
      var s = h('select');
      options.forEach(function (o) { s.appendChild(h('option', { value: o[0], selected: o[0] === cur ? 'selected' : null }, o[1])); });
      return s;
    }
    var ready = lists().then(function (L) {
      I.clear(holder);
      if (f === 'payment_cat') input = select([['', '(unassigned)']].concat(S.boot.paymentCategories.map(function (c) { return [c, c]; })), fd.value);
      else if (f === 'unit') input = select([['', 'Unassigned']].concat((S.boot.settings.units || []).map(function (u) { return [u, u]; })), fd.value);
      else if (f === 'discharge_type') input = select([['', '(none)']].concat((S.boot.settings.discharge_types || []).map(function (d) { return [d.name, d.name]; })), fd.value);
      else if (f === 'vip') input = select([['N', 'No'], ['Y', 'Yes']], fd.value || 'N');
      else if (f === 'gender') input = select([['', '—'], ['Male', 'Male'], ['Female', 'Female'], ['Other', 'Other']], fd.value);
      else {
        var dl = null;
        var opts = f === 'bed' ? L.beds.filter(function (b) { return b.active === 'Y'; }).map(function (b) { return b.bed_no + ''; })
          : (f === 'consultant' || f === 'ref_doctor') ? L.doctors.filter(function (d) { return d.active !== 'N'; }).map(function (d) { return d.display_name; })
          : f === 'department' ? L.departments.filter(function (d) { return d.active !== 'N'; }).map(function (d) { return d.name; }) : null;
        if (opts) { dl = h('datalist', { id: 'dl-' + f }); opts.forEach(function (o) { dl.appendChild(h('option', { value: o })); }); }
        input = h('input', { type: 'text', value: fd.value, list: dl ? 'dl-' + f : null });
        if (dl) holder.appendChild(dl);
        if (f === 'bed') holder.appendChild(h('p', { class: 'small muted' }, 'Ward and room follow the bed list automatically.'));
      }
      holder.appendChild(h('label', { class: 'f' }, h('span', null, lb), input));
      if (fd.his && fd.his !== fd.value) holder.appendChild(h('button', { class: 'btn small', onclick: function () { input.value = fd.his; } }, 'Use HIS value'));
      input.focus();
    }).catch(function (e) { I.clear(holder).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    I.modal('Edit ' + lb, body, [
      { label: 'Cancel' },
      { label: 'Save', primary: true, onClick: function () {
        return ready.then(function () {
          var val = input.value.trim();
          if (val === (fd.value || '')) return true;
          // Optimistic: show the new value at once, roll back if the server refuses.
          var before = JSON.parse(JSON.stringify(p));
          p.fields[f].value = val; p.fields[f].differs = val !== p.fields[f].his;
          if (f === 'unit') p.badges.unit = val || 'Unassigned';
          if (f === 'payment_cat') p.badges.payment_cat = val;
          rerender(p.admn_no);
          var changes = {}; changes[f] = val;
          I.Api.call('editPatient', { admn_no: p.admn_no, changes: changes, note: note.value }).then(function (d) {
            S.patients[p.admn_no] = d.patient;
            rerender(p.admn_no);
            I.toast('Saved');
            window.App.dataChanged();
          }).catch(function (e) {
            S.patients[p.admn_no] = before;
            rerender(p.admn_no);
            I.toast('Not saved: ' + I.errText(e), true);
          });
          return true;
        });
      } }
    ]);
  }

  /* ================= UPLOAD ================= */
  var ORDER = ['admission', 'bed_occupancy', 'transfer', 'discharge'];

  Views.upload = function (main) {
    if (!I.can('upload')) { main.appendChild(h('div', { class: 'msg err' }, 'You do not have the Upload HIS data permission.')); return; }
    var detected = {};      // fileType -> parsed sheet + file name
    var busy = false;
    var results = h('div');
    var fileInput = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', multiple: true, class: 'hidden', onchange: function () { readFiles(fileInput.files); fileInput.value = ''; } });
    var drop = h('div', { class: 'drop', onclick: function () { if (!busy) fileInput.click(); } },
      I.icon('upload', 28), h('b', null, 'Choose HIS files, or drop them here'),
      h('div', { class: 'small muted' }, 'Bed Occupancy, Admission List, Discharge Report, Bed Transfer — any order, one or several at once. Each file is recognised by its column headings. The IP Expenditure report goes to the Estimate sheet (Net Bill and Deposit).'));
    ['dragover', 'dragenter'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { if (!busy) readFiles(e.dataTransfer.files); });
    var boxesWrap = h('div', { class: 'boxes' });
    var uploadAll = h('button', { class: 'btn primary', disabled: true, onclick: function () { run(ORDER.filter(function (ft) { return detected[ft]; })); } }, 'Upload all detected files');
    var clearBtn = h('button', { class: 'btn', disabled: true, onclick: function () { detected = {}; renderBoxes(); } }, 'Clear');
    var undoBox = h('div');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Upload HIS files'), h('div', { class: 'sub' }, 'Upload whenever you need: any time, as often as you like. A file sent twice does no harm.'))));
    main.appendChild(h('div', { class: 'card' }, drop, fileInput, boxesWrap, h('div', { class: 'row', style: 'margin-top:12px' }, uploadAll, clearBtn)));
    main.appendChild(results);
    main.appendChild(undoBox);
    var tab = Views._tabletCard();
    if (tab) main.appendChild(tab);

    function renderBoxes() {
      I.clear(boxesWrap);
      var status = (S.boot.uploads && S.boot.uploads.boxes) || {};
      ORDER.forEach(function (ft) {
        var st = status[ft] || {};
        var d = detected[ft];
        boxesWrap.appendChild(h('div', { class: 'box' + (d ? ' ready' : '') },
          h('h4', null, S.boot.fileTypes[ft]),
          (function () {
            var x = st.last || st.Evening || st.Morning, n = st.count || (st.Morning ? 1 : 0) + (st.Evening ? 1 : 0);
            return [h('div', { class: 'slot' + (x ? ' done' : ' missing') }, I.icon(x ? 'check' : 'circle', 14),
              x ? 'Last: ' + I.t12(x.at) + ', ' + (x.src === 'auto' ? 'Auto (HIS robot)' : x.by) + ', ' + x.rows + ' rows' : 'Not uploaded today'),
              n > 1 ? h('div', { class: 'slot small muted' }, n + ' uploads today') : null];
          })(),
          d ? h('div', { class: 'file' }, h('div', { class: 'fname', title: d.fileName }, d.fileName),
            h('div', { class: 'small' }, d.rows.length + ' rows' + (d.meta.dateTo ? ' · dated ' + I.fmtD(d.meta.dateTo) : '')),
            d.meta.missingFields.length ? h('div', { class: 'small warn-text' }, 'Columns not found: ' + d.meta.missingFields.join(', ')) : null) : null,
          d ? h('button', { class: 'btn small primary', disabled: busy, onclick: function () { run([ft]); } }, 'Upload this file') : null));
      });
      uploadAll.disabled = busy || !Object.keys(detected).length;
      clearBtn.disabled = busy || !Object.keys(detected).length;
      uploadAll.textContent = busy ? 'Uploading…' : 'Upload all detected files';
      drop.classList.toggle('disabled', busy);
    }

    function readFiles(files) {
      var list = Array.prototype.slice.call(files);
      I.loadLib('xlsx').then(function (XLSX) { list.forEach(function (f) { readOne(XLSX, f); }); })
        .catch(function (e) { I.toast(I.errText(e), true); });
    }
    function readOne(XLSX, file) {
        var reader = new FileReader();
        reader.onload = function () {
          try {
            // 5.4: the IP Expenditure report goes to the Estimate sheet (Net Bill and Deposit).
            var exp = window.HisParse.parseExpenditure(XLSX, new Uint8Array(reader.result));
            if (exp) {
              var mb = h('div');
              results.insertBefore(mb, results.firstChild);
              Views._uploadExpenditure(file, mb, Promise.resolve(exp));
              return;
            }
            var sheets = window.HisParse.parseHis(XLSX, new Uint8Array(reader.result), S.boot.settings.his_mapping, S.boot.dateFields);
            if (!sheets.length) { results.insertBefore(h('div', { class: 'msg err' }, file.name + ': not recognised as a HIS file (column headings not found). Check Settings > Column mapping.'), results.firstChild); return; }
            sheets.forEach(function (sh) { sh.fileName = file.name; detected[sh.fileType] = sh; });
            renderBoxes();
          } catch (e) {
            results.insertBefore(h('div', { class: 'msg err' }, file.name + ': ' + I.errText(e)), results.firstChild);
          }
        };
        reader.readAsArrayBuffer(file);
    }

    /** Upload the chosen file types in ONE call. */
    function run(types, confirm) {
      if (busy || !types.length) return Promise.resolve();
      busy = true; renderBoxes();
      var rowsTotal = types.reduce(function (n, ft) { return n + detected[ft].rows.length; }, 0);
      var card = h('div', { class: 'card' }, h('div', null, h('span', { class: 'spin' }), ' Uploading ' + types.length + ' file(s), ' + rowsTotal + ' rows… please keep this page open.'));
      results.insertBefore(card, results.firstChild);
      var files = types.map(function (ft) { var d = detected[ft]; return { fileType: ft, fileName: d.fileName, fields: d.fields, rows: d.rows, meta: d.meta }; });
      return I.Api.call('uploadHisBatch', { files: files, confirm: confirm || {} }).then(function (r) {
        if (r.needConfirm) {
          results.removeChild(card);
          busy = false; renderBoxes();
          return I.confirmBox('Please check', r.needConfirm.map(function (c) { return c.message; }).join('\n\n'), 'Upload anyway').then(function (yes) {
            if (!yes) return;
            var c = Object.assign({}, confirm || {});
            r.needConfirm.forEach(function (x) { c[x.key] = true; });
            return run(types, c);
          });
        }
        types.forEach(function (ft) { delete detected[ft]; });
        S.boot.uploads = r.uploads; I.Store.set('boot.' + S.branchId, S.boot);
        showSummary(card, r);
        busy = false; renderBoxes(); renderUndo();
        window.App.dataChanged();
      }).catch(function (e) {
        busy = false; renderBoxes();
        I.clear(card).appendChild(h('div', { class: 'msg err' }, 'Upload failed: ' + I.errText(e) + ' Nothing was saved; you can try again.'));
      });
    }

    function showSummary(card, r) {
      I.clear(card);
      card.appendChild(h('div', { class: 'row between' }, h('h2', null, 'Uploaded ' + r.files.length + ' file(s)'), h('span', { class: 'small muted' }, r.at + ' · ' + r.by)));
      var t = h('table', { class: 't' }, h('tr', null, ['File', 'Slot', 'Rows', 'New', 'Updated', 'Unchanged', 'Your edits kept', 'Not in latest bed list'].map(function (x) { return h('th', null, x); })));
      r.files.forEach(function (f) {
        t.appendChild(h('tr', null, h('td', null, h('b', null, f.fileLabel)), h('td', null, f.slot), h('td', null, f.rows), h('td', null, f.new),
          h('td', null, f.updated), h('td', null, f.unchanged), h('td', null, f.editsKeptPatients || 0), h('td', null, f.fileType === 'bed_occupancy' ? f.notInLatest : '—')));
      });
      card.appendChild(h('div', { class: 'tablewrap' }, t));
      card.appendChild(h('div', { class: 'msg ok small' }, 'Nothing deleted. ' + r.files.reduce(function (n, f) { return n + (f.transfersAdded || 0); }, 0) + ' bed transfer hop(s) recorded.'));
      r.files.forEach(function (f) {
        (f.confirmed || []).forEach(function (w) { card.appendChild(h('div', { class: 'msg warn small' }, w + ' (confirmed)')); });
        (f.warnings || []).forEach(function (w) { card.appendChild(h('div', { class: 'msg warn small' }, f.fileLabel + ': ' + w)); });
      });
      if (r.unknownBeds.length) {
        var ub = h('div', { class: 'msg warn' }, 'Beds not in the bed list: ');
        r.unknownBeds.forEach(function (b) {
          ub.appendChild(h('span', { style: 'margin-right:8px;display:inline-block' }, b.bed_no + ' (' + (b.ward || '?') + ')',
            I.can('manage_lists') ? h('button', { class: 'btn small', style: 'margin-left:4px', onclick: function (ev) {
              ev.target.disabled = true;
              I.Api.call('saveBed', { bed: { bed_no: b.bed_no, ward: b.ward, room: b.room } }).then(function () { ev.target.textContent = 'Added'; S._lists = null; })
                .catch(function (e) { I.toast(I.errText(e), true); ev.target.disabled = false; });
            } }, 'Add to bed list') : null));
        });
        card.appendChild(ub);
      }
      if (r.backDated && r.backDated.length) card.appendChild(h('div', { class: 'msg ok small' }, 'Discharges entered late in HIS for ' +
        r.backDated.join(', ') + ': the figures of ' + (r.backDated.length > 1 ? 'those days' : 'that day') + ' were updated.'));
      if (r.tempMerged) card.appendChild(h('div', { class: 'msg ok small' }, r.tempMerged + ' temporary card(s) joined their HIS record' +
        (r.tempMergedList && r.tempMergedList.length ? ' (' + r.tempMergedList.map(function (x) { return x.from + ' → ' + x.to; }).join(', ') + ', matched by UMR No)' : '') + '.'));
      if (r.recordsLinked) card.appendChild(h('div', { class: 'msg ok small' }, r.recordsLinked + ' Night OPD / LAMA record(s) made before admission are now on the patient card (matched by UHID).'));
      if (r.newDoctors.length) card.appendChild(h('div', { class: 'msg info small' }, 'New doctors learned: ' + r.newDoctors.join(', ') + '. Merge spellings in Settings > Doctors.'));
      if (r.newDepartments.length) card.appendChild(h('div', { class: 'msg info small' }, 'New departments: ' + r.newDepartments.join(', ') + ' — assign HOD in Settings > Departments.'));
      if (r.newOrgs.length) card.appendChild(h('div', { class: 'msg info small' }, 'New organisations: ' + r.newOrgs.join(', ') + '.'));
    }

    function renderUndo() {
      I.clear(undoBox);
      var last = S.boot.uploads && S.boot.uploads.lastUpload;
      if (!last) return;
      undoBox.appendChild(h('div', { class: 'card' }, h('div', { class: 'row between' },
        h('div', null, h('b', null, 'Last upload: '), last.label + ' · ' + last.at + ' · ' + last.by),
        h('button', { class: 'btn danger', onclick: function () {
          I.confirmBox('Undo last upload?', 'This reverts only the HIS values brought by "' + last.label + '" at ' + last.at +
            '. Your edits and all ICC entries stay. Patients that only this upload created are hidden, not deleted.', 'Undo').then(function (yes) {
            if (!yes) return;
            I.Api.call('undoUpload', { uploadId: last.uploadId }).then(function (u) {
              I.toast('Undone: ' + u.restored + ' restored, ' + u.voidedNew + ' hidden');
              S.patients = {};
              return I.Api.call('uploadStatus').then(function (st) {
                S.boot.uploads = st; I.Store.set('boot.' + S.branchId, S.boot);
                renderBoxes(); renderUndo(); window.App.dataChanged();
              });
            }).catch(function (e) { I.toast(I.errText(e), true); });
          });
        } }, 'Undo last upload'))));
    }

    renderBoxes(); renderUndo();
  };

  /* ================= DATA QUALITY ================= */
  Views.quality = function (main) {
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Data quality'), h('div', { class: 'sub' }, 'Things in the HIS data to check or correct.'))));
    var box = h('div', null, h('span', { class: 'spin' }), ' Checking…');
    main.appendChild(box);
    var titles = {
      missing_mobile: 'In-house patients with missing mobile', discharge_before_admission: 'Discharge before admission',
      occupied_after_discharge: 'Bed shown occupied for a discharged patient', two_in_one_bed: 'Two patients in one bed',
      stale_open: 'Open admissions not in the bed list (no discharge yet)', unknown_bed: 'Beds not in the bed list',
      repeat_admissions: 'Repeat admissions (in-house)',
      temp_waiting: 'Temporary cards still not found in HIS after 7 days (check the IP No / UMR No typed)'
    };
    I.Api.call('dataQuality').then(function (d) {
      I.clear(box);
      if (d.newDepartments.length) box.appendChild(h('div', { class: 'msg warn' }, 'New departments without HOD: ' + d.newDepartments.join(', ') + '. ',
        h('a', { href: '#/settings/departments' }, 'Assign HOD')));
      Object.keys(titles).forEach(function (k) {
        var list = d.lists[k] || [];
        var c = h('div', { class: 'card' }, h('h2', null, titles[k] + ' (' + list.length + ')'));
        if (!list.length) c.appendChild(h('div', { class: 'muted small' }, 'None.'));
        var ul = h('ul', { class: 'list' });
        list.slice(0, 100).forEach(function (o) {
          ul.appendChild(h('li', { onclick: function () { I.go('patient/' + encodeURIComponent(o.admn_no)); } },
            h('div', { class: 'pt-row' }, h('span', { class: 'bed' }, o.bed || '—'), h('div', null, h('div', { class: 'nm' }, o.name),
              h('div', { class: 'small muted' }, o.admn_no + (o.department ? ' · ' + o.department : '') + (o.detail ? ' · ' + o.detail : '')),
              o.readmission ? h('span', { class: 'badge bad' }, 'Re-admission') : null))));
        });
        c.appendChild(ul);
        box.appendChild(c);
      });
    }).catch(function (e) { I.clear(box).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
  };

  /* ================= MORE (phone menu) ================= */
  Views.more = function (main) {
    main.appendChild(h('div', { class: 'pagehead' }, h('h1', null, 'More')));
    window.App.sections().forEach(function (sec) {
      if (['home'].indexOf(sec.id) >= 0) return;
      var ul = h('ul', { class: 'list' });
      sec.pages.forEach(function (pg) {
        ul.appendChild(h('li', { onclick: function () { I.go(pg.page); } }, h('div', { class: 'pt-row' }, h('span', null, pg.label), h('span', { class: 'chev' }, I.icon('chevron')))));
      });
      main.appendChild(h('div', { class: 'card morecard' }, h('h2', null, I.icon(sec.ico, 18), ' ', sec.label), ul));
    });
    // 5.4: text size for this device
    var big = I.Store.get('textsize', '') === 'large';
    var seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Text size' });
    [['', 'Normal'], ['large', 'Large']].forEach(function (x) {
      seg.appendChild(h('button', { class: (x[0] === 'large') === big ? 'on' : '', onclick: function () {
        I.Store.set('textsize', x[0]); window.App.applyTextSize(); I.go('more'); window.App.render();
      } }, x[1]));
    });
    main.appendChild(h('div', { class: 'card row between' }, h('b', null, 'Text size on this device'), seg));
    var ul = h('ul', { class: 'list card' });
    if (I.can('upload')) ul.appendChild(h('li', { onclick: function () { I.go('upload'); } }, 'Upload HIS files'));
    ul.appendChild(h('li', { onclick: function () { window.App.showChangePassword(false); } }, 'Change my password'));
    ul.appendChild(h('li', { onclick: function () { window.App.logout(); } }, 'Log out'));
    main.appendChild(ul);
  };
})();
