/**
 * Phase 2 screens: the ICC forms (drawn from the server's form list), the patient card
 * sections, the discharge-call pool, the General area, inventory and the Manager pending list.
 */
(function () {
  'use strict';
  var I = window.ICC, h = I.h, S = I.State;
  var Views = window.Views = window.Views || {};

  var SECTION_ORDER = ['active_feedback', 'google_review', 'discharge_call', 'night_ipd', 'complaint', 'dama_dor', 'room_upgrade', 'wow',
    'video_feedback', 'loyalty', 'lead_homecare', 'lead_campaign', 'lead_success', 'pcc', 'tablet'];
  // Version 5.3: feedback (floor round, Google reviews, complaints) moved to the Feedback section.
  var GENERAL_KINDS = ['training', 'special_activity', 'care_coach', 'ambulance_108', 'lead_success', 'night_opd', 'lama'];

  function forms() { return (S.boot && S.boot.forms) || { forms: [], manual: [] }; }
  function formDef(kind) {
    // 5.5: Day IPD / Day OPD records (from ER visits, 8 AM to 8 PM) show like the night ones.
    var m = /^day_(ipd|opd)$/.exec(kind);
    if (m) { var n = formDef('night_' + m[1]); return n && Object.assign({}, n, { kind: kind, label: n.label.replace(/^Night/, 'Day') }); }
    return forms().forms.filter(function (f) { return f.kind === kind; })[0];
  }
  function label(kind) { if (kind === 'tablet') return 'Discharge Feedback (Tablet)'; var d = formDef(kind); return d ? d.label : kind; }
  function today() { return dayKeyOf(Date.now()); }
  function dayKeyOf(ms) { var d = new Date(ms + 5.5 * 3600000); return d.toISOString().slice(0, 10); }
  function fmtDay(d) { return d ? d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(0, 4) : ''; }
  function me() { return S.profile.user; }
  function isManager() { return !!(S.boot && S.boot.manager); }
  function canChange(rec) { return isManager() || rec.uid === me().user_id || (!rec.uid && rec.u === (me().display_name || me().username)); }
  /** 5.7.1: DAMA/DOR made from HIS, waiting for reason and details: anyone with the DAMA/DOR tick can fill it. */
  function waitsDetails(rec) { return rec.k === 'dama_dor' && rec.data && rec.data.auto && !rec.data.filled; }
  function settings() { return S.boot.settings; }
  function groups() { return (settings().report_groups || []).map(function (g) { return g.name; }); }

  /** One short line from a record's values. */
  function summary(kind, data) {
    if (kind === 'tablet') return (data.src === 'app' ? 'NPS ' + data.nps : 'Score ' + data.score) + (data.feedback ? ' · ' + data.feedback : '');
    var def = formDef(kind);
    if (!def) return '';
    var parts = [];
    def.fields.some(function (f) {
      var v = data[f.k];
      if (v === '' || v === undefined || v === null) return false;
      if (f.t === 'stars') parts.push(starText(v));
      else if (['area', 'text', 'combo', 'sel', 'reason', 'dept', 'num', 'nps'].indexOf(f.t) >= 0) parts.push(f.t === 'nps' ? 'NPS ' + v : String(v));
      return parts.length >= 2;
    });
    return parts.join(' · ');
  }

  function starText(n) { n = Number(n) || 0; return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n) + ' ' + n + '/5'; }

  function stBadge(rec) {
    var out = [];
    if (rec.st) out.push(h('span', { class: 'badge ' + (rec.st === 'Positive' ? 'ok' : rec.st === 'Neutral' ? 'grey' : 'bad') }, rec.st));
    var s = rec.s;
    if (s === 'saving') return [h('span', { class: 'badge saving' }, 'Saving…')];
    var cs = rec.k === 'complaint' ? s : (rec.data && rec.data.cmp ? rec.data.cs : '');
    if (cs) {
      var lab = cs === 'closed' ? 'Closed' : cs === 'action' ? 'Action given' : 'With HOD';
      out.push(h('span', { class: 'badge ' + (cs === 'closed' ? 'ok' : cs === 'action' ? 'info' : 'warn') },
        (rec.data && rec.data.cmp ? rec.data.cmp + ' · ' : '') + lab));
    }
    if (rec.k === 'dama_dor') {
      if (waitsDetails(rec)) out.push(h('span', { class: 'badge warn' }, 'Details pending'));
      if (s === 'open') out.push(h('span', { class: 'badge warn' }, 'Not discharged yet'));
      if (s === 'closed') out.push(h('span', { class: 'badge grey' }, 'Discharged' + (rec.dod ? ' ' + rec.dod : '')));
      if (s === 'stayed') out.push(h('span', { class: 'badge ok' }, 'Counselled and stayed'));
    }
    if (rec.data && rec.data.round) out.push(h('span', { class: 'badge navy' }, 'Signed'));
    if (rec.data && rec.data.resolved) out.push(h('span', { class: 'badge ' + (rec.data.resolved === 'Yes' ? 'ok' : 'warn') }, 'Resolved: ' + rec.data.resolved));
    if (rec.k === 'discharge_call') {
      var d = rec.data || {};
      out.push(h('span', { class: 'badge grey' }, 'Try ' + (d.attempt || 1)));
      if (s === 'retry') out.push(h('span', { class: 'badge warn' }, 'Try again'));
      if (s === 'failed') out.push(h('span', { class: 'badge grey' }, 'Not reached'));
    }
    return out;
  }

  /* ================= FORM DRAWING ================= */

  /**
   * Draw a form. opts: {def, values, snap (patient values), floor, needFloor, manual, day}
   * Returns {el, read()} where read() returns {data, floor, day, manual} or throws a message.
   */
  function buildForm(opts) {
    var def = opts.def, vals = opts.values || {}, snap = opts.snap || {};
    var picks = settings().pick_lists || {};
    var wrap = h('div', { class: 'form' });
    var inputs = {}, extra = {};
    var depts = S.boot.depts || [];

    function fieldLabel(f, req) { return h('span', null, f.l, req ? h('i', { class: 'req', 'aria-hidden': 'true' }, ' *') : null); }
    function initial(f) {
      if (vals[f.k] !== undefined && vals[f.k] !== '') return vals[f.k];
      if (f.auto && snap[f.auto] !== undefined && snap[f.auto] !== '') return snap[f.auto];
      if (f.t === 'staff') return me().display_name || me().username;
      return f.def !== undefined ? f.def : '';
    }
    function seg(options, cur, cls) {
      var box = h('div', { class: 'seg ' + (cls || '') });
      var state = { value: cur || '' };
      options.forEach(function (o) {
        var b = h('button', { type: 'button', class: o === state.value ? 'on' : '', 'aria-pressed': o === state.value ? 'true' : 'false', onclick: function () {
          state.value = o;                                  // tapping the chosen one again keeps it
          Array.prototype.forEach.call(box.children, function (c) { c.className = c.textContent === state.value ? 'on' : ''; c.setAttribute('aria-pressed', c.textContent === state.value); });
          if (state.onchange) state.onchange(state.value);
        } }, o);
        box.appendChild(b);
      });
      box._state = state;
      return box;
    }
    function starPicker(cur) {
      var box = h('div', { class: 'stars', role: 'radiogroup', 'aria-label': 'Star rating' });
      var state = { value: cur === '' || cur === undefined ? '' : String(cur) };
      function paint() {
        Array.prototype.forEach.call(box.children, function (b, i) {
          var on = state.value !== '' && i < Number(state.value);
          b.className = on ? 'on' : '';
          b.setAttribute('aria-checked', String(state.value) === String(i + 1) ? 'true' : 'false');
        });
      }
      [1, 2, 3, 4, 5].forEach(function (n) {
        box.appendChild(h('button', { type: 'button', role: 'radio', 'aria-label': n + (n === 1 ? ' star' : ' stars'), title: n + ' of 5',
          onclick: function () { state.value = String(n); paint(); if (state.onchange) state.onchange(state.value); } }, '★'));
      });
      box._state = state;
      paint();
      return box;
    }
    function datalist(id, list) {
      var dl = h('datalist', { id: id });
      (list || []).forEach(function (v) { dl.appendChild(h('option', { value: v })); });
      return dl;
    }

    // Date of the record
    var dayIn = h('input', { type: 'date', value: opts.day || today(), max: today() });
    var top = h('div', { class: 'formtop' }, h('label', { class: 'f' }, h('span', null, def.scope === 'day' ? 'Date' : 'Date'), dayIn));
    var floorSel = null;
    if (opts.needFloor) {
      floorSel = h('select', null, h('option', { value: '' }, 'Choose floor…'));
      groups().forEach(function (g) { floorSel.appendChild(h('option', { value: g, selected: g === opts.floor ? 'selected' : null }, g)); });
      top.appendChild(h('label', { class: 'f' }, fieldLabel({ l: 'Floor' }, def.scope !== 'manual'), floorSel));
    }
    wrap.appendChild(top);

    // Manual (not in HIS) patient
    var manualIn = null;
    if (def.scope === 'manual') {
      manualIn = {};
      var mv = opts.manual || {};
      var mbox = h('fieldset', { class: 'manual' }, h('legend', null, 'Patient (not from HIS)'));
      forms().manual.forEach(function (f) {
        var inp = h('input', { type: 'text', value: mv[f.k] || '', autocomplete: 'off' });
        if (f.k === 'contact') inp.setAttribute('inputmode', 'tel');
        manualIn[f.k] = inp;
        mbox.appendChild(h('label', { class: 'f' }, fieldLabel(f, f.req), inp));
      });
      var hint = h('div', { class: 'small muted' }, 'Type a UHID seen before to fill the name and mobile.');
      mbox.appendChild(hint);
      manualIn.uhid.addEventListener('change', function () {
        var u = manualIn.uhid.value.trim().toUpperCase();
        if (!u) return;
        var o = I.indexObjects().filter(function (x) { return String(x.umr_no).toUpperCase() === u; })[0];
        if (o) {
          if (!manualIn.name.value) manualIn.name.value = o.name;
          if (!manualIn.contact.value) manualIn.contact.value = o.mobile;
          hint.textContent = 'Filled from ' + o.admn_no + ' (' + o.name + ').';
        } else hint.textContent = 'UHID not found on this device. Type the details.';
      });
      wrap.appendChild(mbox);
    }

    var grid = h('div', { class: 'formgrid' });
    def.fields.forEach(function (f) {
      if (f.old) return;                                   // no longer asked
      var req = f.req || def.allReq;
      var cur = initial(f);
      var el, field = h('label', { class: 'f' + (f.t === 'area' ? ' wide' : '') });
      if (f.t === 'area') el = h('textarea', { rows: 3 }, String(cur));
      else if (f.t === 'num') el = h('input', { type: 'text', inputmode: 'decimal', value: cur });
      else if (f.t === 'date') el = h('input', { type: 'date', value: cur, max: today() });
      else if (f.t === 'time') el = h('input', { type: 'time', value: cur });
      else if (f.t === 'yn') { el = seg(['YES', 'NO'], String(cur).toUpperCase()); field = h('div', { class: 'f' }); }
      else if (f.t === 'pn') { el = seg(['Positive', 'Negative'], cur, 'pn'); field = h('div', { class: 'f' }); }
      else if (f.t === 'stars') { el = starPicker(cur); field = h('div', { class: 'f' }); }
      else if (f.t === 'nps') {
        el = seg(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], cur === '' ? '' : String(cur), 'nps');
        field = h('div', { class: 'f wide' });
      } else if (f.t === 'sel' || f.t === 'reason') {
        var opts2 = f.opts || (f.pick ? picks[f.pick] || [] : (settings()[f.list] || []).map(function (o) { return typeof o === 'string' ? o : o.text; }));
        el = h('select', null, h('option', { value: '' }, 'Choose…'));
        (f.t === 'reason' ? settings()[f.list] || [] : opts2.map(function (o) { return { text: o }; })).forEach(function (o) {
          el.appendChild(h('option', { value: o.text, selected: o.text === cur ? 'selected' : null }, o.text + (o.avoidable ? '  (avoidable)' : '')));
        });
      } else if (f.t === 'dept') {
        el = h('select', null, h('option', { value: '' }, '—'));
        depts.forEach(function (d) { el.appendChild(h('option', { value: d.name, selected: d.name === cur ? 'selected' : null }, d.name)); });
      } else if (f.t === 'issue') {
        el = h('select', null, h('option', { value: '' }, '—'));
        el._cur = cur;
      } else if (f.t === 'combo' || f.t === 'staff') {
        var id = 'dl-' + def.kind + '-' + f.k;
        el = h('input', { type: 'text', value: cur, list: id, autocomplete: 'off' });
        field.appendChild(datalist(id, f.t === 'combo' ? picks[f.list] : []));
      } else el = h('input', { type: 'text', value: cur });
      inputs[f.k] = { f: f, el: el };
      field.insertBefore(fieldLabel(f, req), field.firstChild);
      field.appendChild(el);
      grid.appendChild(field);
    });
    wrap.appendChild(grid);

    // Issue types follow the chosen department; department suggested from the words of the feedback.
    var deptIn = inputs.department, issueIn = inputs.issue;
    function fillIssues() {
      if (!issueIn) return;
      var d = depts.filter(function (x) { return x.name === deptIn.el.value; })[0];
      var keep = issueIn.el.value || issueIn.el._cur;
      I.clear(issueIn.el).appendChild(h('option', { value: '' }, '—'));
      ((d && d.issues) || []).forEach(function (t) { issueIn.el.appendChild(h('option', { value: t, selected: t === keep ? 'selected' : null }, t)); });
    }
    if (deptIn) {
      deptIn.el.addEventListener('change', function () { deptIn.el._manual = true; fillIssues(); });
      fillIssues();
      var textIn = inputs.feedback || inputs.details;
      if (textIn) textIn.el.addEventListener('input', function () {
        if (deptIn.el._manual || (vals.department && deptIn.el.value)) return;
        var hit = suggestDept(textIn.el.value);
        if (hit && deptIn.el.value !== hit) { deptIn.el.value = hit; fillIssues(); }
      });
    }
    // Stars suggest Positive/Negative: 4-5 Positive, 1-2 Negative, 3 left to the user.
    if (inputs.stars && inputs.sentiment) {
      inputs.stars.el._state.onchange = function (v) {
        var want = Number(v) >= 4 ? 'Positive' : Number(v) <= 2 ? 'Negative' : '';
        if (!want) return;
        Array.prototype.forEach.call(inputs.sentiment.el.children, function (c) { if (c.textContent === want && inputs.sentiment.el._state.value !== want) c.click(); });
      };
    }
    // NPS sets Positive/Negative (7 and above is positive by default)
    if (inputs.nps && inputs.sentiment) {
      var min = Number((settings().nps_rule || {}).positive_min || 7);
      inputs.nps.el._state.onchange = function (v) {
        if (v === '') return;
        var want = Number(v) >= min ? 'Positive' : 'Negative';
        Array.prototype.forEach.call(inputs.sentiment.el.children, function (c) { if (c.textContent === want && inputs.sentiment.el._state.value !== want) c.click(); });
      };
    }

    function read() {
      var data = {};
      Object.keys(inputs).forEach(function (k) {
        var x = inputs[k];
        data[k] = x.el._state ? x.el._state.value : String(x.el.value).trim();
        if ((x.f.req || def.allReq) && data[k] === '') throw x.f.l + ' is required.';
      });
      var out = { data: data, day: dayIn.value || today() };
      if (floorSel) {
        out.floor = floorSel.value;
        if (!out.floor && def.scope !== 'manual') throw 'Choose the floor.';
      }
      if (manualIn) {
        out.manual = {};
        Object.keys(manualIn).forEach(function (k) { out.manual[k] = manualIn[k].value.trim(); });
        if (!out.manual.name) throw 'Patient name is required.';
      }
      return out;
    }
    return { el: wrap, read: read, inputs: inputs };
  }

  function suggestDept(text) {
    var t = ' ' + String(text || '').toLowerCase() + ' ';
    var hit = '';
    (S.boot.depts || []).some(function (d) {
      return String(d.keywords || '').split(',').some(function (k) {
        k = k.trim();
        if (!k) return false;
        var re = new RegExp('(^|[^a-z0-9])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)');
        if (re.test(t)) { hit = d.name; return true; }
        return false;
      });
    });
    return hit;
  }

  /**
   * Open a form in a dialog.
   * o: {kind, patient (card) | null, rec (existing record), floor, prefill, onSaved(d)}
   */
  function openForm(o) {
    var def = formDef(o.kind);
    if (!def) return;
    var rec = o.rec;
    var p = o.patient;
    var needFloor = !p && def.scope !== 'day';
    var form = buildForm({ def: def, values: Object.assign({}, o.prefill || {}, rec ? rec.data : {}), snap: p ? p.snap : (rec && rec.data.snap) || {},
      needFloor: needFloor, floor: o.floor || (rec ? rec.floor : ''), manual: o.manual || (rec ? rec.data.manual : null), day: o.day || (rec ? rec.d : '') });
    var body = h('div', null);
    if (p) body.appendChild(h('div', { class: 'formpt' }, h('b', null, p.name), ' · bed ' + (p.fields.bed.value || '—') + ' · IP ' + p.admn_no));
    var err = h('div');
    if (o.error) err.appendChild(h('div', { class: 'msg err' }, 'Not saved: ' + o.error + ' Your entries are still here.'));
    body.appendChild(err);
    body.appendChild(form.el);
    var m = I.modal((rec ? 'Change ' : '') + def.label, body, [
      { label: 'Cancel' },
      { label: rec ? 'Save changes' : 'Save', primary: true, onClick: function () {
        var v;
        try { v = form.read(); } catch (msg) { I.clear(err).appendChild(h('div', { class: 'msg err' }, String(msg))); return false; }
        // Saving runs in the background: the form closes at once and the record shows as "Saving…".
        var card = p ? S.patients[p.admn_no] : null, pending = null;
        if (card) {
          pending = { id: 'saving-' + Date.now(), k: def.kind, d: v.day, ts: Date.now(), u: me().display_name || me().username, s: 'saving',
            st: v.data.sentiment || '', dep: v.data.department || '', data: v.data, saving: true };
          card.acts = (card.acts || []).filter(function (a) { return !rec || a.id !== rec.id; }).concat([pending]);
          if (o.onSaved) o.onSaved(null);
        }
        I.toast('Saving ' + def.label + '…');
        var body = { kind: def.kind, act_id: rec ? rec.id : '', admn_no: p ? p.admn_no : '', day: v.day, floor: v.floor, data: v.data, manual: v.manual };
        // New records also save without a network (version 5.3): they wait on the device and go when it returns.
        var sending = rec ? I.Api.call('saveActivity', body) : I.saveOrQueue('saveActivity', body, def.label + (p ? ' · ' + p.name : ''));
        if (!rec) {
          var uk = 'formuse.' + (S.profile ? S.profile.user.user_id : ''), use = I.Store.get(uk, {});
          use[def.kind] = (use[def.kind] || 0) + 1;
          I.Store.set(uk, use);
        }
        sending.then(function (d) {
          if (d.queued) { I.toast('No network: ' + def.label + ' saved on this device. It is sent when the network is back.'); return; }
          if (d.picks) S.boot.settings.pick_lists = d.picks;
          if (d.patient) { S.patients[d.patient.admn_no] = d.patient; }
          I.toast(d.complaint ? Views._cmpSentText(d.complaint) : rec ? 'Changes saved' : 'Saved');
          if (o.onSaved) o.onSaved(d);
          // Night OPD ending in LAMA: open a LAMA case with the same patient data.
          if (!rec && def.kind === 'night_opd' && v.data.disposition === 'LAMA' && I.can('dama_dor_lama')) {
            setTimeout(function () {
              openForm({ kind: 'lama', manual: v.manual, onSaved: o.onSaved, prefill: { admission_date: v.data.visit_date, lama_date: v.data.visit_date,
                admitting_dr: v.data.informed_dr, diagnosis: v.data.diagnosis, area: 'EMR' } });
              I.toast('Night OPD saved. Now fill the LAMA case.');
            }, 150);
          }
        }).catch(function (e) {
          if (card && pending) {
            card.acts = card.acts.filter(function (a) { return a.id !== pending.id; });
            if (rec) card.acts.push(rec);
            if (o.onSaved) o.onSaved(null);
          }
          I.toast(def.label + ' not saved: ' + I.errText(e), true);
          openForm(Object.assign({}, o, { prefill: v.data, manual: v.manual, floor: v.floor, day: v.day, error: I.errText(e),
            rec: rec ? Object.assign({}, rec, { data: Object.assign({}, rec.data, v.data, { manual: v.manual || rec.data.manual }) }) : null }));
        });
        return true;
      } }
    ]);
    m.box.classList.add('wide');
    // Phones: no keyboard popping up on open. Larger screens: start at the first field, not the date.
    setTimeout(function () {
      if (window.innerWidth < 720) { if (document.activeElement) document.activeElement.blur(); return; }
      var first = m.box.querySelector('.formgrid input, .formgrid select, .formgrid textarea, fieldset.manual input');
      if (first) first.focus();
    }, 60);
  }

  /**
   * 5.4: Remove = pick a reason (one tap), the record goes at once, and "Removed · Undo" stays 5 seconds.
   * The server is told only when the 5 seconds are over, so Undo needs no second call.
   */
  function removeRecord(rec, onDone) {
    var err = h('div');
    var other = h('input', { type: 'text', placeholder: 'Other reason' });
    var m;
    function go(reason) {
      if (!reason) { I.clear(err).appendChild(h('div', { class: 'msg err' }, 'Give a reason.')); return false; }
      if (m) m.close();
      var hide = document.querySelectorAll('[data-act="' + rec.id + '"]');
      Array.prototype.forEach.call(hide, function (el) { el.style.display = 'none'; });
      I.undoToast(label(rec.k) + ' removed.', function () {
        Array.prototype.forEach.call(hide, function (el) { el.style.display = ''; });
        I.toast('Kept');
      }, function () {
        I.Api.call('voidActivity', { act_id: rec.id, reason: reason }).then(function (d) {
          if (d.patient) S.patients[d.patient.admn_no] = d.patient;
          if (onDone) onDone(d);
        }).catch(function (e) {
          Array.prototype.forEach.call(hide, function (el) { el.style.display = ''; });
          I.toast('Not removed: ' + I.errText(e), true);
        });
      });
      return true;
    }
    var chips = h('div', { class: 'chips' });
    ['Entered twice', 'Wrong patient', 'Entered by mistake'].forEach(function (r) {
      chips.appendChild(h('button', { type: 'button', class: 'chip', onclick: function () { go(r); } }, r));
    });
    m = I.modal('Remove ' + label(rec.k) + '?', h('div', null, h('p', { class: 'small muted' }, 'Tap the reason. The record stays in the audit trail as removed; you can still Undo for 5 seconds.'),
      err, chips, h('label', { class: 'f' }, h('span', null, 'Other reason'), other)), [
      { label: 'Cancel' },
      { label: 'Remove', danger: true, onClick: function () { return go(other.value.trim()); } }
    ]);
  }

  /** Record details as a definition list (for a tap on a record). */
  function showRecord(rec, onChange, patient) {
    var def = rec.k === 'tablet' ? null : formDef(rec.k);
    var dl = h('dl', { class: 'recdl' });
    function row(k, v) { if (v === '' || v === undefined || v === null) return; dl.appendChild(h('dt', null, k)); dl.appendChild(h('dd', { class: 'preline' }, String(v))); }
    row('Date', fmtDay(rec.d));
    row('By', rec.u);
    if (rec.floor) row('Floor', rec.floor);
    if (rec.data && rec.data.manual) { row('Patient', rec.data.manual.name); row('UHID', rec.data.manual.uhid); row('Age/ Sex', rec.data.manual.age_sex); row('Contact', rec.data.manual.contact); }
    var round = rec.data && rec.data.round;
    if (rec.data && rec.data.snap && rec.admn) {
      var sn = rec.data.snap;
      row('Patient', (rec.name || sn.name || '') + ' · IP ' + rec.admn + (rec.umr || sn.umr_no ? ' · UMR ' + (rec.umr || sn.umr_no) : ''));
      row('Bed / unit', [sn.bed, sn.unit].filter(String).join(' · '));
      if (sn.consultant) row('Consultant', sn.consultant);
    }
    if (round) {
      var svc = (S.boot.round && S.boot.round.services) || [];
      var sv = h('div', { class: 'svcview' });
      svc.forEach(function (x) {
        var ok = rec.data.services[x.k] === 'ok';
        sv.appendChild(h('span', { class: 'svcpill ' + (ok ? 'ok' : 'bad') }, I.icon(ok ? 'check' : 'x', 14), x.l));
      });
      dl.appendChild(h('dt', null, 'Services')); dl.appendChild(h('dd', null, sv));
      row('Bill explained', rec.data.bill);
      row('Remarks', rec.data.remarks);
      row('Positive/Negative', rec.st);
      row('Department', rec.dep);
      row('Signed by', rec.data.signer + ' (' + rec.data.relation + ')');
      var sigBox = h('div', { class: 'sigview' }, h('span', { class: 'muted small' }, 'Loading signature…'));
      dl.appendChild(h('dt', null, 'Signature')); dl.appendChild(h('dd', null, sigBox));
      I.Api.call('roundSigs', { ids: [rec.data.sig] }).then(function (d) {
        I.clear(sigBox);
        var b = d.sigs[rec.data.sig];
        sigBox.appendChild(b ? h('img', { src: 'data:image/png;base64,' + b, alt: 'Signature of ' + rec.data.signer, width: 240, height: 80 }) : h('span', { class: 'muted small' }, 'Signature picture not found.'));
      }).catch(function () { I.clear(sigBox).appendChild(h('span', { class: 'muted small' }, 'Signature not loaded (no connection).')); });
    } else if (def) def.fields.forEach(function (f) { if (f.old && f.k === 'department' && rec.dep) { row(f.l, rec.dep); return; } row(f.l, f.t === 'stars' && rec.data[f.k] !== '' ? starText(rec.data[f.k]) : rec.data[f.k]); });
    if (rec.data && rec.data.resolved) row('Resolved', rec.data.resolved + (rec.data.resolved_remark ? ': ' + rec.data.resolved_remark : '') + (rec.data.resolved_by ? ' · ' + rec.data.resolved_by + ' ' + I.fmtDT(rec.data.resolved_ts) : ''));
    if (rec.k === 'tablet' && rec.data.src === 'app') {
      // 5.7: form filled in the app: NPS, every answer with the question text of the form, comments, signature (Admin only)
      var tf = settings().tablet_form || { questions: [] };
      row('NPS', rec.data.nps + ' · ' + (rec.st === 'Positive' ? 'Promoter' : rec.st === 'Neutral' ? 'Passive' : 'Detractor'));
      var com = rec.data.comments || {};
      tf.questions.forEach(function (q) {
        var v = (rec.data.ratings || {})[q.key];
        if (v === undefined && !com[q.key]) return;
        row(q.en, (v === undefined ? 'not answered' : v + ' / 10') + (com[q.key] ? '\n“' + com[q.key] + '”' : ''));
      });
      Object.keys(rec.data.ratings || {}).forEach(function (k) {
        if (!tf.questions.some(function (q) { return q.key === k; })) row(k, rec.data.ratings[k] + ' / 10');
      });
      row('Suggestions', rec.data.feedback);
      var tAdmn = rec.admn || (patient && patient.admn_no);
      if (I.can('manage_users') && tAdmn) {
        var tSig = h('div', { class: 'sigview' }, h('button', { class: 'btn small', onclick: function () {
          I.clear(tSig).appendChild(h('span', { class: 'muted small' }, 'Loading signature…'));
          I.Api.call('tabletSig', { key: tAdmn + '|' + rec.ts }).then(function (d) {
            I.clear(tSig).appendChild(d.sig ? h('img', { src: 'data:image/png;base64,' + d.sig, alt: 'Signature', width: 240, height: 80 }) : h('span', { class: 'muted small' }, 'Signature picture not found.'));
          }).catch(function (e) { I.clear(tSig).appendChild(h('span', { class: 'muted small' }, I.errText(e))); });
        } }, 'Show signature'));
        dl.appendChild(h('dt', null, 'Signature')); dl.appendChild(h('dd', null, tSig));
      }
    } else if (rec.k === 'tablet') {
      row('Score', rec.data.score);
      row('Feedback', rec.data.feedback);
      var labels = { diet: 'Dietitian / Food', radiology: 'Radiology / Lab', coordination: 'Floor Manager coordination', rights: 'Rights explained',
        overall: 'Overall satisfaction', recommend: 'Would recommend', security: 'Security / Attendant', icu_ot: 'ICU / OT', cleanliness: 'Cleanliness / Linen',
        pharmacy: 'Pharmacy', admission: 'Admission process', doctor: 'In-house doctor', nursing: 'Nursing care', discharge_tpa: 'Discharge / TPA', diet2: 'Dietician / Food (2)' };
      Object.keys(rec.data.ratings || {}).forEach(function (k) { row(labels[k] || k, rec.data.ratings[k] || 'not rated'); });
    }
    if (rec.ub) row('Last changed by', rec.ub + ' · ' + I.fmtDT(rec.ua));
    var cmp = rec.data && rec.data.cmp;
    if (cmp) row('Complaint', cmp + ' · ' + ({ closed: 'Closed', action: 'Action given by HOD' }[rec.data.cs] || 'With HOD'));
    var acts = [{ label: 'Close' }];
    if (cmp && (I.can('raise_complaints') || I.can('close_complaints'))) acts.unshift({ label: 'Complaints board', onClick: function () { I.go('complaints'); return true; } });
    var canSend = !cmp && rec.st === 'Negative' && ['active_feedback', 'discharge_call', 'google_review', 'tablet'].indexOf(rec.k) >= 0 &&
      I.can('raise_complaints') && !(patient && patient.fromHistory) && (rec.k !== 'tablet' || patient);
    if (canSend) acts.push({ label: 'Send to HOD', primary: true, onClick: function () { Views._sendToHod(rec, patient, onChange); return true; } });
    var editable = def && rec.k !== 'discharge_call' && rec.k !== 'complaint' && !cmp && canChange(rec) && !(patient && patient.fromHistory);
    if (editable) {
      acts.unshift({ label: 'Remove', danger: true, onClick: function () { removeRecord(rec, onChange); return true; } });
    }
    if ((editable && !round) || (def && waitsDetails(rec) && I.can('dama_dor_lama') && !(patient && patient.fromHistory))) {
      acts.push({ label: waitsDetails(rec) ? 'Add details' : 'Change', primary: true, onClick: function () { openForm({ kind: rec.k, rec: rec, patient: patient, onSaved: onChange }); return true; } });
    }
    // Version 5.3: ICC marks feedback resolved later (no new signature).
    var resPerm = rec.k === 'google_review' ? 'google_reviews' : rec.k === 'discharge_call' ? 'discharge_calls' : 'active_feedback';
    if (['active_feedback', 'google_review', 'discharge_call'].indexOf(rec.k) >= 0 && (I.can(resPerm) || I.can('close_complaints')) && !(patient && patient.fromHistory)) {
      acts.splice(acts.length - (canSend ? 1 : 0), 0, { label: rec.data && rec.data.resolved ? 'Change resolved' : 'Resolved?', onClick: function () { resolveDialog(rec, onChange); return true; } });
    }
    I.modal(label(rec.k), dl, acts);
  }

  function resolveDialog(rec, onChange) {
    var val = rec.data.resolved || '';
    var seg = h('div', { class: 'seg big', role: 'group', 'aria-label': 'Resolved' });
    function draw() {
      I.clear(seg);
      ['Yes', 'No'].forEach(function (x) { seg.appendChild(h('button', { type: 'button', class: val === x ? 'on' : '', onclick: function () { val = x; draw(); } }, x)); });
    }
    draw();
    var remark = h('textarea', { rows: 3, value: rec.data.resolved_remark || '', placeholder: 'What was done' });
    var err = h('div');
    I.modal('Resolved?', h('div', null, h('p', { class: 'small muted' }, summary(rec.k, rec.data) || label(rec.k)), err, seg,
      h('label', { class: 'f' }, h('span', null, 'Remarks'), remark)), [
      { label: 'Cancel' },
      { label: 'Save', primary: true, onClick: function () {
        if (!val) { I.clear(err).appendChild(h('div', { class: 'msg err' }, 'Choose Yes or No.')); return false; }
        return I.Api.call('resolveFeedback', { act_id: rec.id, resolved: val, remark: remark.value.trim() }).then(function (d) {
          rec.data = d.activity.data;
          S.patients = {};
          I.toast('Saved');
          if (onChange) onChange(d);
          return true;
        }).catch(function (e) { I.clear(err).appendChild(h('div', { class: 'msg err' }, I.errText(e))); return false; });
      } }
    ]);
  }

  function liveDama(p) {
    return (p.acts || []).filter(function (a) { return a.k === 'dama_dor' && a.data && a.data.outcome !== 'Counselled and stayed'; })[0] || null;
  }

  /** 5.7.1: kinds this user can add from ICC Records. */
  Views._addKinds = function () {
    return ((S.boot.forms && S.boot.forms.forms) || []).filter(function (d) { return !d.retired && I.can(d.perm); });
  };

  /** 5.7.1: add a record from ICC Records: choose the patient (in-house or discharged), then the same form as on the card. */
  Views._addRecord = function (kind, onDone) {
    var def = formDef(kind);
    if (!def) return;
    if (def.scope !== 'patient' && def.scope !== 'either') { openForm({ kind: kind, onSaved: onDone }); return; }
    var isCall = kind === 'discharge_call';
    var q = h('input', { type: 'search', placeholder: 'Search name, bed, IP No', 'aria-label': 'Search patient' });
    var ul = h('ul', { class: 'reclist' }), err = h('div');
    var m;
    function pick(o) {
      I.clear(err).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Opening…'));
      I.Api.call('getPatient', { admn_no: o.admn_no }).then(function (p) {
        S.patients[p.admn_no] = p;
        m.close();
        if (isCall) { callDialog(p.admn_no, p, onDone); return; }
        var rec = kind === 'dama_dor' ? liveDama(p) : null;
        if (rec && !waitsDetails(rec)) { showRecord(rec, onDone, p); return; }
        openForm({ kind: kind, patient: p, rec: rec, onSaved: function (d) { if (d && onDone) onDone(d); } });
      }).catch(function (e) { I.clear(err).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }
    function draw() {
      var words = q.value.trim().toLowerCase().split(/\s+/).filter(String);
      var dt = function (o) { return /^(DAMA|DOR)$/i.test(o.dtype || ''); };
      var list = I.indexObjects().filter(function (o) {
        if (isCall && o.status === 'IN') return false;
        return words.every(function (w) { return o._s.indexOf(w) >= 0; });
      }).sort(function (a, b) {
        if (kind === 'dama_dor' && dt(a) !== dt(b)) return dt(a) ? -1 : 1;
        var da = a.status === 'IN' ? 0 : a.dis_dt, db = b.status === 'IN' ? 0 : b.dis_dt;
        if (!da !== !db) return (!da ? -1 : 1);
        if (da !== db) return db - da;
        return String(a.bed).localeCompare(String(b.bed), undefined, { numeric: true });
      }).slice(0, 40);
      I.clear(ul);
      if (!list.length) ul.appendChild(h('li', { class: 'muted' }, 'No patient found.'));
      list.forEach(function (o) {
        ul.appendChild(h('li', { tabindex: 0, onclick: function () { pick(o); }, onkeydown: function (e) { if (e.key === 'Enter') pick(o); } },
          h('div', { class: 'recmain' }, h('span', { class: 'bed' }, o.bed || '—'), h('span', { class: 'rectext' }, o.name, h('span', { class: 'small muted' }, ' · ' + o.admn_no)),
            h('span', { class: 'badge ' + (o.status === 'IN' ? 'ok' : dt(o) ? 'bad' : 'grey') }, o.status === 'IN' ? 'In-house' : (o.dtype || 'Discharged') + ' ' + I.fmtD(o.dis_dt)))));
      });
    }
    var t = null;
    q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(draw, 120); });
    draw();
    var btns = [{ label: 'Cancel' }];
    if (def.scope === 'either') btns.push({ label: 'No patient (on floor)', onClick: function () { openForm({ kind: kind, onSaved: onDone }); return true; } });
    m = I.modal('Add ' + label(kind), h('div', null, h('div', { class: 'searchbox' }, I.icon('search', 16), q), err, h('div', { class: 'pickscroll' }, ul)), btns);
  };

  Views._showRecord = showRecord;
  Views._openForm = openForm;
  Views._summary = summary;
  Views._stBadge = stBadge;
  Views._label = label;

  /* ================= PATIENT CARD SECTIONS ================= */

  /** Drawn by the patient card (views-main.js). */
  Views._sections = function (p, onChange) {
    var card = h('div', { class: 'card' }, h('h2', null, 'ICC records'));
    var hist = !!p.fromHistory;
    var acts = (p.acts || []).slice().sort(function (a, b) { return b.ts - a.ts; });
    // Add buttons for the forms this user may fill for this patient.
    var add = h('div', { class: 'addbar' });
    var today0 = today();
    if (p.status === 'IN' && !hist && I.can('active_feedback') && Views._roundDialog) {
      var doneToday = (p.acts || []).some(function (a) { return a.k === 'active_feedback' && a.d === today0 && a.data && a.data.round; });
      add.appendChild(h('button', { class: 'chip add', disabled: doneToday ? 'disabled' : null, title: doneToday ? 'Taken today' : null, onclick: function () {
        Views._roundDialog({ admn: p.admn_no, umr: p.umr_no, name: p.name, bed: p.fields.bed.value, unit: p.fields.unit.value }, today0, function () {
          delete S.patients[p.admn_no];
          if (I.route().page === 'patient') Views.patient(I.clear(document.getElementById('main')), p.admn_no);
          window.App.dataChanged();
        });
      } }, I.icon('pen', 14), doneToday ? 'Floor round done today' : 'Floor round'));
    }
    // 5.7: Discharge Feedback (Tablet): the patient fills the form on the tablet (full screen).
    if (!hist && I.can('active_feedback')) {
      add.appendChild(h('button', { class: 'chip add', onclick: function () { I.go('tabletform/' + encodeURIComponent(p.admn_no)); } }, I.icon('feedback', 14), 'Discharge Feedback (Tablet)'));
    }
    SECTION_ORDER.forEach(function (k) {
      if (k === 'tablet') return;
      if (k === 'discharge_call') {
        if (p.status === 'DISCHARGED' && I.can('discharge_calls') && !hist) add.appendChild(h('button', { class: 'chip add', onclick: function () { callDialog(p.admn_no, p, onChange); } }, I.icon('phone', 14), 'Discharge Feedback Call'));
        return;
      }
      var def = formDef(k);
      if (!def || !I.can(def.perm) || hist || def.retired) return;
      // 5.7.1: DAMA/DOR also after the discharge; the record made from HIS is opened, not doubled.
      var damaRec = k === 'dama_dor' ? liveDama(p) : null;
      if (damaRec && !waitsDetails(damaRec)) return;
      add.appendChild(h('button', { class: 'chip add', 'data-kind': k, onclick: function () { openForm({ kind: k, patient: p, rec: damaRec, onSaved: onChange }); } },
        damaRec ? 'Add ' + damaRec.data.type + ' details' : '+ ' + def.label));
    });
    // 5.4: the 3 records this person adds most come first, as bigger buttons.
    var use = I.Store.get('formuse.' + (S.profile ? S.profile.user.user_id : ''), {});
    var kinds = Array.prototype.slice.call(add.querySelectorAll('[data-kind]'));
    kinds.sort(function (a, b) { return (use[b.getAttribute('data-kind')] || 0) - (use[a.getAttribute('data-kind')] || 0); });
    kinds.forEach(function (b, i) {
      if (i < 3 && use[b.getAttribute('data-kind')]) b.classList.add('top');
      add.appendChild(b);
    });
    if (add.children.length) card.appendChild(add);
    if (!acts.length) card.appendChild(h('p', { class: 'muted small' }, hist ? 'No ICC records.' : 'No ICC records yet. Use the buttons above to add one.'));
    var byKind = {};
    acts.forEach(function (a) { (byKind[a.k] = byKind[a.k] || []).push(a); });
    SECTION_ORDER.forEach(function (k) {
      if (!byKind[k]) return;
      var ul = h('ul', { class: 'reclist' });
      byKind[k].forEach(function (a) {
        ul.appendChild(h('li', { 'data-act': a.id, onclick: function () { if (!a.saving) showRecord(a, onChange, p); }, tabindex: 0, class: a.saving ? 'saving' : null },
          h('div', { class: 'recmain' }, h('span', { class: 'rectext' }, summary(k, a.data || {}) || label(k)), stBadge(a)),
          h('div', { class: 'small muted' }, fmtDay(a.d) + ' · ' + a.u + (a.dep ? ' · ' + a.dep : ''))));
      });
      card.appendChild(h('div', { class: 'recsec' }, h('h3', null, label(k), h('span', { class: 'count' }, byKind[k].length)), ul));
    });
    return card;
  };

  /** Room Upgradation from a transfer line of the timeline: "628 (WARD A) → 427 (WARD B)". */
  Views._upgradeFromHop = function (p, text, onChange) {
    var m = String(text).match(/^(\S+) \((.*?)\) → (\S+) \((.*?)\)/);
    if (!m) return null;
    if (!I.can('room_upgrade') || p.status !== 'IN' || p.fromHistory) return null;
    var cats = (settings().pick_lists || {}).room_categories || [];
    function cat(ward) {
      var w = ward.toLowerCase().replace(/[^a-z]/g, '');
      var best = '';
      cats.forEach(function (c) { var k = c.toLowerCase().replace(/[^a-z]/g, ''); if (k && w.indexOf(k) >= 0 && k.length > best.length) best = c; });
      return best;
    }
    return h('button', { class: 'linkbtn small', onclick: function (e) {
      e.stopPropagation();
      openForm({ kind: 'room_upgrade', patient: p, onSaved: onChange,
        prefill: { actual_room: m[1], actual_category: cat(m[2]), upgraded_room: m[3], upgraded_category: cat(m[4]) } });
    } }, 'Room upgradation for this move');
  };

  /* ================= DISCHARGE CALLS ================= */

  function callDialog(admn, patient, onDone) {
    var def = formDef('discharge_call');
    var body = h('div', null, h('span', { class: 'spin' }));
    var form = null, err = h('div'), altUsed = { v: false };
    var m = I.modal('Discharge Feedback Call', body, [
      { label: 'Cancel' },
      { label: 'Save result', primary: true, onClick: function () {
        if (!form) return false;
        var v;
        try { v = form.read(); } catch (msg) { I.clear(err).appendChild(h('div', { class: 'msg err' }, String(msg))); return false; }
        v.data.alt = altUsed.v;
        if (v.data.called_by) I.Store.set('callby', v.data.called_by);
        I.toast('Saving the call…');
        I.Api.call('callAction', { admn_no: admn, op: 'result', data: v.data }).then(function (d) {
          if (d.patient) S.patients[admn] = d.patient;
          I.toast(d.call.status === 'open' ? 'Saved. Will come back tomorrow (try ' + d.call.attempts + ').' : 'Call saved');
          if (onDone) onDone(d);
        }).catch(function (e) { I.toast('Call not saved: ' + I.errText(e) + '. Open the call again.', true); });
        return true;
      } }
    ]);
    m.box.classList.add('wide');
    var load = patient && patient.snap ? Promise.resolve(patient) : I.Api.call('getPatient', { admn_no: admn });
    load.then(function (p) {
      S.patients[admn] = p;
      I.clear(body);
      var tel = String(p.mobile || '').replace(/[^\d+]/g, '');
      var alt = String(p.alt_contact || '');
      var altTel = (alt.match(/\+?\d[\d\s-]{8,}\d/) || [''])[0].replace(/[^\d+]/g, '');
      body.appendChild(h('div', { class: 'callhead' },
        h('div', null, h('b', null, p.name), h('div', { class: 'small muted' }, 'IP ' + p.admn_no + ' · discharged ' + p.dis_dt_f +
          (p.fields.discharge_type.value ? ' · ' + p.fields.discharge_type.value : '') + ' · ' + (p.fields.consultant.value || ''))),
        h('div', { class: 'callbtns' },
          tel.length >= 10 ? h('a', { class: 'btn primary', href: 'tel:' + tel }, I.icon('phone', 16), 'Call ' + p.mobile) : h('span', { class: 'muted small' }, 'No mobile in HIS'),
          altTel.length >= 10 ? h('a', { class: 'btn', href: 'tel:' + altTel, onclick: function () { altUsed.v = true; } }, I.icon('phone', 16), 'Alternate') : null),
        alt ? h('div', { class: 'small muted' }, 'Alternate contact: ' + alt) : null));
      body.appendChild(err);
      // 5.8: "Call done by" from the Admin's list; the last name used on this device is chosen.
      var names = settings().call_staff || [], last = I.Store.get('callby', '');
      def = Object.assign({}, def, { fields: def.fields.map(function (f) { return f.k === 'called_by' ? Object.assign({}, f, { req: names.length > 0 }) : f; }) });
      form = buildForm({ def: def, snap: p.snap, values: { called_by: names.indexOf(last) >= 0 ? last : '' } });
      if (!names.length) body.appendChild(h('div', { class: 'msg small' }, 'The Admin has not added the names for "Call done by" yet (Admin → Settings → Lists).'));
      form.el.querySelector('.formtop').style.display = 'none';
      body.appendChild(form.el);
    }).catch(function (e) { I.clear(body).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
  }

  /* 5.8: every patient discharged in the chosen days with the state of the call. No duty, no "take". */
  var CALL_ST = { pending: ['Call pending', 'warn'], retry: ['Not reached, try again', 'warn'], done: ['Call done', 'ok'], failed: ['Not reached (closed)', 'grey'] };

  Views.calls = function (main) {
    var sub = h('div', { class: 'sub' }, 'Loading…');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Discharge Feedback Calls'), sub)));
    var due = shiftDay(today(), -Number(settings().call_after_days === undefined ? 2 : settings().call_after_days));
    var from = h('input', { type: 'date', value: due, max: today(), 'aria-label': 'Discharged from' });
    var to = h('input', { type: 'date', value: due, max: today(), 'aria-label': 'Discharged to' });
    var quick = h('div', { class: 'chips quick' }), older = h('div'), kpis = h('div', { class: 'fbkpis callkpis' });
    var q = h('input', { type: 'search', placeholder: 'Search name, mobile, IP No, bed', 'aria-label': 'Search calls' });
    var list = h('div'), st = '', data = null;
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'toolbar wrap' }, h('label', { class: 'f inline' }, h('span', null, 'Discharged from'), from),
      h('label', { class: 'f inline' }, h('span', null, 'To'), to)), quick, older, kpis, h('div', { class: 'searchbox' }, I.icon('search', 16), q), list));
    function set(a, b, state) { from.value = a; to.value = b; st = state || ''; load(); }
    function drawQuick() {
      I.clear(quick);
      [['Calls of today (discharged ' + fmtDay(due).slice(0, 5) + ')', due, due], ['Yesterday\'s calls', shiftDay(due, -1), shiftDay(due, -1)], ['Last 7 days', shiftDay(due, -6), due],
        ['Discharged today', today(), today()]].forEach(function (x) {
        quick.appendChild(h('button', { class: 'chip' + (from.value === x[1] && to.value === x[2] ? ' on' : ''), onclick: function () { set(x[1], x[2]); } }, x[0]));
      });
    }
    function load() {
      if (from.value > to.value) { var x = from.value; from.value = to.value; to.value = x; }
      drawQuick();
      var a = from.value, b = to.value;
      I.clear(list).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…'));
      return I.swr('callList', { from: a, to: b }, function (d) { if (I.route().page === 'calls' || callsOnlyUser()) { if (from.value === a && to.value === b) { data = d; draw(); } } })
        .catch(function (e) { I.clear(list).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }
    function reload() { I.swrClear(); load(); }
    function draw() {
      var c = data.count;
      sub.textContent = 'Discharged ' + fmtDay(data.from) + (data.to !== data.from ? ' to ' + fmtDay(data.to) : '') + ' · ' + c.done + ' of ' + c.total + ' calls done · ' + c.pending + ' pending';
      I.clear(older);
      if (data.older.pending && data.from > data.older.to) older.appendChild(h('button', { class: 'msg warn callolder', onclick: function () { set(data.older.from, data.older.to, 'pending'); } },
        I.icon('alert', 16), h('span', null, data.older.pending + ' call' + (data.older.pending > 1 ? 's' : '') + ' still pending from earlier days (discharged ' +
          fmtDay(data.older.from).slice(0, 5) + ' to ' + fmtDay(data.older.to).slice(0, 5) + '). Show them.')));
      I.clear(kpis);
      [['', c.total, 'All patients', ''], ['pending', c.pending, 'Call pending', c.pending ? ' bad' : ''], ['done', c.done, 'Call done', c.done ? ' good' : ''], ['failed', c.failed, 'Not reached', '']].forEach(function (k) {
        kpis.appendChild(h('button', { class: 'fbk' + k[3] + (st === k[0] ? ' on' : ''), 'aria-pressed': st === k[0] ? 'true' : 'false', onclick: function () { st = k[0]; draw(); } }, h('b', null, String(k[1])), h('span', null, k[2])));
      });
      drawList();
    }
    function drawList() {
      if (!data) return;
      I.clear(list);
      var w = q.value.trim().toLowerCase();
      var rows = data.rows.filter(function (x) {
        var open = x.status === 'pending' || x.status === 'retry';
        if (st && !(st === 'pending' ? open : x.status === st)) return false;
        return !w || (x.name + ' ' + x.mobile + ' ' + x.admn + ' ' + x.umr + ' ' + x.bed).toLowerCase().indexOf(w) >= 0;
      }).sort(function (a, b) {
        var oa = a.status === 'pending' || a.status === 'retry' ? 0 : 1, ob = b.status === 'pending' || b.status === 'retry' ? 0 : 1;
        return oa - ob || a.dis - b.dis;
      });
      if (!rows.length) { list.appendChild(h('p', { class: 'muted' }, data.rows.length ? 'Nothing here.' : 'No discharges on these days.')); return; }
      var ul = h('ul', { class: 'list calllist' });
      rows.forEach(function (x) { ul.appendChild(callRow(x, reload)); });
      list.appendChild(ul);
    }
    from.addEventListener('change', function () { if (from.value) { if (to.value < from.value) to.value = from.value; load(); } });
    to.addEventListener('change', function () { if (to.value) load(); });
    q.addEventListener('input', drawList);
    load();
  };

  function callsOnlyUser() { return !!(window.App && window.App.callsOnly && window.App.callsOnly()); }
  function shiftDay(d, n) { return new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }

  function callRow(x, reload) {
    var tel = String(x.mobile || '').replace(/[^\d+]/g, '');
    var open = x.status === 'pending' || x.status === 'retry';
    var s = CALL_ST[x.status];
    var go = function () { if (open) callDialog(x.admn, null, reload); else if (!callsOnlyUser()) I.go('patient/' + encodeURIComponent(x.admn)); };
    var phone = tel.replace(/\D/g, '').length >= 10
      ? h('a', { class: 'btn small callno', href: 'tel:' + tel, onclick: function (e) { e.stopPropagation(); } }, I.icon('phone', 14), x.mobile)
      : h('span', { class: 'badge grey' }, 'No mobile in HIS');
    return h('li', { tabindex: 0, onclick: go, onkeydown: function (e) { if (e.key === 'Enter' && e.target === e.currentTarget) go(); } }, h('div', { class: 'pt-row' }, h('span', { class: 'bed' }, x.bed || '—'),
      h('div', null, h('div', { class: 'nm' }, x.name),
        h('div', { class: 'small' }, h('b', null, 'Discharged ' + I.fmtDT(x.dis)), h('span', { class: 'muted' }, (x.dtype && x.dtype !== 'Discharge' ? ' · ' + x.dtype : '') + ' · IP ' + x.admn)),
        h('div', { class: 'badges' }, h('span', { class: 'badge ' + s[1] }, s[0]),
          x.attempts && open ? h('span', { class: 'small muted' }, 'Tried ' + x.attempts + '× · ' + x.lastOutcome) : null,
          x.sentiment ? h('span', { class: 'badge ' + (x.sentiment === 'Positive' ? 'ok' : 'bad') }, x.sentiment + (x.nps !== '' && x.nps !== undefined ? ' · NPS ' + x.nps : '')) : null,
          !open && x.doneBy ? h('span', { class: 'small muted' }, 'by ' + x.doneBy + (x.doneTs ? ' · ' + I.fmtDT(x.doneTs) : '')) : null)),
      h('div', { class: 'rowbtns' }, phone, open ? h('button', { class: 'btn small primary', onclick: function (e) { e.stopPropagation(); go(); } }, 'Result') : null)));
  }

  /* ================= GENERAL AREA ================= */

  Views.greviews = function (main) {
    Views.general(main, 'google_review', { only: true, title: 'Google reviews', sub: 'Reviews with the patient\'s UMR No, IP No, consultant and bed.' });
  };

  Views.general = function (main, arg, opts) {
    opts = opts || {};
    var kinds = (opts.only ? [arg] : GENERAL_KINDS).filter(function (k) { var d = formDef(k); return d && I.can(d.perm); });
    var kind = kinds.indexOf(arg) >= 0 ? arg : (sessionStorage.getItem('icc.genk') && kinds.indexOf(sessionStorage.getItem('icc.genk')) >= 0 ? sessionStorage.getItem('icc.genk') : kinds[0]);
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, opts.title || 'Training & activities'),
      h('div', { class: 'sub' }, opts.sub || 'Training, special activities, daily counts and success-story leads. Older Night OPD and LAMA records are here too.'))));
    if (!kinds.length) { main.appendChild(h('div', { class: 'msg' }, 'You have no ticks for these records.')); return; }
    if (!opts.only) {
      var tabs = h('div', { class: 'tabs scroll' });
      kinds.forEach(function (k) {
        tabs.appendChild(h('button', { class: k === kind ? 'on' : '', onclick: function () { sessionStorage.setItem('icc.genk', k); I.go('general/' + k); } }, label(k)));
      });
      main.appendChild(tabs);
    }
    var def = formDef(kind);
    var from = h('input', { type: 'date', value: today(), max: today() });
    var to = h('input', { type: 'date', value: today(), max: today() });
    var listBox = h('div');
    var addBtn = def.retired
      ? h('span', { class: 'small' }, 'New ' + def.label + ' records are entered in ', I.can('er_register') ? h('a', { href: '#/er' }, 'Emergency (ER)') : 'Emergency (ER)', '. Older records are below.')
      : h('button', { class: 'btn primary', onclick: function () { openForm({ kind: kind, onSaved: load }); } }, '+ Add ' + def.label);
    main.appendChild(h('div', { class: 'card' },
      h('div', { class: 'toolbar' }, addBtn, h('span', { class: 'spacer' }),
        h('label', { class: 'f inline' }, h('span', null, 'From'), from), h('label', { class: 'f inline' }, h('span', null, 'To'), to)),
      listBox));
    from.addEventListener('change', load); to.addEventListener('change', load);
    function load() {
      I.clear(listBox).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…'));
      I.swr('listActivities', { from: from.value, to: to.value, kinds: [kind] }, function (d) {
        I.clear(listBox);
        var recs = d.records;
        if (!recs.length) { listBox.appendChild(h('p', { class: 'muted' }, 'No ' + def.label + ' records for these dates.')); return; }
        var ul = h('ul', { class: 'reclist' });
        recs.forEach(function (r) {
          var sn = (r.data && r.data.snap) || {};
          var who = r.data && r.data.manual ? r.data.manual.name + (r.data.manual.uhid ? ' (' + r.data.manual.uhid + ')' : '')
            : r.admn ? r.name + ' (' + r.admn + ')' : '';
          // Version 5.3: Google review shows the patient's details.
          var det = kind === 'google_review' && r.admn ? h('div', { class: 'small ptdet' }, 'UMR ' + (r.umr || sn.umr_no || '—') + ' · IP ' + r.admn +
            (sn.consultant ? ' · ' + sn.consultant : '') + (sn.bed ? ' · bed ' + sn.bed : '') + (r.floor ? ' · ' + r.floor : '')) : null;
          ul.appendChild(h('li', { 'data-act': r.id, tabindex: 0, onclick: function () { if (r.admn && kind !== 'google_review') I.go('patient/' + encodeURIComponent(r.admn)); else showRecord(r, load); } },
            h('div', { class: 'recmain' }, h('span', { class: 'rectext' }, (who ? who + ' · ' : '') + (summary(kind, r.data) || def.label)), stBadge(r),
              r.manual ? h('span', { class: 'badge warn' }, 'Not from HIS') : null),
            det,
            h('div', { class: 'small muted' }, fmtDay(r.d) + (r.floor ? ' · ' + r.floor : '') + ' · ' + r.u)));
        });
        listBox.appendChild(ul);
      }).catch(function (e) { I.clear(listBox).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }
    load();
  };

  /* ================= INVENTORY ================= */

  Views.inventory = function (main) {
    var month = h('input', { type: 'month', value: today().slice(0, 7), max: today().slice(0, 7) });
    var floor = h('select');
    groups().forEach(function (g) { floor.appendChild(h('option', { value: g }, g)); });
    var saved = sessionStorage.getItem('icc.invfloor');
    if (saved) floor.value = saved;
    var box = h('div');
    var info = h('span', { class: 'small muted' });
    var saveBtn = h('button', { class: 'btn primary', disabled: true }, 'Save inventory');
    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Inventory'),
      h('div', { class: 'sub' }, 'Monthly count per floor. TOTAL and DIFFERENCE are worked out for you.'))));
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'toolbar' },
      h('label', { class: 'f inline' }, h('span', null, 'Month'), month), h('label', { class: 'f inline' }, h('span', null, 'Floor'), floor),
      h('span', { class: 'spacer' }), info, saveBtn), box));
    var rows = [], dirty = false;
    box.addEventListener('input', function () { dirty = true; });
    var COLS = [['opening', 'OPENING'], ['patient_use', 'PATIENT USE'], ['laundry', 'LAUNDRY'], ['floor_stock', 'FLOOR STOCKS'],
      ['condemn', 'CONDEMN'], ['sewing', 'SEWING']];
    function calc(r) {
      var n = function (k) { return Number(r[k]) || 0; };
      var total = n('patient_use') + n('laundry') + n('floor_stock') + n('condemn') + n('sewing');
      return { total: total, difference: n('opening') - total };
    }
    function load() {
      sessionStorage.setItem('icc.invfloor', floor.value);
      saveBtn.disabled = true;
      dirty = false;
      I.clear(box).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading…'));
      I.swr('getInventory', { month: month.value, floor: floor.value }, function (d) {
        if (dirty) return;                                  // do not overwrite counts being typed
        rows = d.rows;
        info.textContent = d.saved ? 'Saved ' + d.updatedAt + ' by ' + d.updatedBy : 'Not saved yet' + (rows.some(function (r) { return r.opening !== ''; }) ? ' · opening taken from last month' : '');
        draw();
        saveBtn.disabled = false;
      }).catch(function (e) { I.clear(box).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }
    function draw() {
      var tb = h('tbody');
      rows.forEach(function (r, i) {
        var tot = h('td', { class: 'num' }), dif = h('td', { class: 'num' });
        function upd() { var c = calc(r); tot.textContent = c.total; dif.textContent = c.difference; dif.className = 'num' + (c.difference < 0 ? ' neg' : ''); }
        var tr = h('tr', null, h('td', { class: 'num muted' }, i + 1), h('th', { scope: 'row' }, r.item));
        COLS.forEach(function (c) {
          var inp = h('input', { type: 'text', inputmode: 'numeric', value: r[c[0]], 'aria-label': r.item + ' ' + c[1] });
          inp.addEventListener('input', function () { r[c[0]] = inp.value.replace(/[^\d]/g, ''); if (inp.value !== r[c[0]]) inp.value = r[c[0]]; upd(); });
          tr.appendChild(h('td', null, inp));
        });
        tr.appendChild(tot); tr.appendChild(dif);
        ['remarks', 'indent'].forEach(function (k) {
          var inp = h('input', { type: 'text', value: r[k], 'aria-label': r.item + ' ' + k });
          inp.addEventListener('input', function () { r[k] = inp.value; });
          tr.appendChild(h('td', null, inp));
        });
        upd();
        tb.appendChild(tr);
      });
      var head = h('tr', null, h('th', null, 'Sr.No'), h('th', null, 'PARTICULARS'));
      COLS.forEach(function (c) { head.appendChild(h('th', null, c[1])); });
      ['TOTAL', 'DIFFERENCE', 'REMARKS', 'Indent'].forEach(function (c) { head.appendChild(h('th', null, c)); });
      I.clear(box).appendChild(h('div', { class: 'tablewrap' }, h('table', { class: 'invgrid' }, h('thead', null, head), tb)));
    }
    saveBtn.addEventListener('click', function () {
      saveBtn.disabled = true;
      I.Api.call('saveInventory', { month: month.value, floor: floor.value, rows: rows }).then(function (d) {
        dirty = false;
        info.textContent = 'Saved ' + d.updatedAt + ' by ' + d.updatedBy;
        I.toast('Inventory saved');
        saveBtn.disabled = false;
      }).catch(function (e) { saveBtn.disabled = false; I.toast(I.errText(e), true); });
    });
    month.addEventListener('change', load); floor.addEventListener('change', load);
    load();
  };

  /* ================= MANAGER PENDING (on Home) ================= */

  Views._pendingCard = function () {
    if (!isManager()) return null;
    var card = h('div', { class: 'card', style: 'display:none' });
    I.Api.call('pendingList').then(function (d) {
      if (!d.dama.length) return;
      card.style.display = '';
      card.appendChild(h('h2', null, 'Pending: DAMA/DOR still in house', h('span', { class: 'count' }, d.dama.length)));
      card.appendChild(h('p', { class: 'small muted' }, 'Marked DAMA/DOR more than ' + d.damaDays + ' days ago and HIS still shows the patient in house.'));
      var ul = h('ul', { class: 'reclist' });
      d.dama.forEach(function (a) {
        ul.appendChild(h('li', { tabindex: 0, onclick: function () { I.go('patient/' + encodeURIComponent(a.admn)); } },
          h('div', { class: 'recmain' }, h('span', { class: 'rectext' }, a.name + ' · bed ' + (a.bed || '—')), h('span', { class: 'badge warn' }, a.daysOpen + ' days')),
          h('div', { class: 'small muted' }, (a.data.type || '') + ' · ' + (a.data.reason || '') + ' · marked ' + fmtDay(a.d) + ' by ' + a.u)));
      });
      card.appendChild(ul);
    }).catch(function () {});
    return card;
  };

  /* ================= TABLET FEEDBACK UPLOAD (on the Upload screen) ================= */

  Views._tabletCard = function () {
    if (!I.can('upload')) return null;
    var st = (S.boot.uploads && S.boot.uploads.tablet) || null;
    var status = h('span', { class: 'slotpill ' + (st ? 'done' : '') }, st ? 'Uploaded ' + st.at + ' by ' + st.by : 'Not uploaded today');
    var input = h('input', { type: 'file', accept: '.csv,.txt,.xls,.xlsx', class: 'visually-hidden', id: 'tabfile' });
    var out = h('div');
    var card = h('div', { class: 'card' }, h('div', { class: 'cardhead' }, h('h2', null, 'Tablet software file (backup)'), h('span', { class: 'badge grey' }, 'Optional'), status),
      h('p', { class: 'small muted' }, 'Export "Feedback Patientwise" from the tablet software and choose the file. Rows already uploaded are skipped, so the whole month can be uploaded every day. The phone number column is not read.'),
      h('label', { class: 'btn', for: 'tabfile' }, I.icon('file', 16), 'Choose tablet file'), input, out);
    input.addEventListener('change', function () {
      var file = input.files[0];
      if (!file) return;
      I.clear(out).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Reading ' + file.name + '…'));
      I.loadLib('xlsx').then(function () { return file.arrayBuffer(); }).then(function (buf) {
        var parsed = window.HisParse.parseTablet(window.XLSX, new Uint8Array(buf));
        if (!parsed.rows.length) throw new Error('The file has no feedback rows.');
        I.clear(out).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Uploading ' + parsed.rows.length + ' rows…'));
        return I.Api.call('uploadTablet', { fileName: file.name, rows: parsed.rows }).then(function (d) {
          var s = d.summary;
          I.clear(out).appendChild(h('div', { class: 'msg ok' }, s.new + ' new feedback rows saved (' + s.duplicates + ' already there). ' +
            s.positive + ' positive, ' + s.negative + ' negative (the rest neutral). ' + s.matched + ' linked to patient cards' +
            (s.notInRegistry ? ', ' + s.notInRegistry + ' not in the patient list (older or not uploaded from HIS)' : '') + '.' +
            (parsed.meta.missing.length ? ' Columns not found: ' + parsed.meta.missing.join(', ') + '.' : '')));
          status.className = 'slotpill done';
          status.textContent = 'Uploaded just now';
          if (S.boot.uploads) S.boot.uploads.tablet = { at: 'just now', by: me().username, new: s.new };
          if (s.matched) { S.patients = {}; window.App.dataChanged(); }
        });
      }).catch(function (e) { I.clear(out).appendChild(h('div', { class: 'msg err' }, I.errText(e))); })
        .then(function () { input.value = ''; });
    });
    return card;
  };
})();
