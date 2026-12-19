/**
 * Version 5.3: Daily Active Feedback "floor round" for the tablet.
 *  - Floor and unit filter, big patient tiles with the round status, progress per floor.
 *  - Round form: 5 services OK / Not OK ("All OK" shortcut), bill explained, remark chips,
 *    relative's name and relation, confirmation line (English + Hindi), signature with the S Pen.
 *  - Saving works offline: the entry waits on the tablet and is sent when the network returns.
 *  - PDF of the floor's daily sheet in the paper layout (with signatures), and Excel with signatures.
 * The ICC staff member stays logged in and hands the tablet to the relative.
 */
(function () {
  'use strict';
  var I = window.ICC, h = I.h, S = I.State;
  var Views = window.Views = window.Views || {};
  var IST = 5.5 * 3600000;
  function today() { return new Date(Date.now() + IST).toISOString().slice(0, 10); }
  function dmy(day) { return day ? day.slice(8, 10) + '-' + day.slice(5, 7) + '-' + day.slice(0, 4) : ''; }
  function prevDay(d) { return new Date(Date.parse(d + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10); }
  function cfg() { return S.boot.round || { services: [], relations: [], remarks: [], confirmEn: '', confirmHi: '' }; }
  function groups() { return (S.boot.settings.report_groups || []); }
  var SHORT = { nursing: 'Nursing', doctor: 'Doctor', housekeeping: 'HK', food: 'Food', maintenance: 'Maint.' };

  /** Entries saved on this device and not sent yet (by IP No and day). */
  function waitingOnDevice(day) {
    var out = {};
    I.Outbox.list().forEach(function (x) { if (x.action === 'saveRound' && x.body.day === day) out[x.body.admn_no] = x.body; });
    return out;
  }

  /* ================= ROUND PAGE ================= */

  Views.round = function (main, arg) {
    var gs = groups();
    if (!gs.length) { main.appendChild(h('div', { class: 'msg' }, 'No floors are set up (Settings > Report groups).')); return; }
    var floor = arg && gs.some(function (g) { return g.name === arg; }) ? arg : (sessionStorage.getItem('icc.rfloor') || gs[0].name);
    if (!gs.some(function (g) { return g.name === floor; })) floor = gs[0].name;
    var unit = sessionStorage.getItem('icc.runit.' + floor) || '';
    var show = sessionStorage.getItem('icc.rshow') || 'all';
    var dayIn = h('input', { type: 'date', value: today(), max: today(), 'aria-label': 'Day' });
    var data = null;

    main.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Floor round'),
      h('div', { class: 'sub' }, 'Daily active feedback. Hand the tablet to the relative to tick and sign.'))));
    var floorBar = h('div', { class: 'chips big', role: 'group', 'aria-label': 'Floor' });
    var unitBar = h('div', { class: 'chips', role: 'group', 'aria-label': 'Unit' });
    var showBar = h('div', { class: 'seg', role: 'group', 'aria-label': 'Show' });
    var prog = h('div', { class: 'rprog' });
    var grid = h('div', { class: 'rgrid' });
    var pdfBtn = h('button', { class: 'btn' }, I.icon('pdf', 16), 'PDF this floor');
    var pdfAll = h('button', { class: 'btn' }, I.icon('pdf', 16), 'PDF all floors');
    var xlBtn = h('button', { class: 'btn' }, I.icon('file', 16), 'Excel');
    main.appendChild(h('div', { class: 'card roundcard' }, floorBar,
      h('div', { class: 'toolbar' }, unitBar, h('span', { class: 'spacer' }), showBar,
        h('label', { class: 'f inline' }, h('span', null, 'Day'), dayIn), pdfBtn, pdfAll, xlBtn),
      prog, grid));

    function drawBars() {
      I.clear(floorBar);
      gs.forEach(function (g) {
        floorBar.appendChild(h('button', { class: 'chip' + (g.name === floor ? ' on' : ''), 'aria-pressed': g.name === floor ? 'true' : 'false', onclick: function () {
          floor = g.name; sessionStorage.setItem('icc.rfloor', floor); unit = sessionStorage.getItem('icc.runit.' + floor) || ''; drawBars(); load();
        } }, g.name));
      });
      I.clear(unitBar);
      var units = (gs.filter(function (g) { return g.name === floor; })[0] || {}).units || [];
      if (units.length) {
        [''].concat(units).concat(['Unassigned']).forEach(function (u) {
          unitBar.appendChild(h('button', { class: 'chip' + (u === unit ? ' on' : ''), onclick: function () {
            unit = u; sessionStorage.setItem('icc.runit.' + floor, u); drawBars(); draw();
          } }, u || 'All units'));
        });
      }
      I.clear(showBar);
      [['all', 'All'], ['pending', 'Pending'], ['done', 'Done']].forEach(function (x) {
        showBar.appendChild(h('button', { class: x[0] === show ? 'on' : '', onclick: function () { show = x[0]; sessionStorage.setItem('icc.rshow', show); drawBars(); draw(); } }, x[1]));
      });
    }

    function load() {
      I.clear(grid).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading ' + floor + '…'));
      I.clear(prog);
      var want = { floor: floor, day: dayIn.value };
      I.swr('roundList', want, function (d) {
        if (d.floor !== floor || d.day !== dayIn.value) return;
        data = d; draw();
      }).catch(function (e) { I.clear(grid).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
    }

    function draw() {
      if (!data) return;
      var waiting = waitingOnDevice(data.day);
      var units = (gs.filter(function (g) { return g.name === floor; })[0] || {}).units || [];
      var all = data.patients.map(function (p) {
        var st = p.status || (waiting[p.admn] ? (waiting[p.admn].skip ? 'skipped' : 'done') : '');
        return Object.assign({}, p, { st: st, onDevice: !!waiting[p.admn] && !p.status });
      });
      var inUnit = all.filter(function (p) {
        if (!unit) return true;
        if (unit === 'Unassigned') return !p.unit || units.indexOf(p.unit) < 0;
        return p.unit === unit;
      });
      var done = inUnit.filter(function (p) { return p.st === 'done'; }).length;
      var skipped = inUnit.filter(function (p) { return p.st === 'skipped'; }).length;
      var total = inUnit.length;
      I.clear(prog).appendChild(h('div', { class: 'rprog-row' },
        h('b', null, done + ' of ' + total + ' done'),
        skipped ? h('span', { class: 'muted' }, skipped + ' not in room') : null,
        h('span', { class: 'muted' }, (total - done - skipped) + ' pending'),
        data.day !== today() ? h('span', { class: 'badge grey' }, dmy(data.day) + ' (view only)') : null));
      prog.appendChild(h('div', { class: 'rbar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done + skipped },
        h('span', { class: 'rbar-done', style: 'width:' + (total ? done / total * 100 : 0) + '%' }),
        h('span', { class: 'rbar-skip', style: 'width:' + (total ? skipped / total * 100 : 0) + '%' })));
      I.clear(grid);
      var list = inUnit.filter(function (p) { return show === 'all' || (show === 'done' ? p.st : !p.st); });
      if (!list.length) { grid.appendChild(h('p', { class: 'muted' }, total ? 'Nothing to show with this filter.' : 'No in-house patients on ' + floor + '.')); return; }
      list.forEach(function (p) {
        var cls = 'rtile' + (p.st === 'done' ? (p.rec && p.rec.st === 'Negative' ? ' neg' : ' done') : p.st === 'skipped' ? ' skip' : '');
        var status = p.st === 'done' ? (p.onDevice ? 'Saved on tablet' : (p.rec && p.rec.st === 'Negative' ? 'Not OK' : 'Done'))
          : p.st === 'skipped' ? 'No one in room' : 'Pending';
        grid.appendChild(h('button', { class: cls, onclick: function () { openTile(p); } },
          h('span', { class: 'rt-bed' }, p.bed || '—'),
          h('span', { class: 'rt-name' }, p.name),
          h('span', { class: 'rt-meta' }, (p.unit || 'No unit') + (p.temp ? ' · waiting for HIS' : '')),
          h('span', { class: 'rt-st' }, p.st === 'done' ? I.icon(p.rec && p.rec.st === 'Negative' ? 'alert' : 'check', 16) : p.onDevice ? I.icon('cloudoff', 16) : null, status),
          p.rec && p.rec.data.resolved ? h('span', { class: 'rt-res' }, 'Resolved: ' + p.rec.data.resolved) : null));
      });
    }

    function openTile(p) {
      if (p.rec) { Views._showRecord(p.rec, load, null); return; }
      if (p.onDevice) { I.toast('Saved on this tablet. It is sent when the network is back.'); return; }
      if (data.day !== today()) { I.toast('An earlier day is view only.'); return; }
      roundDialog(p, data.day, function (d) { draw(); if (!d || !d.queued) load(); }, p.st === 'skipped');
    }

    dayIn.addEventListener('change', load);
    pdfBtn.addEventListener('click', function () { downloadPdf(floor, dayIn.value, pdfBtn); });
    pdfAll.addEventListener('click', function () { downloadPdf('', dayIn.value, pdfAll); });
    xlBtn.addEventListener('click', function () { downloadExcel(dayIn.value, dayIn.value, floor, xlBtn); });
    var onOutbox = function () { if (I.route().page === 'round' && document.body.contains(grid)) draw(); };
    onOutbox._round = true;
    I.Outbox.listeners = I.Outbox.listeners.filter(function (f) { return !f._round; }).concat([onOutbox]);
    drawBars();
    load();
  };

  /* ================= ROUND FORM ================= */

  function roundDialog(p, day, onDone, wasSkipped, restore) {
    var C = cfg();
    var v = restore || { services: {}, bill: '', remarks: '', signer: '', relation: '', sig: '' };
    var err = h('div');
    if (restore && restore.error) err.appendChild(h('div', { class: 'msg err' }, 'Not saved: ' + restore.error));
    var svcRows = h('div', { class: 'svcrows' });
    function drawSvc() {
      I.clear(svcRows);
      C.services.forEach(function (s) {
        var cur = v.services[s.k] || '';
        svcRows.appendChild(h('div', { class: 'svcrow' + (cur === 'bad' ? ' bad' : cur === 'ok' ? ' ok' : '') }, h('span', { class: 'svcl' }, s.l),
          h('div', { class: 'okno', role: 'group', 'aria-label': s.l },
            h('button', { type: 'button', class: 'okbtn' + (cur === 'ok' ? ' on' : ''), 'aria-pressed': cur === 'ok' ? 'true' : 'false', onclick: function () { v.services[s.k] = 'ok'; drawSvc(); } }, I.icon('check', 22), 'OK'),
            h('button', { type: 'button', class: 'nobtn' + (cur === 'bad' ? ' on' : ''), 'aria-pressed': cur === 'bad' ? 'true' : 'false', onclick: function () { v.services[s.k] = 'bad'; drawSvc(); } }, I.icon('x', 22), 'Not OK'))));
      });
    }
    drawSvc();
    var allOk = h('button', { type: 'button', class: 'btn alloK', onclick: function () { C.services.forEach(function (s) { v.services[s.k] = 'ok'; }); drawSvc(); } }, I.icon('check', 18), 'All OK');
    var billBar = h('div', { class: 'seg big', role: 'group', 'aria-label': 'Bill explained' });
    function drawBill() {
      I.clear(billBar);
      ['Yes', 'No', 'NA'].forEach(function (b) {
        billBar.appendChild(h('button', { type: 'button', class: v.bill === b ? 'on' : '', 'aria-pressed': v.bill === b ? 'true' : 'false', onclick: function () { v.bill = b; drawBill(); } }, b));
      });
    }
    drawBill();
    var remarks = h('textarea', { rows: 3, placeholder: 'Remarks (write with the S Pen or type)', value: v.remarks });
    var chips = h('div', { class: 'chips' });
    (C.remarks || []).forEach(function (t) {
      chips.appendChild(h('button', { type: 'button', class: 'chip', onclick: function () {
        remarks.value = remarks.value.trim() ? remarks.value.trim().replace(/[.,;]?$/, '') + ', ' + t : t;
      } }, t));
    });
    var signer = h('input', { type: 'text', value: v.signer, autocomplete: 'off', autocapitalize: 'words', placeholder: 'Name of the person signing' });
    var relSel = h('div', { class: 'chips', role: 'group', 'aria-label': 'Relation' });
    function drawRel() {
      I.clear(relSel);
      (C.relations || []).forEach(function (r) {
        relSel.appendChild(h('button', { type: 'button', class: 'chip' + (v.relation === r ? ' on' : ''), 'aria-pressed': v.relation === r ? 'true' : 'false', onclick: function () { v.relation = r; drawRel(); } }, r));
      });
    }
    drawRel();
    var pad = sigPad(v.sig);
    var body = h('div', { class: 'roundform' },
      h('div', { class: 'rf-pt' }, h('span', { class: 'rt-bed' }, p.bed || '—'), h('div', null, h('b', null, p.name),
        h('div', { class: 'small muted' }, 'IP ' + p.admn + ' · UMR ' + p.umr + (p.unit ? ' · ' + p.unit : '') + ' · ' + dmy(day)))),
      err,
      h('div', { class: 'row between rf-h' }, h('h3', null, 'Services'), allOk),
      svcRows,
      h('div', { class: 'rf-sec' }, h('h3', null, 'Bill explained'), billBar),
      h('div', { class: 'rf-sec' }, h('h3', null, 'Remarks'), remarks, chips),
      h('div', { class: 'rf-sec' }, h('h3', null, 'Relative'),
        // 5.4: the relative who signed in the last two days, filled with one tap (the signature is still needed)
        p.last && !v.signer ? h('button', { type: 'button', class: 'chip lastsigner', onclick: function (e) {
          signer.value = p.last.signer; v.relation = p.last.relation; drawRel(); e.currentTarget.remove();
        } }, I.icon('check', 14), p.last.signer + ' (' + p.last.relation + ') · same as ' + (p.last.d === prevDay(day) ? 'yesterday' : dmy(p.last.d))) : null,
        h('label', { class: 'f' }, h('span', null, 'Name'), signer), h('span', { class: 'small muted' }, 'Relation'), relSel),
      h('div', { class: 'rf-confirm' }, h('p', null, C.confirmEn), h('p', { lang: 'hi' }, C.confirmHi)),
      pad.el);
    function read() {
      v.remarks = remarks.value.trim(); v.signer = signer.value.trim(); v.sig = pad.dataUrl();
      var miss = C.services.filter(function (s) { return !v.services[s.k]; }).map(function (s) { return s.l; });
      if (miss.length) throw 'Tick OK or Not OK for ' + miss.join(', ') + '.';
      if (!v.bill) throw 'Bill explained: choose Yes, No or NA.';
      if (!v.signer) throw 'Write the name of the person who signs.';
      if (!v.relation) throw 'Choose the relation to the patient.';
      if (!v.sig) throw 'The signature is missing. Ask the relative to sign in the box.';
      return v;
    }
    function send(body2, label) {
      I.saveOrQueue('saveRound', body2, label).then(function (d) {
        if (d.queued) I.toast('No network: saved on this tablet. It is sent when the network is back.');
        else I.toast(body2.skip ? 'Marked: no one in room' : 'Feedback saved' + (d.duplicate ? ' (already saved)' : ''));
        S.patients = {};
        if (onDone) onDone(d);
      }).catch(function (e) {
        if (e.code === 'DUPLICATE') { I.toast(I.errText(e), true); if (onDone) onDone(); return; }
        if (body2.skip) { I.toast('Not saved: ' + I.errText(e), true); return; }
        roundDialog(p, day, onDone, wasSkipped, Object.assign({}, v, { error: I.errText(e) }));
      });
    }
    var m = I.modal('Daily feedback', body, [
      { label: wasSkipped ? 'Still no one' : 'No one in room', onClick: function () {
        if (wasSkipped) return true;
        send({ admn_no: p.admn, day: day, skip: true, reason: 'No one in room' }, 'No one in room · bed ' + p.bed);
        return true;
      } },
      { label: 'Cancel' },
      { label: 'Save feedback', primary: true, onClick: function () {
        var x;
        try { x = read(); } catch (msg) { I.clear(err).appendChild(h('div', { class: 'msg err' }, String(msg))); err.scrollIntoView({ block: 'nearest' }); return false; }
        send({ admn_no: p.admn, day: day, services: x.services, bill: x.bill, remarks: x.remarks, signer: x.signer, relation: x.relation, sig: x.sig },
          'Floor round · bed ' + p.bed);
        return true;
      } }
    ]);
    m.box.classList.add('roundmodal');
    setTimeout(function () { if (document.activeElement) document.activeElement.blur(); pad.resize(); }, 50);
  }

  /**
   * Signature pad. With the S Pen, finger and palm touches are ignored (palm rejection).
   * "Sign with finger" (remembered on the device) allows a finger on a tablet without a pen.
   * The picture is saved small: 480 x 160, dark ink on a clear background.
   */
  var activePad = null;
  window.addEventListener('resize', function () { if (activePad) activePad(); });
  function sigPad(initial, title) {
    var canvas = h('canvas', { class: 'sigcanvas', 'aria-label': 'Signature box. Sign here with the pen.' });
    var finger = I.Store.get('sigFinger', false);
    var fingerBox = h('input', { type: 'checkbox', checked: finger, onchange: function () { finger = fingerBox.checked; I.Store.set('sigFinger', finger); } });
    var hint = h('span', { class: 'sighint' }, 'Sign here');
    var strokes = [], cur = null, penSeen = false, initImg = null;
    var ctx = canvas.getContext('2d');
    function resize() {
      var w = canvas.clientWidth || 600, hgt = canvas.clientHeight || 200, dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw();
    }
    function seg(a, b) {
      ctx.lineWidth = b.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b1f5c';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    function redraw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (initImg && !strokes.length) ctx.drawImage(initImg, 0, 0, canvas.clientWidth, canvas.clientHeight);
      strokes.forEach(function (s) { for (var i = 1; i < s.length; i++) seg(s[i - 1], s[i]); if (s.length === 1) seg(s[0], { x: s[0].x + 0.1, y: s[0].y, w: s[0].w }); });
      hint.style.display = strokes.length || initImg ? 'none' : '';
    }
    function pt(e) {
      var r = canvas.getBoundingClientRect();
      var pr = e.pointerType === 'pen' && e.pressure ? e.pressure : 0.5;
      return { x: e.clientX - r.left, y: e.clientY - r.top, w: 1.2 + pr * 2.6 };
    }
    function allowed(e) {
      if (e.pointerType === 'pen') { penSeen = true; return true; }
      if (e.pointerType === 'mouse') return true;
      return finger && !penSeen;                                // palm rejection once the pen is used
    }
    canvas.addEventListener('pointerdown', function (e) {
      if (!allowed(e)) return;
      e.preventDefault();
      if (initImg) { initImg = null; }
      canvas.setPointerCapture(e.pointerId);
      cur = { id: e.pointerId, pts: [pt(e)] };
      strokes.push(cur.pts);
      redraw();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!cur || e.pointerId !== cur.id) return;
      e.preventDefault();
      var list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      (list.length ? list : [e]).forEach(function (ev) {
        var q = pt(ev), last = cur.pts[cur.pts.length - 1];
        cur.pts.push(q); seg(last, q);
      });
    });
    function end(e) { if (cur && (!e || e.pointerId === cur.id)) cur = null; }
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    if (initial) { var im = new Image(); im.onload = function () { initImg = im; redraw(); }; im.src = initial; }
    var clearBtn = h('button', { type: 'button', class: 'btn small', onclick: function () { strokes = []; initImg = null; redraw(); } }, 'Clear');
    var el = h('div', { class: 'sigwrap' },
      h('div', { class: 'row between' }, h('h3', null, I.icon('pen', 16), ' ' + (title || 'Relative\'s signature')), clearBtn),
      h('div', { class: 'sigbox' }, canvas, hint),
      h('label', { class: 'small muted sigfinger' }, fingerBox, ' Sign with finger (only on a tablet without a pen)'));
    activePad = resize;
    return {
      el: el, resize: resize,
      dataUrl: function () {
        if (initImg && !strokes.length) return initial;
        var n = strokes.reduce(function (a, s) { return a + s.length; }, 0);
        if (n < 8) return '';
        var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
        strokes.forEach(function (s) { s.forEach(function (q) { minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y); }); });
        if (maxX - minX < 12 && maxY - minY < 12) return '';
        var out = document.createElement('canvas');
        out.width = 480; out.height = 160;
        var o = out.getContext('2d');
        var sc = Math.min(480 / canvas.clientWidth, 160 / canvas.clientHeight);
        o.scale(sc, sc);
        o.strokeStyle = '#0b1f5c'; o.lineCap = 'round'; o.lineJoin = 'round';
        strokes.forEach(function (s) {
          for (var i = 1; i < s.length; i++) { o.lineWidth = s[i].w; o.beginPath(); o.moveTo(s[i - 1].x, s[i - 1].y); o.lineTo(s[i].x, s[i].y); o.stroke(); }
        });
        return out.toDataURL('image/png');
      }
    };
  }

  /* ================= PDF (paper layout) ================= */

  /** The Hindi line as a picture (the PDF fonts have no Devanagari letters). */
  function textImage(text, px, color) {
    var c = document.createElement('canvas'), g = c.getContext('2d');
    var font = px + 'px "Noto Sans Devanagari", "Nirmala UI", "Mangal", "Kohinoor Devanagari", sans-serif';
    g.font = font;
    var w = Math.ceil(g.measureText(text).width) + 8;
    c.width = w; c.height = Math.ceil(px * 1.6);
    g.font = font; g.fillStyle = color || '#14213d'; g.textBaseline = 'middle';
    g.fillText(text, 4, c.height / 2);
    return { url: c.toDataURL('image/png'), w: c.width, h: c.height };
  }

  function logoData() {
    return new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () {
        try { var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0);
          resolve({ url: c.toDataURL('image/png'), w: c.width, h: c.height }); } catch (e) { resolve(null); }
      };
      im.onerror = function () { resolve(null); };
      im.src = 'img/logo.png';
    });
  }

  /** 5.4: PDF of one floor, or of all floors (ICU included) with a summary page first. */
  function downloadPdf(floor, day, btn) {
    btn.disabled = true;
    var old = btn.lastChild.textContent;
    btn.lastChild.textContent = 'Preparing…';
    var all = !floor;
    Promise.all([I.loadLib('jspdf'), I.Api.call('roundSheet', { day: day, floor: floor || '' }), logoData()]).then(function (r) {
      var floors = all ? groups().map(function (g) { return g.name; }) : [floor];
      var doc = buildPdf(r[0], r[1], floors, day, r[2]);
      var name = 'Daily Patient Feedback ' + (all ? 'all floors' : floor) + ' ' + dmy(day) + '.pdf';
      Views._pdfReady(doc, name);
    }).catch(function (e) { I.toast(I.errText(e), true); })
      .then(function () { btn.disabled = false; btn.lastChild.textContent = old; });
  }

  /**
   * 5.4: the PDF is made once on this device; then Open (the browser's or tablet's PDF viewer),
   * Share (WhatsApp, Print, Drive … on tablets and phones) or Download. No extra server call.
   */
  Views._pdfReady = function (doc, name) {
    var blob = doc.output('blob');
    var url = URL.createObjectURL(blob);
    var file = null;
    try { file = new File([blob], name, { type: 'application/pdf' }); } catch (e) { file = null; }
    var canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
    var kb = Math.max(1, Math.round(blob.size / 1024));
    function download() {
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
    }
    var acts = [{ label: 'Open', onClick: function () { window.open(url, '_blank', 'noopener'); return false; } }];
    if (canShare) acts.push({ label: 'Share', onClick: function () { navigator.share({ files: [file], title: name }).catch(function () {}); return false; } });
    acts.push({ label: 'Download', primary: true, onClick: function () { download(); return true; } });
    I.modal('PDF ready', h('div', null, h('p', null, I.icon('pdf', 18), ' ', h('b', null, name)), h('p', { class: 'small muted' }, (kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB') +
      ' · made on this device. Open to view or print' + (canShare ? ', Share to send it,' : ',') + ' or Download to keep it.')), acts);
    setTimeout(function () { URL.revokeObjectURL(url); }, 10 * 60000);
  };

  Views._roundPdf = function (jsPDF, d, floor, day) { return buildPdf(jsPDF, d, floor ? [floor] : groups().map(function (g) { return g.name; }), day, null); };

  function buildPdf(jsPDF, d, floors, day, logo) {
    var doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    var W = 297, M = 10;
    var svc = d.config.services;
    var navy = [11, 31, 92];
    var multi = floors.length > 1;
    // columns: Sr, Bed, Patient, services..., Bill, Remarks, Relative, Signature, Resolved
    var cols = [{ t: 'Sr', w: 8 }, { t: 'Bed', w: 14 }, { t: 'Patient name / IP No', w: 44 }];
    svc.forEach(function (s) { cols.push({ t: SHORT[s.k] || s.l, w: 14, svc: s.k }); });
    cols.push({ t: 'Bill explained', w: 15 }, { t: 'Remarks', w: 0 }, { t: 'Relative (relation)', w: 34 }, { t: 'Signature', w: 34 }, { t: 'Resolved', w: 20 });
    var fixed = cols.reduce(function (a, c) { return a + c.w; }, 0);
    cols.forEach(function (c) { if (!c.w) c.w = W - 2 * M - fixed; });
    var hin = textImage(d.config.confirmHi, 36);
    var page = 0, y = 0;
    function newPage() { page++; if (page > 1) doc.addPage(); y = M; }
    function title(sub) {
      if (logo) { var lh = 12, lw = logo.w / logo.h * lh; doc.addImage(logo.url, 'PNG', M, y, lw, lh, 'logo', 'FAST'); }
      doc.setTextColor.apply(doc, navy);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
      doc.text('DAILY PATIENT FEEDBACK', W / 2, y + 6, { align: 'center' });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
      doc.text(sub + '     Date: ' + dmy(day) + (S.boot.branch ? '     ' + S.boot.branch.name : ''), W / 2, y + 12, { align: 'center' });
      y += 17;
    }
    function header(floor) {
      newPage();
      title('Floor: ' + floor);
      doc.setFillColor.apply(doc, navy);
      doc.rect(M, y, W - 2 * M, 9, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
      var x = M;
      cols.forEach(function (c) { doc.text(doc.splitTextToSize(c.t, c.w - 2), x + c.w / 2, y + 3.6, { align: 'center' }); x += c.w; });
      y += 9;
      doc.setTextColor(20, 33, 61); doc.setFont('helvetica', 'normal');
    }
    function mark(x, yy, ok) {
      doc.setLineWidth(0.6);
      if (ok) { doc.setDrawColor(86, 87, 0); doc.line(x - 2.2, yy, x - 0.6, yy + 1.8); doc.line(x - 0.6, yy + 1.8, x + 2.6, yy - 2); }
      else { doc.setDrawColor(192, 38, 45); doc.line(x - 2, yy - 2, x + 2, yy + 2); doc.line(x - 2, yy + 2, x + 2, yy - 2); }
      doc.setLineWidth(0.2); doc.setDrawColor(200, 206, 218);
    }
    function confirmLines(rows) {
      y = Math.max(y + 6, 210 - M - 20);
      doc.setFontSize(9); doc.setTextColor(20, 33, 61);
      doc.text('Each relative signed to confirm: "' + d.config.confirmEn + '"', M, y);
      var hh = 4.6, hw = hin.w / hin.h * hh;
      doc.addImage(hin.url, 'PNG', M, y + 1.5, hw, hh, 'hindi', 'FAST');
      var staff = Array.from(new Set(rows.map(function (r) { return r.u; }))).join(', ');
      doc.text('ICC staff: ' + staff, W - M, y, { align: 'right' });
    }
    // Summary page (all floors): floor by floor done, not in room, Not OK, resolved.
    if (multi) {
      newPage();
      title('All floors');
      var sc = [['Floor', 60], ['Feedback taken', 36], ['No one in room', 36], ['Positive', 30], ['Negative (Not OK)', 38], ['Resolved', 30]];
      var tw = sc.reduce(function (a, c) { return a + c[1]; }, 0), x0 = (W - tw) / 2;
      doc.setFillColor.apply(doc, navy); doc.rect(x0, y, tw, 9, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
      var xx = x0;
      sc.forEach(function (c) { doc.text(c[0], xx + c[1] / 2, y + 6, { align: 'center' }); xx += c[1]; });
      y += 9;
      doc.setFont('helvetica', 'normal'); doc.setTextColor(20, 33, 61); doc.setFontSize(10);
      var tot = [0, 0, 0, 0, 0];
      floors.forEach(function (f, i) {
        var fr = d.rows.filter(function (r) { return r.floor === f; });
        var done = fr.filter(function (r) { return r.k !== 'round_skip'; });
        var vals = [done.length, fr.length - done.length, done.filter(function (r) { return r.st === 'Positive'; }).length,
          done.filter(function (r) { return r.st === 'Negative'; }).length, done.filter(function (r) { return r.data && r.data.resolved === 'Yes'; }).length];
        vals.forEach(function (v, j) { tot[j] += v; });
        if (i % 2) { doc.setFillColor(243, 245, 249); doc.rect(x0, y, tw, 8, 'F'); }
        xx = x0;
        [f].concat(vals).forEach(function (v, j) {
          if (j === 4 && v) doc.setTextColor(192, 38, 45);
          doc.text(String(v), j === 0 ? xx + 3 : xx + sc[j][1] / 2, y + 5.5, { align: j === 0 ? 'left' : 'center' });
          doc.setTextColor(20, 33, 61);
          xx += sc[j][1];
        });
        y += 8;
      });
      doc.setFont('helvetica', 'bold');
      doc.setDrawColor.apply(doc, navy); doc.line(x0, y, x0 + tw, y);
      xx = x0;
      ['Total'].concat(tot).forEach(function (v, j) { doc.text(String(v), j === 0 ? xx + 3 : xx + sc[j][1] / 2, y + 5.5, { align: j === 0 ? 'left' : 'center' }); xx += sc[j][1]; });
      doc.setFont('helvetica', 'normal');
      y += 12;
      doc.setFontSize(9); doc.setTextColor(90, 100, 120);
      doc.text('Each floor follows on its own page with the relatives\' signatures.', W / 2, y, { align: 'center' });
    }
    var rowH = 15;
    floors.forEach(function (floor) {
      var rows = d.rows.filter(function (r) { return r.floor === floor; });
      if (multi && !rows.length) return;                       // all floors: skip a floor with no round entries
      header(floor);
      rows.forEach(function (r, i) {
        var dd = r.data || {}, snap = dd.snap || {};
        var remarks = r.k === 'round_skip' ? (dd.reason || 'No one in room') : (dd.remarks || (dd.bad && dd.bad.length ? '' : 'All OK'));
        var remLines = doc.splitTextToSize(String(remarks || ''), cols[cols.length - 4].w - 3);
        var hgt = Math.max(rowH, remLines.length * 3.4 + 4);
        if (y + hgt > 210 - M - 22) header(floor);
        if (i % 2) { doc.setFillColor(243, 245, 249); doc.rect(M, y, W - 2 * M, hgt, 'F'); }
        doc.setDrawColor(200, 206, 218); doc.setLineWidth(0.2);
        var x = M;
        cols.forEach(function (c) { doc.rect(x, y, c.w, hgt); x += c.w; });
        x = M;
        doc.setFontSize(8.5);
        var mid = y + hgt / 2 + 1;
        function cell(c, text) { doc.text(text, x + c.w / 2, mid, { align: 'center' }); }
        cols.forEach(function (c, ci) {
          if (ci === 0) cell(c, String(i + 1));
          else if (ci === 1) cell(c, String(snap.bed || ''));
          else if (ci === 2) { doc.setFont('helvetica', 'bold'); doc.text(doc.splitTextToSize(String(r.name || snap.name || ''), c.w - 3), x + 1.5, y + 4.5); doc.setFont('helvetica', 'normal');
            doc.setTextColor(90, 100, 120); doc.text(String(r.admn || ''), x + 1.5, y + hgt - 2.5); doc.setTextColor(20, 33, 61); }
          else if (c.svc) { if (r.k !== 'round_skip' && dd.services) mark(x + c.w / 2, mid - 1, dd.services[c.svc] === 'ok'); }
          else if (c.t === 'Bill explained') cell(c, r.k === 'round_skip' ? '' : String(dd.bill || ''));
          else if (c.t === 'Remarks') { if (r.k === 'round_skip') doc.setTextColor(123, 134, 156); doc.text(remLines, x + 1.5, y + 4); doc.setTextColor(20, 33, 61); }
          else if (c.t === 'Relative (relation)') { if (dd.signer) { doc.text(doc.splitTextToSize(dd.signer, c.w - 3), x + 1.5, y + 4.5); doc.setTextColor(90, 100, 120); doc.text('(' + (dd.relation || '') + ')', x + 1.5, y + hgt - 2.5); doc.setTextColor(20, 33, 61); } }
          else if (c.t === 'Signature') { var sg = dd.sig && d.sigs[dd.sig]; if (sg) { try { doc.addImage('data:image/png;base64,' + sg, 'PNG', x + 1.5, y + (hgt - 10.3) / 2, 31, 10.3, 'sig' + dd.sig, 'FAST'); } catch (e) { /* bad picture: leave blank */ } } }
          else if (c.t === 'Resolved') cell(c, dd.resolved ? dd.resolved : '');
          x += c.w;
        });
        y += hgt;
      });
      if (!rows.length) { doc.setFontSize(10); doc.text('No round entries for this floor and day.', M, y + 8); y += 12; }
      confirmLines(rows);
    });
    if (multi && !d.rows.length) { y += 10; doc.setFontSize(10); doc.text('No round entries on this day.', W / 2, y, { align: 'center' }); }
    var total = doc.getNumberOfPages();
    for (var pg = 1; pg <= total; pg++) {
      doc.setPage(pg); doc.setFontSize(7.5); doc.setTextColor(123, 134, 156);
      doc.text('MAHS ICC · printed ' + I.fmtDT(Date.now()) + ' · page ' + pg + ' of ' + total, W - M, 210 - 5, { align: 'right' });
    }
    return doc;
  }

  /* ================= EXCEL with signatures ================= */

  function downloadExcel(from, to, floor, btn) {
    btn.disabled = true;
    Promise.all([I.Api.call('roundSheet', { from: from, to: to, floor: floor }), I.loadLib('xlsx')]).then(function (all) {
      var d = all[0];
      return window.XlsxExport.roundWorkbook(d, floor).then(function () { I.toast('Excel ready'); });
    }).catch(function (e) { I.toast(I.errText(e), true); }).then(function () { btn.disabled = false; });
  }
  Views._roundExcel = downloadExcel;
  Views._roundDialog = function (p, day, onDone) { roundDialog(p, day, onDone, false); };
  Views._sigPad = sigPad;                       // 5.7: also used by the Discharge Feedback (Tablet) form
})();
