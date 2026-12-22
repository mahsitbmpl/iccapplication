/**
 * Phase 4: monthly Excel workbooks built in the browser (SheetJS), in today's layouts:
 *  D = Daily Report (Active Feedback, Bed Occupancy census, Bed Vacant)
 *  R = Daily Reporting (Summary + all ICC logs + collected / department-wise / totals)
 *  A = Floor Manager monthly (ICC Dashboard + logs + Inventory)
 * Sheet names and column headings are copied from the current workbooks.
 */
(function () {
  'use strict';
  var X = window.XlsxExport = {};
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function ist(ms) { return new Date(Number(ms) + 5.5 * 3600000); }
  function dmy(day) { return day ? day.slice(8, 10) + '-' + day.slice(5, 7) + '-' + day.slice(0, 4) : ''; }
  function dot(day) { return day.slice(8, 10) + '.' + day.slice(5, 7) + '.' + day.slice(0, 4); }
  function msDay(ms) { if (!ms) return ''; return ist(ms).toISOString().slice(0, 10); }
  function msDmy(ms) { return ms ? dmy(msDay(ms)) : ''; }
  function msTime(ms) { if (!ms) return ''; var d = ist(ms); return dmy(msDay(ms)) + ' ' + d.toISOString().slice(11, 16); }
  function monthYear(day) { return MON[Number(day.slice(5, 7)) - 1] + '-' + day.slice(0, 4); }
  function pad(n) { n = Number(n) || 0; return n < 10 ? '0' + n : String(n); }
  function ageSex(p) { if (!p) return ''; return [p.age, p.gender ? p.gender.charAt(0).toUpperCase() : ''].filter(String).join('/'); }

  /** A sheet from rows (array of arrays), with column widths and optional merges. */
  function sheet(rows, widths, merges) {
    var ws = window.XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = (widths || []).map(function (w) { return { wch: w }; });
    if (merges) ws['!merges'] = merges;
    return ws;
  }
  function add(wb, name, ws) { window.XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31)); }

  /** One log sheet: title row, heading row, then one row per record. */
  function log(title, head, list, fn, widths) {
    var rows = [[title], head];
    list.forEach(function (r, i) { rows.push([i + 1].concat(fn(r))); });
    return sheet(rows, widths || head.map(function (h) { return Math.min(40, Math.max(10, String(h).length + 2)); }));
  }

  /** Transposed sheet (PCC, Room upgradation): labels down column A, one column per record. */
  function transposed(title, labels, list, fn) {
    var rows = [[title].concat(list.map(function (r, i) { return 'Sr. ' + (i + 1); }))];
    labels.forEach(function (l, li) { rows.push([l].concat(list.map(function (r) { return fn(r)[li]; }))); });
    return sheet(rows, [42].concat(list.map(function () { return 30; })));
  }

  function prep(d) {
    var by = {};
    d.records.slice().sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : a.ts - b.ts; }).forEach(function (r) {
      (by[r.k] = by[r.k] || []).push(r);
    });
    var hod = {};
    d.hods.forEach(function (x) { hod[x.name] = x.hod; });
    return {
      by: function (k) { return by[k] || []; },
      p: function (r) { return d.patients[r.admn] || null; },
      snap: function (r) { return (r.data && r.data.snap) || {}; },
      hod: function (dep) { return hod[dep] || ''; },
      days: d.days
    };
  }

  function nameOf(r) { return r.name || (r.data.manual ? r.data.manual.name : '') || r.data.reviewer || ''; }

  /* ---------- shared log layouts ---------- */

  /** Active Feedback: floor round entries (version 5.3) and older entries. Signature pictures go in the last column. */
  var SVC = [['nursing', 'Nursing'], ['doctor', 'Doctor'], ['housekeeping', 'Housekeeping'], ['food', 'Food'], ['maintenance', 'Maintenance']];
  function okMark(v) { return v === 'ok' ? '✓' : v === 'bad' ? '✗' : ''; }
  function activeFeedback(c) {
    return log('Active Feedback', ['S.No.', 'Month and Year', 'Date', 'Room No/ Area', 'Patient Name', 'IP No', 'Unit', 'Admitting Dr']
      .concat(SVC.map(function (x) { return x[1]; })).concat(['Bill explained', 'Feedback', 'Positive/Negative',
      'Department', 'Responsible HOD', 'Action Plan', 'Relative (relation)', 'Resolved', 'Resolved remarks', 'Taken by', 'Signature']),
      c.by('active_feedback'), function (r) {
        var s = c.snap(r), d = r.data || {}, sv = d.services || {};
        return [monthYear(r.d), dmy(r.d), r.admn ? s.bed : (r.floor + ' (on floor)'), r.name || '', r.admn || '', s.unit || '', s.consultant || '']
          .concat(SVC.map(function (x) { return okMark(sv[x[0]]); }))
          .concat([d.bill || '', d.feedback, r.st, r.dep, c.hod(r.dep), d.action_plan || '', d.signer ? d.signer + ' (' + d.relation + ')' : '',
            d.resolved || '', d.resolved_remark || '', r.u, '']);
      }, [6, 12, 12, 12, 24, 13, 11, 22, 9, 9, 9, 9, 9, 9, 60, 12, 22, 20, 30, 24, 9, 30, 18, 20]);
  }

  function googleR(c) {
    return log('Google Reviews', ['Sr.No', 'Month& Year', 'Date', 'Pt Name', 'UMR No', 'IP No', 'Consultant', 'Floor / Bed', 'Comments', 'Type of feedback', 'Stars',
      'Resolved', 'Resolved remarks'], c.by('google_review'),
      function (r) {
        var s = c.snap(r);
        return [monthYear(r.d), dmy(r.d), r.data.reviewer || r.name, r.umr || s.umr_no || '', r.admn || '', s.consultant || '',
          [r.floor, s.bed].filter(function (x) { return x; }).join(' / '), r.data.review, r.st, r.data.stars, r.data.resolved || '', r.data.resolved_remark || ''];
      }, [6, 12, 12, 24, 13, 13, 22, 16, 60, 14, 8, 9, 30]);
  }

  function loyalty(c, title) {
    return log(title, ['S.No.', 'Floor', 'Date of Loyalty coupon given', 'Patient name', 'Admitting Dr', 'Reffereing Dr', 'Diagnosis', 'Total Amount',
      'Loyal Coupon given By', 'Remarks'], c.by('loyalty'), function (r) {
      var s = c.snap(r);
      return [r.floor, dmy(r.d), r.name, s.consultant, s.ref_doctor, r.data.diagnosis, r.data.total_amount, r.u, r.data.remarks];
    });
  }

  function video(c, title) {
    return log(title, ['Sr. No', 'Month', 'Date of Videofeedback Taken', 'Bed No.', 'IP No', 'Patient Name', 'Admitting Doctor', 'Reffered to/Referred by',
      'Primary Diagnosis', 'Floor Manager', 'Type of Payment', 'Remarks'], c.by('video_feedback'), function (r) {
      var s = c.snap(r);
      return [monthYear(r.d), dmy(r.d), s.bed, r.admn, r.name, s.consultant, s.ref_doctor, r.data.diagnosis, r.u, s.payment_cat, r.data.remarks];
    });
  }

  function campaign(c, title) {
    return log(title, ['S.No.', 'Floor', 'Month', 'Date of lead given', 'Patient name', 'IP No.', 'Admitting Doctor', 'Refferring Doctor', 'Type of Campaign',
      'Lead Given by', 'Lead given to whom'], c.by('lead_campaign'), function (r) {
      var s = c.snap(r);
      return [r.floor, monthYear(r.d), dmy(r.d), r.name, r.admn, s.consultant, s.ref_doctor, r.data.campaign, r.u, r.data.given_to];
    });
  }

  function homecare(c, title, withBy) {
    var head = ['S.No.', 'Floor', 'Month', 'Date of lead given', 'Patient name', 'IP No.', 'Admitting Doctor', 'Refferring Doctor', 'Type of service Required'];
    head = head.concat(withBy ? ['Lead given by', 'Lead given to whom'] : ['Lead given to whom']);
    return log(title, head, c.by('lead_homecare'), function (r) {
      var s = c.snap(r);
      var row = [r.floor, monthYear(r.d), dmy(r.d), r.name, r.admn, s.consultant, s.ref_doctor, r.data.service];
      return row.concat(withBy ? [r.u, r.data.given_to] : [r.data.given_to]);
    });
  }

  function training(c, title) {
    return log(title, ['S.No.', 'Floor', 'Month', 'Date of Training', 'Training subject', 'Training given by'], c.by('training'),
      function (r) { return [r.floor, monthYear(r.d), dmy(r.d), r.data.subject, r.data.given_by]; });
  }

  function damaDor(c) {
    return log('DAMA DOR', ['Sr No.', 'DOA', 'UHID No.', 'IPD No.', 'Patient Name', 'Consultant Name', 'Bed Details', 'Payment Mode', 'Diagnosis',
      'Counselling done by', 'DOD', 'DAMA/ DOR', 'Transfer to other hospital', 'Remarks'], c.by('dama_dor'), function (r) {
      var s = c.snap(r), p = c.p(r) || {};
      var stayed = r.data.outcome === 'Counselled and stayed';
      return [msDmy(p.admn_dt || s.admn_dt), r.umr, r.admn, r.name, s.consultant, s.bed + (s.ward ? ' (' + s.ward + ')' : ''), s.payment_cat, r.data.diagnosis,
        r.data.counselled_by, stayed ? '' : msDmy(p.dis_dt), r.data.type, r.data.destination,
        [r.data.reason, stayed ? 'Counselled and stayed' : '', r.data.remarks].filter(String).join(' · ')];
    });
  }

  function pcc(c) {
    var labels = ['Date', 'Patient Name', 'IP No', 'UMR No', 'Age/ Sex', 'Address', 'Area', 'A Type', 'Geography Tagging', 'Contact No', 'Occupation',
      'Next of Kin', 'Diagnosis', 'Treating Dr', 'Ref Dr', 'Pt Type', 'Special AC and above', 'Special Needs',
      'How can we deliver more than expected in this patient/ relatives', '>> 1', '>> 2', '>> 3', '>> 4', '>> 5', 'RMO POC', 'Billing POC',
      'TPA POC', 'Corporate POC', 'ICC person handling', 'Remarks by Med Admin/ Ops/ UH/ Consultant, etc'];
    return transposed('PCC', labels, c.by('pcc'), function (r) {
      var s = c.snap(r), p = c.p(r) || {}, d = r.data;
      return [dmy(r.d), r.name, r.admn, r.umr, ageSex(p), p.address, d.area, d.a_type, d.geo_tag, p.mobile, d.occupation, d.next_of_kin, d.diagnosis,
        s.consultant, s.ref_doctor, s.upgrade_type || s.payment_cat, s.ward_category, d.special_needs, d.deliver_more, d.action1, d.action2, d.action3,
        d.action4, d.action5, d.rmo_poc, d.billing_poc, d.tpa_poc, d.corporate_poc, r.u, d.remarks_admin];
    });
  }

  /* ---------- D: Daily Report ---------- */

  function census(c, settings) {
    var groups = settings.report_groups.map(function (g) { return g.name; });
    var days = c.days.filter(function (d) { return d && d.admissions; });
    var last = days[days.length - 1];
    var row = function (label, fn, mtd) { return [label].concat(days.map(fn)).concat([mtd || '']); };
    var cats = [['Cash', 'Cash'], ['Corporate Premium', 'Corporate Premium'], ['Corporate CGHS', 'Corporate CGHS'], ['SOCH', 'SOCH'],
      ['TPA Admissions', 'TPA'], ['Yojana', 'Yojana'], ['Clinical Research', 'Clinical Research']];
    var rows = [[], row('Date', function (d) { return dot(d.day); }, 'MTD'), [],
      row('Admission Details', function (d) { return pad(d.admissions.total); }, last ? last.lines.admissionRemark : '')];
    cats.forEach(function (ct) {
      var mtd = !last ? '' : ct[1] === 'Corporate CGHS' ? last.lines.cghsRemark : ct[1] === 'Yojana' ? last.lines.yojanaRemark : '';
      rows.push(row(ct[0], function (d) { return pad(d.admissions.cats[ct[1]]); }, mtd));
    });
    rows.push([]);
    rows.push(row('Bed Occupancy Report', function (d) { return pad(d.occupancy); }, ''));
    groups.forEach(function (g) {
      rows.push(row(g, function (d) { var x = d.lines.groups[g]; return x ? x.cell : ''; }, last && last.lines.groups[g] ? last.lines.groups[g].activity : ''));
    });
    return sheet(rows, [26].concat(days.map(function () { return 22; })).concat([90]));
  }

  function activityLines(c, settings) {
    var groups = settings.report_groups.map(function (g) { return g.name; });
    var rows = [['Activity line (one row per day and floor)'], ['Date', 'Floor', 'Census', 'Activity line']];
    c.days.forEach(function (d) {
      if (!d || !d.lines) return;
      groups.forEach(function (g) { var x = d.lines.groups[g]; if (x) rows.push([dmy(d.day), g, x.cell, x.activity]); });
    });
    return sheet(rows, [12, 14, 40, 140]);
  }

  function bedVacant(br, settings) {
    var head = 'Bed Ready List Date (' + (br.at ? msTime(br.at) : '') + ')';
    var rows = [['', head], ['', '', pad(br.total), 'Ready bed list', 'After discharge', 'Stay']];
    br.groups.forEach(function (g) {
      var list = function (a) { return a.length ? a.map(function (b) { return b.label; }).join('\n') : '0'; };
      rows.push(['', g.name, pad(g.stay), g.closed ? 'FLOOR CLOSED' : list(g.ready), g.closed ? 'FLOOR CLOSED' : list(g.after), pad(g.stay)]);
    });
    return sheet(rows, [2, 14, 8, 34, 34, 8], [{ s: { r: 0, c: 1 }, e: { r: 0, c: 5 } }]);
  }

  X.buildD = function (d) {
    var c = prep(d), wb = window.XLSX.utils.book_new();
    add(wb, 'Active Feedback', activeFeedback(c));
    add(wb, 'Bed Occupancy', census(c, d.settings));
    add(wb, 'Activity Line', activityLines(c, d.settings));
    add(wb, 'Bed Vacant', bedVacant(d.bedReady, d.settings));
    return wb;
  };

  /* ---------- R: Daily Reporting ---------- */

  function summarySheet(c) {
    var days = c.days.filter(function (d) { return d && d.summary; });
    var R = function (label, fn) { return [label].concat(days.map(function (d) { return fn ? fn(d.summary) : ''; })); };
    var rows = [[ 'Details' ].concat(days.map(function (d) { return dot(d.day); })), [],
      ['Active Feedback'], R('Total', function (s) { return s.active.total; }), R('Positive', function (s) { return s.active.pos; }),
      R('Negative', function (s) { return s.active.neg; }), R('Action taken Remarks'), [],
      ['Discharge FB'], R('Total', function (s) { return s.discharge.total; }), R('Positive', function (s) { return s.discharge.pos; }),
      R('Negative', function (s) { return s.discharge.neg; }), R('Others', function (s) { return s.discharge.others; }), [],
      ['Tablet FB'], R('Total', function (s) { return s.tablet.total; }), R('Positive', function (s) { return s.tablet.pos; }),
      R('Negative', function (s) { return s.tablet.neg; }), R('Remarks Action taken'), [],
      ['Night IPD &OPD '], R('Total', function (s) { return s.night.total; }), R('Positive', function (s) { return s.night.pos; }),
      R('Negative', function (s) { return s.night.neg; }), R('Remarks & Action Taken'), R('Others', function (s) { return s.night.others; }), [],
      ['Google Reviews'], R('Total', function (s) { return s.google.total; }), R('Positive', function (s) { return s.google.pos; }),
      R('Negative', function (s) { return s.google.neg; }), R('Remarks $ Action taken'), [],
      ['DAMA/ DOR'], R('Total ', function (s) { return s.dama.total; }), R('Avoidable Reason', function (s) { return s.dama.avoidable; }),
      R('Unavoidable Reasons', function (s) { return s.dama.unavoidable; }), R('Reason', function (s) { return s.dama.reasons.join('; '); }), [],
      ['LAMA'], R('Total ', function (s) { return s.lama.total; }), R('Avoidable Reason', function (s) { return s.lama.avoidable; }),
      R('Unavoidable Reasons', function (s) { return s.lama.unavoidable; }), [],
      ['108 Ambulance'], R('Total', function (s) { return s.ambulance.total; }), R('Remarks', function (s) { return s.ambulance.remarks; }), [],
      ['Care Coach'], R('Total ', function (s) { return s.careCoach.total; }), R('Today', function (s) { return s.careCoach.today; }),
      R('Tom Plan ', function (s) { return s.careCoach.tomorrow; }), [],
      R('Wow Moment', function (s) { return s.wow; }), R('Video Feedback', function (s) { return s.video; }),
      R('Succes Story Leads', function (s) { return s.success; }), R('Homecare Leads by ICC', function (s) { return s.homecare; }),
      R('Campaign Leads by ICC', function (s) { return s.campaign; }), R('Loyalty card', function (s) { return s.loyalty; }),
      R('DAMA/ DOR', function (s) { return s.damaCount; })];
    return sheet(rows, [26].concat(days.map(function () { return 11; })));
  }

  function dischargeFb(c) {
    return log('Discharge Feedback', ['S NO', 'DOA', 'UMR  NO', 'PATIENT NAME', 'Doctor Name', 'DOD', 'BED NO', 'ADDRESS', 'MOBILE', 'Feedback',
      'NPS (0-10)', 'Positive / Negative', 'Department', 'Action plan', 'Call done by'], c.by('discharge_call').filter(function (r) { return r.data.final === 'Y'; }), function (r) {
      var s = c.snap(r), p = c.p(r) || {}, d = r.data;
      var fb = d.feedback || '';
      if (r.s === 'failed' || !fb) fb = [d.outcome, fb].filter(String).join(': ');
      return [msDmy(p.admn_dt || s.admn_dt), r.umr, r.name, s.consultant, msDmy(p.dis_dt || s.dis_dt), s.bed, p.address, p.mobile, fb, d.nps,
        r.st || 'Others', r.dep, d.action_plan, d.called_by || r.u];
    }, [6, 12, 16, 24, 20, 12, 8, 30, 14, 50, 8, 12, 20, 30, 18]);
  }

  function nightIpd(c, day) {
    return log((day ? 'Day' : 'Night') + ' IPD Feedback', ['Sr. No', 'Date of Calling', (day ? 'Day' : 'Night') + ' IPD Date', 'Patient Name', 'Age/ Sex', 'Dr. Name', 'REFERING DOCTER', 'Diagnosis',
      'Bed Number  ICU/Ward', 'In Time (Emergency)', 'Out Time (Ward)', 'Feedback', 'Floor Manager Update  by', 'Re Assesment (Ward)', 'Remark'],
    c.by(day ? 'day_ipd' : 'night_ipd'), function (r) {
      var s = c.snap(r), p = c.p(r), d = r.data;
      return [dmy(r.d), msDmy(s.admn_dt), r.name, ageSex(p || s), s.consultant, s.ref_doctor, d.diagnosis, s.bed, d.in_time, d.out_time, d.feedback, r.u, d.reassessment, d.remark];
    });
  }

  function nightOpd(c, day) {
    return log((day ? 'Day' : 'Night') + ' OPD Feedbacks', ['Sr. No.', 'Calling Date', (day ? 'Day' : 'Night') + ' OPD Date', 'Patient Name', 'Age/ Sex', 'INFORMED  DR NAME', 'BILL AMOUNT', 'Diagnosis',
      'Bed Number  ICU/Ward', 'In Time (Emergency)', 'Out Time (ER)', 'LAMA/ OPD DISCHARGE', 'Feedback', 'FLOOR MANAGER', 'REMARKS', 'Contact No'],
    c.by(day ? 'day_opd' : 'night_opd'), function (r) {
      var d = r.data, m = d.manual || {};
      return [dmy(r.d), dmy(d.visit_date), m.name, m.age_sex, d.informed_dr, d.bill_amount, d.diagnosis, d.bed_area, d.in_time, d.out_time, d.disposition,
        d.feedback, r.u, d.remarks, m.contact];
    });
  }

  function tabletSheet(d) {
    var labels = d.ratingLabels.map(function (x) { return x[1]; });
    var rows = [['Tablet Feedbacks'], ['Sr.No.', 'Patient Name', 'UHID No.', 'IPD No.', 'Age/Gender', 'Admission Date', 'Discharge Date', 'Date of Suggestion',
      'Suggestions/Feedback', 'Dr. Name', 'Phone Number'].concat(labels)];
    d.tablet.slice().sort(function (a, b) { return a.ts - b.ts; }).forEach(function (t, i) {
      rows.push([i + 1, t.name, t.umr, t.admn, t.age_gender, dmy(t.admn_day), dmy(t.dis_day), msTime(t.ts), t.feedback, t.doctor, '']
        .concat(d.ratingLabels.map(function (x) { return t.ratings[x[0]] || 0; })));
    });
    return sheet(rows, [6, 24, 16, 14, 10, 12, 12, 16, 40, 20, 8].concat(labels.map(function () { return 12; })));
  }

  function wowR(c) {
    return log('WoW Moment', ['S.No.', 'Month', 'Date of Wow Moment', 'Patient Name', 'Diagnosis', 'AdmittIng Dr Name', 'Reff Dr', 'Category', 'Contact No.',
      'WoW Moment Description', 'Remarks', 'Floor Manager'], c.by('wow'), function (r) {
      var s = c.snap(r), p = c.p(r) || {};
      return [monthYear(r.d), dmy(r.d), r.name, r.data.diagnosis, s.consultant, s.ref_doctor, s.ward_category, p.mobile, r.data.celebration + ': ' + r.data.description,
        r.data.remarks, r.u];
    });
  }

  function lama(c) {
    return log('LAMA Tracker', ['Sr.No', 'Date of Admission', 'Date of Discharge', 'IP No', 'Patient Name', 'Admitting Doctor/Consultation By', 'Contact no',
      'Diagnosis', 'Duty MO/Nurse', 'Counselling By', 'Reason', 'Hospitral Name', 'Department', 'Discharge Type', 'Floor Manager'], c.by('lama'), function (r) {
      var d = r.data, m = d.manual || {};
      return [dmy(d.admission_date), dmy(d.lama_date), m.uhid || r.admn, m.name || r.name, d.admitting_dr, m.contact, d.diagnosis, d.duty_mo, d.counselled_by,
        d.reason, d.followup, d.area, 'LAMA', r.u];
    });
  }

  function roomUp(c, forms) {
    var def = forms.filter(function (f) { return f.kind === 'room_upgrade'; })[0];
    var labels = ['DATE', 'UHID / IP NO', 'NAME OF PATIENT', 'ADMITTING DOCTOR'].concat(def.fields.map(function (f) { return f.l; })).concat(['ENTRY DONE BY']);
    return transposed('Room upgradation', labels, c.by('room_upgrade'), function (r) {
      var s = c.snap(r);
      return [dmy(r.d), r.umr + ' / ' + r.admn, r.name, s.consultant].concat(def.fields.map(function (f) { return r.data[f.k]; })).concat([r.u]);
    });
  }

  function collected(c, d) {
    var rows = [['Daily Active Feedback'], ['Sr. No', 'Type of  Feedback', 'Feedback', 'Positive/Negative ', 'Department', 'Responsible HOD']];
    var n = 0;
    var push = function (type, text, st, dep) { rows.push([++n, type, text, st || 'Others', dep || '', c.hod(dep)]); };
    c.by('active_feedback').forEach(function (r) { push('Active feedback', (r.name ? 'Pt ' + r.name + ': ' : '') + r.data.feedback, r.st, r.dep); });
    c.by('discharge_call').filter(function (r) { return r.data.final === 'Y'; }).forEach(function (r) { push('Discharge feedback', r.data.feedback || r.data.outcome, r.st, r.dep); });
    c.by('night_ipd').forEach(function (r) { push('Night IPD feedback', r.data.feedback, r.st, r.dep); });
    c.by('night_opd').forEach(function (r) { push('Night OPD feedback', r.data.feedback, r.st, r.dep); });
    c.by('google_review').forEach(function (r) { push('Google review', (r.data.stars ? r.data.stars + ' Star: ' : '') + r.data.review, r.st, r.dep); });
    d.tablet.forEach(function (t) { push('Tablet feedback', t.feedback || ('Score ' + t.score), t.sentiment, ''); });
    return sheet(rows, [6, 18, 80, 12, 22, 22]);
  }

  function deptWise(counts) {
    var rows = [[], ['', '', 'Sr. No.', 'Department-wise Complaints', 'Count']];
    counts.departments.forEach(function (d, i) {
      rows.push(['', '', i + 1, d.name, d.total]);
      d.issues.forEach(function (x) { rows.push(['', '', '', x.issue, x.count]); });
    });
    return sheet(rows, [2, 2, 8, 50, 8]);
  }

  function totals(counts, month) {
    var rows = [['', 'Sr. No', 'Department', 'Count']];
    counts.departments.forEach(function (d, i) { rows.push(['', i + 1, d.name, d.total]); });
    var right = [['Feedback ' + month], ['Type of feedback', 'Total', 'Poisitive', 'Negative', 'suggestion', 'others']];
    Object.keys(counts.feedbackTotals).forEach(function (k) {
      var t = counts.feedbackTotals[k];
      right.push([k, t.total, t.pos, t.neg, t.suggestion, t.others]);
    });
    var a = counts.feedbackAll;
    right.push(['Total Feedback', a.total, a.pos, a.neg, a.suggestion, a.others]);
    right.forEach(function (r, i) {
      var row = rows[i + 3] = rows[i + 3] || ['', '', '', ''];
      while (row.length < 8) row.push('');
      rows[i + 3] = row.slice(0, 8).concat(r);
    });
    return sheet(rows, [2, 8, 30, 8, 2, 2, 2, 2, 22, 8, 10, 10, 10, 8]);
  }

  X.buildR = function (d, forms) {
    var c = prep(d), wb = window.XLSX.utils.book_new();
    add(wb, 'Summary', summarySheet(c));
    add(wb, 'Active Feedback', activeFeedback(c));
    add(wb, 'Discharge Feedback', dischargeFb(c));
    add(wb, 'Night IPD Feedback', nightIpd(c));
    add(wb, 'Night OPD Feedbacks', nightOpd(c));
    add(wb, 'Day IPD Feedback', nightIpd(c, true));                    // 5.5: same columns, 8 AM to 8 PM
    add(wb, 'Day OPD Feedbacks', nightOpd(c, true));
    add(wb, 'Tablet Feedbacks', tabletSheet(d));
    add(wb, 'Google Reviews', googleR(c));
    add(wb, 'Loyalty Card', loyalty(c, 'Loyalty Card'));
    add(wb, 'PCC', pcc(c));
    add(wb, 'WoW Moment', wowR(c));
    add(wb, 'Video Feedback', video(c, 'Video Feedback'));
    add(wb, 'Campaign Conversion', campaign(c, 'Campaign Conversion'));
    add(wb, 'Homecare lead', homecare(c, 'Homecare lead', true));
    add(wb, 'DAMA DOR', damaDor(c));
    add(wb, 'LAMA Tracker', lama(c));
    add(wb, 'Training Calendar', training(c, 'Training Calendar'));
    add(wb, 'Room upgradation ', roomUp(c, forms));
    add(wb, 'Colleted Sheet - ' + monthYear(d.from), collected(c, d));
    add(wb, 'DEPARTMENT WISE FEEDBACK', deptWise(d.counts));
    add(wb, 'Total feedback', totals(d.counts, monthYear(d.from)));
    return wb;
  };

  /* ---------- A: Floor Manager monthly ---------- */

  function dashboard(counts, month) {
    var x = counts.dashboard;
    var w = function (t) { return (x.wowTypes || {})[t] || 0; };
    var rows = [['ICC Dasboard'], ['S.No.', 'Measuring Component', 'Compliance '], ['', '', 'IP Count (Discharge)- ' + month],
      [1, 'Google Reviews', x.google], [2, 'PCC', x.pcc], [3, 'Wow Moments', x.wow],
      ['', '(a) New Born Celebration', w('New Born Celebration')], ['', '(b)  Birthday Celebration', w('Birthday Celebration')],
      ['', '(c) Wedding Anniversary Celebration', w('Wedding Anniversary Celebration')],
      ['', '(d) Critical Surgeries when gets Successful', w('Critical Surgeries when gets Successful')],
      ['', '(e) Last Chemo Celebration', w('Last Chemo Celebration')],
      [4, 'Loyalty cards distributed', x.loyalty], [5, 'Social media counts(video feedback)', x.video], [6, 'Homecare Conversion', x.homecare],
      [7, 'Campaign Conversion', x.campaign], [8, 'Training by FM', x.training], [9, 'DAMA', x.dama], [10, 'DOR', x.dor],
      [11, 'Any special activity (Like BLS, Special education etc)', x.special]];
    return sheet(rows, [6, 46, 22]);
  }

  function inventory(d) {
    var rows = [['Inventory ' + monthYear(d.from)]];
    var floors = {};
    d.inventory.forEach(function (r) { (floors[r.floor] = floors[r.floor] || []).push(r); });
    var order = d.settings.inventory_items || [];
    Object.keys(floors).forEach(function (f) {
      rows.push([]);
      rows.push([f]);
      rows.push(['S.No', 'PARTICULARS', 'OPENING', 'PATIENT USE', 'LAUNDRY', 'FLOOR STOCKS', 'CONDEMN', 'SEWING', 'TOTAL', 'DIFFERENCE', 'REMARKS', 'Indent']);
      floors[f].sort(function (a, b) { var i = order.indexOf(a.item), j = order.indexOf(b.item); return (i < 0 ? 999 : i) - (j < 0 ? 999 : j); })
        .forEach(function (r, i) {
          rows.push([i + 1, r.item, r.opening, r.patient_use, r.laundry, r.floor_stock, r.condemn, r.sewing, r.total, r.difference, r.remarks, r.indent]);
        });
    });
    if (!Object.keys(floors).length) rows.push(['No inventory saved for this month.']);
    return sheet(rows, [6, 30, 10, 12, 10, 12, 10, 10, 10, 12, 24, 12]);
  }

  X.buildA = function (d) {
    var c = prep(d), wb = window.XLSX.utils.book_new();
    add(wb, 'Summary', dashboard(d.counts, monthYear(d.from)));
    add(wb, 'Google Reviews', log('Google Reviews', ['S.No.', 'Floor', 'Month', 'Date of Google review', 'Patient Name', 'UMR No', 'IP No', 'Consultant', 'Bed',
      'Google review', 'Positive/ Negative', 'Floor Manager', 'Stars'],
      c.by('google_review'), function (r) { var s = c.snap(r); return [r.floor, monthYear(r.d), dmy(r.d), r.data.reviewer || r.name, r.umr || s.umr_no || '', r.admn || '',
        s.consultant || '', s.bed || '', r.data.review, r.st, r.u, r.data.stars]; }));
    add(wb, 'PCC', pcc(c));
    add(wb, 'Wow Moment', log('Wow Moment', ['S.No.', 'Floor', 'Date of Celebration', 'Type of Celebration', 'Patient Name', 'Dr. Name', 'Remarks'],
      c.by('wow'), function (r) { return [r.floor, dmy(r.d), r.data.celebration, r.name, c.snap(r).consultant, [r.data.description, r.data.remarks].filter(String).join(' · ')]; }));
    add(wb, 'Loyalty Cards Distributed', loyalty(c, 'Loyalty Cards Distributed'));
    add(wb, 'Video Feedbacks', video(c, 'Video Feedbacks'));
    add(wb, 'Homecare leads', homecare(c, 'Homecare leads', false));
    add(wb, 'Campaign conversion', campaign(c, 'Campaign conversion'));
    add(wb, 'Training', training(c, 'Training'));
    add(wb, 'DAMA DOR', damaDor(c));
    add(wb, 'Special activity done on floor', log('Special activity done on floor', ['S.No.', 'Floor', 'Month', 'Date', 'Description of special activity', 'Floor manager'],
      c.by('special_activity'), function (r) { return [r.floor, monthYear(r.d), dmy(r.d), r.data.description, r.u]; }));
    add(wb, 'Inventory', inventory(d));
    return wb;
  };

  X.fileName = function (which, d, branchName) {
    var m = monthYear(d.from);
    var names = { D: 'Daily Report', R: 'Daily Reporting', A: 'Floor Manager Monthly' };
    return 'MAHS ICC ' + names[which] + ' ' + m + (branchName ? ' - ' + branchName : '') + '.xlsx';
  };
  /* ================= Version 5.1: Daily Estimate sheet and Discharge TAT sheet ================= */

  /** Excel serial number (IST wall clock) for an epoch ms value. */
  function serial(ms) { return (Number(ms) + 5.5 * 3600000) / 86400000 + 25569; }

  /** Daily Estimate Sheet: the old column order (Address1 + Address2 are one Address column). */
  X.buildEstimate = function (d) {
    var head = ['Admn No', 'Umr No', 'Admn Dt', 'Patient Name', 'Age', 'Gender', 'Floor Name', 'Ward Name', 'Actual category',
      'Room Bed Name', 'Estimation', 'Pending', 'Net Bill', 'Deposit (Advance)', 'Admn Doctor', 'Referl', 'Patient Type', 'Contact No', 'Address', 'Payment Category'];
    var rows = [head];
    d.rows.forEach(function (r) {
      rows.push([r.admn_no, r.umr_no, r.admn_dt ? { t: 'n', v: serial(r.admn_dt), z: 'dd-mm-yyyy hh:mm' } : '', r.name, r.age, r.gender,
        r.floor, r.ward, r.actual_category, r.room_bed, r.na ? 'NA' : r.estimation, r.na ? '' : (r.pending ? 'Pending' : ''),
        r.net_bill === '' ? '' : { t: 'n', v: Number(r.net_bill), z: '#,##,##0' },
        r.deposit === '' ? '' : { t: 'n', v: Number(r.deposit), z: '#,##,##0' },
        r.consultant, r.ref_doctor, r.organisation, r.mobile, r.address, r.payment_cat || '']);
    });
    var wb = window.XLSX.utils.book_new();
    add(wb, 'Sheet1', sheet(rows, [12, 12, 16, 28, 7, 7, 12, 18, 16, 14, 26, 10, 12, 14, 26, 26, 24, 13, 40, 16]));
    return wb;
  };

  function tatTime(v, day) {
    if (v === 'N/A') return 'N/A';
    if (!v) return '';
    return { t: 'n', v: serial(v), z: msDay(v) === day ? 'hh:mm' : 'dd-mm hh:mm' };
  }
  function tatDur(min) {
    if (min === 'N/A') return 'N/A';
    if (min === '' || min === undefined || min === null) return '';
    return { t: 'n', v: min / 1440, z: '[h]:mm;-[h]:mm' };
  }

  /** Discharge Excel Sheet: one row per discharge, Sr No. starting again each day (the old layout). */
  X.buildTat = function (d, title) {
    var head = ['Sr No.', 'UHID No.', 'IPD No.', 'Patient Name', 'Consultant Name', 'Date Of Discharge', 'Bed Details', 'Payment Mode',
      'PLANNED/UNPLANNED', 'Order Given for Discharge By Consultant', 'Discharge Summary Uploaded By RMO', 'Clinically Discharge By Nursing',
      'Lab Discharge', 'LAB TAT', 'Pharmacy Discharge', 'Pharmacy TAT', 'Billing Discharge', 'BILLING TAT', 'TPA MAIL SENT', 'TPA TAT',
      'FINAL APPROVAL DONE', 'Physically Discharge', 'Standard TAT', 'Actual TAT', 'AVOIDABLE /NOT AVOIDABLE', 'Remarks'];
    var rows = [[title], head], sr = 0, lastDay = '';
    d.rows.forEach(function (r) {
      sr = r.dis_day === lastDay ? sr + 1 : 1;
      lastDay = r.dis_day;
      var day = r.dis_day;
      rows.push([sr, r.umr_no, r.admn_no, r.name, r.consultant, dot(day), r.bed, r.payment_mode, r.plan_type,
        tatTime(r.t_order, day), tatTime(r.t_summary, day), tatTime(r.t_clinical, day), tatTime(r.t_lab, day), tatDur(r.lab_tat),
        tatTime(r.t_pharmacy, day), tatDur(r.pharmacy_tat), tatTime(r.t_billing, day), tatDur(r.billing_tat),
        tatTime(r.t_tpa_mail, day), tatDur(r.tpa_tat), tatTime(r.t_final, day), tatTime(r.t_physical, day), r.std_tat,
        tatDur(r.actual_tat), r.avoidable, r.remarks]);
    });
    var wb = window.XLSX.utils.book_new();
    add(wb, 'Sheet1', sheet(rows, [6, 12, 12, 26, 26, 12, 9, 10, 12, 14, 14, 14, 10, 8, 10, 8, 10, 8, 10, 8, 12, 12, 9, 9, 14, 40],
      [{ s: { r: 0, c: 0 }, e: { r: 0, c: 25 } }]));
    return wb;
  };
  /* ================= Version 5.2: Emergency (ER) files ================= */

  function erTime(ms) {
    if (!ms) return '';
    return { t: 'n', v: serial(ms) % 1, z: 'h:mm AM/PM' };
  }
  function erAgeSex(v) { return [v.age, v.sex].filter(String).join('/'); }
  function erTat(v) { return typeof v.tat === 'number' ? v.tat : ''; }

  /** ER Footfall Tracker: the old columns, with the approved changes (Outcome and Bed apart, one Referred By). */
  X.buildErFootfall = function (d) {
    var head = ['Sr No', 'Date', 'ER In Time', 'Shift', 'Patient Name', 'Age', 'Sex', 'Contact No', 'MR No', 'IP No (if admitted)', 'Residency Area',
      'Arrival Mode', '108 Call No', 'Referred By (Doctor / Hospital)', 'How Patient Came to Know', 'Case Type', 'Diagnosis', 'Triage', 'MLC', 'Payer',
      'ER Duty Doctor', 'Consulting Doctor', 'Outcome', 'Bed No', 'ER Out Time', 'ER TAT (min)', 'LAMA / DAMA / Refer Reason', 'Counselling By',
      'Referred To (Hospital)', 'Bill Amount (₹)', 'Follow-up Call', 'Follow-up Feedback', 'Remarks', 'Feedback', 'Positive / Negative', 'Feedback By'];
    var rows = [['ER FOOTFALL TRACKER ' + monthYear(d.month + '-01') + ' (without SOCH and Chemo)'], head];
    // 5.5: SOCH and Chemo patients are not part of the footfall; they get their own sheets.
    d.rows.filter(function (v) { return v.grp !== 'SOCH' && v.grp !== 'Chemo'; }).forEach(function (v, i) {
      rows.push([i + 1, { t: 'n', v: Math.floor(serial(v.in_ts)), z: 'dd-mm-yyyy' }, erTime(v.in_ts), v.shift, v.name, v.age, v.sex, v.mobile, v.mr_no, v.admn_no,
        v.area, v.arrival_mode, v.call_108, v.referred_by, v.how_know, v.case_type, v.diagnosis, v.triage, v.mlc, v.payer, v.er_doctor, v.consultant,
        v.outcome, v.bed, erTime(v.out_ts), erTat(v), v.reason, v.counselled_by, v.referred_to, v.bill_amount === '' ? '' : Number(v.bill_amount),
        v.fu_status, v.fu_note, v.remarks, v.fb_text, v.fb_sentiment, v.fb_by]);
    });
    var wb = window.XLSX.utils.book_new();
    add(wb, 'ER FootFall Tracker', sheet(rows, [6, 11, 9, 7, 26, 6, 5, 13, 12, 12, 30, 18, 10, 26, 18, 18, 30, 10, 6, 14, 18, 24, 16, 8, 9, 8, 22, 16, 20, 10, 14, 30, 24, 40, 10, 18]));
    var V = window.Views, my = monthYear(d.month + '-01');
    var adm = function (v) { return ['Admitted - Ward', 'Admitted - ICU', 'Cath lab / OT'].indexOf(v.outcome) >= 0; };
    var all = d.rows.filter(function (v) { return v.grp !== 'SOCH' && v.grp !== 'Chemo'; });
    [['Day IPD', function (v) { return adm(v) && v.shift === 'Day'; }, 'ipd'], ['Night IPD', function (v) { return adm(v) && v.shift === 'Night'; }, 'ipd'],
      ['Day OPD', function (v) { return !adm(v) && v.outcome && v.shift === 'Day'; }, 'opd'], ['Night OPD', function (v) { return !adm(v) && v.outcome && v.shift === 'Night'; }, 'opd']]
      .forEach(function (x) { add(wb, x[0], erListSheet(all.filter(x[1]), V._erCols(x[2]), x[0].toUpperCase() + ' · ' + my)); });
    ['SOCH', 'Chemo'].forEach(function (g) {
      var list = d.rows.filter(function (v) { return v.grp === g; });
      add(wb, g + ' ER', erListSheet(list, V._erCols('ipd').filter(function (c) { return c[0] !== 'IP No'; }).concat([['IP No', 'admn_no']]), g + ' ER PATIENTS · ' + my));
    });
    return wb;
  };

  /** 5.5: one ER list sheet with the columns of ER > IPD / OPD (cols = [[heading, key or function], ...]). */
  function erListSheet(list, cols, title) {
    var rows = [[title], ['Sr No'].concat(cols.map(function (c) { return c[0]; }))];
    list.forEach(function (v, i) {
      rows.push([i + 1].concat(cols.map(function (c) {
        var x = typeof c[1] === 'function' ? c[1](v) : v[c[1]];
        if (c[1] === 'bill_amount' || c[1] === 'tat') return x === '' || x === undefined ? '' : Number(x);
        return x === undefined || x === null ? '' : x;
      })));
    });
    return sheet(rows, [6].concat(cols.map(function (c) { return /Feedback|Diagnosis|Remarks|Re-assessment|follow-up/i.test(c[0]) ? 30 : /Patient|Consultant|doctor|Referred/i.test(c[0]) ? 22 : 11; })));
  }
  X.buildErList = function (list, cols, title) {
    var wb = window.XLSX.utils.book_new();
    add(wb, title.slice(0, 31), erListSheet(list, cols, title));
    return wb;
  };

  /** 5.5: one plain table (ICC Records lists). */
  X.buildTable = function (sheetName, title, head, rows) {
    var aoa = [[title], head].concat(rows);
    var wb = window.XLSX.utils.book_new();
    add(wb, String(sheetName).replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31),
      sheet(aoa, head.map(function (x, i) { return i === 0 ? 6 : Math.min(36, Math.max(10, String(x).length + 2)); })));
    return wb;
  };

  /** ER Night Call Report (5.5 columns): Night IPD and Night OPD, each on its own sheet. */
  X.buildErNight = function (d) {
    var on = dot(d.day);
    var wb = window.XLSX.utils.book_new();
    add(wb, 'Night IPD', erListSheet(d.admissions, window.Views._erCols('ipd'), 'NIGHT IPD (ADMITTED FROM ER) 8 PM TO 8 AM ON ' + on));
    add(wb, 'Night OPD', erListSheet(d.opd, window.Views._erCols('opd'), 'NIGHT OPD (SENT HOME / LAMA / DAMA / REFERRED) 8 PM TO 8 AM ON ' + on));
    return wb;
  };

  /** LAMA Tracker: the old columns, every ER LAMA / DAMA / referred out of the month. */
  X.buildErLama = function (d) {
    var rows = [['LAMA TRACKER ' + d.month.slice(0, 4)], ['Sr.No', 'Date of Admission', 'Date of Discharge', 'IP No', 'Patient Name', 'Admitting Doctor/Consultation By',
      'Contact no', 'Diagnosis', 'Duty MO/Nurse', 'Counselling By', 'Reason', 'Hospitral Name', 'Department', 'Discharge Type', 'Floor Manager', 'Remarks']];
    var n = 0;
    d.rows.filter(function (v) { return ['LAMA', 'DAMA', 'Referred out'].indexOf(v.outcome) >= 0; }).forEach(function (v) {
      rows.push([++n, dot(msDay(v.in_ts)), dot(msDay(v.out_ts || v.in_ts)), v.mr_no || v.admn_no, v.name, v.consultant || v.er_doctor, v.mobile, v.diagnosis,
        v.er_doctor, v.counselled_by, v.reason, v.referred_to, 'EMR', v.outcome === 'Referred out' ? 'REFERRED' : v.outcome, v.updated_by || v.created_by,
        [v.fu_status, v.fu_note, v.remarks].filter(String).join(' · ')]);
    });
    var wb = window.XLSX.utils.book_new();
    add(wb, 'LAMA Tracker', sheet(rows, [6, 12, 12, 13, 26, 24, 13, 30, 18, 16, 34, 22, 10, 12, 14, 30], [{ s: { r: 0, c: 0 }, e: { r: 0, c: 13 } }]));
    return wb;
  };

  /* ================= Version 5.3: styled workbooks (ExcelJS) ================= */

  var NAVY = 'FF0B1F5C', LINE = 'FFD5DBE6', STRIPE = 'FFF3F5F9', TITLE = 'FF0B1F5C';
  var TONES = {
    'Positive': ['FF565700', 'FFF3F3DD'], 'Negative': ['FFC0262D', 'FFFDECEC'], '✓': ['FF565700', 'FFF3F3DD'], '✗': ['FFC0262D', 'FFFDECEC'],
    'Not OK': ['FFC0262D', 'FFFDECEC'], 'LAMA': ['FFC23300', 'FFFFF0EA'], 'DAMA': ['FFC23300', 'FFFFF0EA'], 'Pending': ['FFC23300', 'FFFFF0EA']
  };
  var thin = { style: 'thin', color: { argb: LINE } };
  var BORDER = { top: thin, left: thin, bottom: thin, right: thin };

  /** Cells of a SheetJS sheet as rows of {v, z} (number formats kept). */
  function readWs(ws) {
    var XL = window.XLSX;
    if (!ws['!ref']) return [];
    var r = XL.utils.decode_range(ws['!ref']), out = [];
    for (var R = 0; R <= r.e.r; R++) {
      var row = [];
      for (var C = 0; C <= r.e.c; C++) {
        var cell = ws[XL.utils.encode_cell({ r: R, c: C })];
        row.push(cell ? { v: cell.v === undefined ? '' : cell.v, z: cell.z } : { v: '' });
      }
      out.push(row);
    }
    return out;
  }
  function filled(row) { return row.filter(function (c) { return c.v !== '' && c.v !== null && c.v !== undefined; }).length; }

  /** Where the title rows end and the heading row is. */
  function shape(rows) {
    var t = 0;
    while (t < rows.length && t < 3 && filled(rows[t]) <= 1) t++;
    var hdr = -1;
    for (var i = t; i < Math.min(rows.length, t + 3); i++) if (filled(rows[i]) >= 2) { hdr = i; break; }
    return { titles: t, header: hdr };
  }

  function styleSheet(ews, rows, meta, ws) {
    var sh = shape(rows);
    var width = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 1);
    var cols = ws['!cols'] || [];
    ews.columns = Array.apply(null, Array(width)).map(function (_, i) { return { width: Math.max(4, Math.min(80, (cols[i] && cols[i].wch) || 12)) }; });
    var merges = (ws['!merges'] || []).slice();
    rows.forEach(function (r, R) {
      var er = ews.getRow(R + 1);
      r.forEach(function (c, C) {
        if (c.v === '' || c.v === null || c.v === undefined) return;
        var cell = er.getCell(C + 1);
        cell.value = c.v;
        if (c.z) cell.numFmt = c.z;
        else if (typeof c.v === 'number' && Math.abs(c.v) >= 1000 && Math.round(c.v) === c.v) cell.numFmt = '#,##0';
      });
    });
    // title band
    for (var T = 0; T < sh.titles; T++) {
      var tr = ews.getRow(T + 1);
      if (!filled(rows[T])) continue;
      if (width > 1 && !merges.some(function (m) { return m.s.r <= T && m.e.r >= T; })) merges.push({ s: { r: T, c: 0 }, e: { r: T, c: Math.min(width - 1, 11) } });
      tr.height = T === 0 ? 26 : 20;
      tr.eachCell(function (cell) { cell.font = { bold: true, size: T === 0 ? 14 : 11, color: { argb: TITLE } }; cell.alignment = { vertical: 'middle' }; });
    }
    merges.forEach(function (m) { try { ews.mergeCells(m.s.r + 1, m.s.c + 1, m.e.r + 1, m.e.c + 1); } catch (e) { /* overlapping: skip */ } });
    if (sh.header < 0) return { header: -1, dataRows: 0 };
    var H = sh.header + 1;
    var hr = ews.getRow(H);
    hr.height = 30;
    for (var C = 1; C <= width; C++) {
      var hc = hr.getCell(C);
      hc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
      hc.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      hc.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
      hc.border = BORDER;
    }
    var wide = ews.columns.map(function (c) { return c.width >= 28; });
    var dataRows = 0;
    for (var R = H + 1; R <= rows.length; R++) {
      var src = rows[R - 1];
      if (!filled(src)) continue;
      dataRows++;
      var er = ews.getRow(R);
      for (var C2 = 1; C2 <= width; C2++) {
        var cell = er.getCell(C2);
        cell.border = BORDER;
        cell.alignment = { vertical: 'top', wrapText: wide[C2 - 1], horizontal: typeof cell.value === 'number' ? 'right' : (String(cell.value).length <= 2 ? 'center' : 'left') };
        if ((R - H) % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } };
        var tone = TONES[String(cell.value)];
        if (tone) { cell.font = { bold: true, color: { argb: tone[0] } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tone[1] } }; }
      }
    }
    ews.views = [{ state: 'frozen', ySplit: H, xSplit: meta.freezeCols || 0, showGridLines: false }];
    var hdrCells = filled(rows[sh.header]);
    var mergedBelow = merges.some(function (m) { return m.e.r >= sh.header; });
    if (dataRows && hdrCells >= 3 && !mergedBelow) ews.autoFilter = { from: { row: H, column: 1 }, to: { row: H, column: width } };
    ews.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 }, printTitlesRow: H + ':' + H };
    ews.headerFooter = { oddFooter: '&L&8MAHS ICC · ' + meta.title + '&R&8Page &P of &N' };
    return { header: sh.header, dataRows: dataRows, headings: rows[sh.header].map(function (c) { return String(c.v || ''); }), rows: rows };
  }

  /** Summary sheet: one line per sheet with its rows and Positive / Negative counts, linked to the sheet. */
  function summarySheet53(ewb, info, meta) {
    var ws = ewb.addWorksheet('Summary', { properties: { tabColor: { argb: 'FFFF4001' } } });
    ws.columns = [{ width: 4 }, { width: 38 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 34 }];
    ws.views = [{ showGridLines: false }];
    ws.getCell('B2').value = meta.title;
    ws.getCell('B2').font = { bold: true, size: 18, color: { argb: NAVY } };
    ws.getCell('B3').value = [meta.branch, meta.period].filter(function (x) { return x; }).join(' · ');
    ws.getCell('B3').font = { size: 11, color: { argb: 'FF4A5672' } };
    ws.getCell('B4').value = 'Prepared ' + window.ICC.fmtDT(Date.now()) + (meta.by ? ' by ' + meta.by : '') + ' · MAHS ICC';
    ws.getCell('B4').font = { size: 9, color: { argb: 'FF7B869C' } };
    var tot = { rows: 0, pos: 0, neg: 0 };
    var lines = info.map(function (x) {
      var pos = 0, neg = 0, dep = {};
      if (x.header >= 0) {
        var pn = x.headings.map(function (hd, i) { return /positive|negative|type of feedback|sentiment/i.test(hd) ? i : -1; }).filter(function (i) { return i >= 0; })[0];
        var dc = x.headings.map(function (hd, i) { return /^department$/i.test(hd.trim()) ? i : -1; }).filter(function (i) { return i >= 0; })[0];
        x.rows.slice(x.header + 1).forEach(function (r) {
          if (pn !== undefined && r[pn]) { if (r[pn].v === 'Positive') pos++; if (r[pn].v === 'Negative') neg++; }
          if (dc !== undefined && r[dc] && r[dc].v && r[pn] && r[pn].v === 'Negative') dep[r[dc].v] = (dep[r[dc].v] || 0) + 1;
        });
      }
      var top = Object.keys(dep).sort(function (a, b) { return dep[b] - dep[a]; }).slice(0, 2).map(function (k) { return k + ' (' + dep[k] + ')'; }).join(', ');
      tot.rows += x.dataRows; tot.pos += pos; tot.neg += neg;
      return [x.name, x.dataRows, pos || '', neg || '', top];
    });
    // KPI band
    var k = [['Records', tot.rows], ['Positive', tot.pos], ['Negative', tot.neg], ['Positive %', tot.pos + tot.neg ? Math.round(tot.pos / (tot.pos + tot.neg) * 100) + '%' : '—']];
    k.forEach(function (x, i) {
      var c1 = ws.getRow(6).getCell(2 + i), c2 = ws.getRow(7).getCell(2 + i);
      c1.value = x[1]; c2.value = x[0];
      c1.font = { bold: true, size: 16, color: { argb: i === 2 && x[1] ? 'FFC0262D' : NAVY } };
      c2.font = { size: 9, color: { argb: 'FF4A5672' } };
      [c1, c2].forEach(function (c) { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF1F8' } }; c.alignment = { horizontal: 'center' }; });
    });
    ws.getRow(6).height = 26;
    var head = ['Sheet', 'Rows', 'Positive', 'Negative', 'Most negatives (department)'];
    var hr = ws.getRow(9);
    head.forEach(function (t, i) {
      var c = hr.getCell(2 + i); c.value = t;
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.border = BORDER;
      c.alignment = { vertical: 'middle', horizontal: i ? 'center' : 'left' };
    });
    hr.height = 22;
    lines.forEach(function (l, i) {
      var r = ws.getRow(10 + i);
      l.forEach(function (v, j) {
        var c = r.getCell(2 + j);
        c.value = j === 0 ? { text: v, hyperlink: "#'" + String(v).replace(/'/g, "''") + "'!A1" } : v;
        c.border = BORDER;
        if (j === 0) c.font = { color: { argb: 'FF0067B0' }, underline: true };
        if (j === 3 && v) c.font = { bold: true, color: { argb: 'FFC0262D' } };
        if (j === 2 && v) c.font = { color: { argb: 'FF565700' } };
        if (j > 0 && j < 4) c.alignment = { horizontal: 'center' };
        if (i % 2) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } };
      });
    });
    ws.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    return ws;
  }

  function b64ToBuf(b64) {
    var bin = atob(b64), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }

  function downloadBlob(buf, fileName) {
    var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  /**
   * Save a workbook built with the sheet builders above as a styled Excel file: title band, navy headings,
   * borders, stripes, frozen heading row, filter buttons, colours with meaning, print setup, and a Summary
   * sheet first. opts: {title, period, summary (default true), images: {sheet: [{row, col, b64}]}, freezeCols}.
   * If the styling library cannot load, the plain file is saved instead.
   */
  X.save = function (wb, fileName, opts) {
    opts = opts || {};
    var S0 = window.ICC.State;
    var meta = { title: opts.title || fileName.replace(/\.xlsx$/, ''), period: opts.period || '', freezeCols: opts.freezeCols || 0,
      branch: S0.boot && S0.boot.branch ? S0.boot.branch.name : '', by: S0.profile ? S0.profile.user.display_name : '' };
    return window.ICC.loadLib('exceljs').then(function (ExcelJS) {
      var ewb = new ExcelJS.Workbook();
      ewb.creator = 'MAHS ICC'; ewb.created = new Date();
      var hasSummary = wb.SheetNames[0] && /^summary$/i.test(wb.SheetNames[0].trim());
      var sheets = wb.SheetNames.map(function (name) {
        var ws = wb.Sheets[name], rows = readWs(ws), sh = shape(rows);
        var dataRows = sh.header < 0 ? 0 : rows.slice(sh.header + 1).filter(function (r) { return filled(r); }).length;
        return { name: name.slice(0, 31), src: name, ws: ws, rows: rows, header: sh.header, dataRows: dataRows,
          headings: sh.header < 0 ? [] : rows[sh.header].map(function (c) { return String(c.v || ''); }) };
      });
      if (opts.summary !== false && !hasSummary) summarySheet53(ewb, sheets, meta);    // first sheet
      sheets.forEach(function (x) {
        var ews = ewb.addWorksheet(x.name, { properties: { tabColor: { argb: NAVY } } });
        styleSheet(ews, x.rows, meta, x.ws);
        (opts.images && opts.images[x.src] || []).forEach(function (im) {
          try {
            var id = ewb.addImage({ buffer: b64ToBuf(im.b64), extension: 'png' });
            ews.addImage(id, { tl: { col: im.col + 0.1, row: im.row + 0.1 }, ext: { width: im.w || 120, height: im.h || 40 }, editAs: 'oneCell' });
            ews.getRow(im.row + 1).height = Math.max(ews.getRow(im.row + 1).height || 0, 34);
          } catch (e) { /* a broken picture is skipped */ }
        });
      });
      return ewb.xlsx.writeBuffer().then(function (buf) { downloadBlob(buf, fileName); return { styled: true }; });
    }).catch(function (e) {
      if (!window.XLSX) throw e;
      window.XLSX.writeFile(wb, fileName);
      window.ICC.toast('Saved without colours: ' + window.ICC.errText(e), true);
      return { styled: false };
    });
  };

  /** Fetch signature pictures in small batches: {id: base64}. */
  function fetchSigs(ids, onProgress) {
    var out = {}, list = ids.slice(), done = 0;
    function next() {
      if (!list.length) return Promise.resolve(out);
      var part = list.splice(0, 50);
      return window.ICC.Api.call('roundSigs', { ids: part }).then(function (d) {
        Object.keys(d.sigs).forEach(function (k) { out[k] = d.sigs[k]; });
        done += part.length;
        if (onProgress) onProgress(done, ids.length);
        return next();
      });
    }
    return next();
  }
  X.fetchSigs = fetchSigs;

  /** Signature pictures for the Active Feedback sheet (row = position in the sheet). */
  X.activeFeedbackImages = function (d, sigs) {
    var c = prep(d), out = [];
    c.by('active_feedback').forEach(function (r, i) {
      var b = r.data && r.data.sig && sigs[r.data.sig];
      if (b) out.push({ row: 2 + i, col: 23, b64: b, w: 105, h: 35 });
    });
    return out;
  };

  /** Floor round Excel with the signature pictures (one floor or all, one day or a range). */
  X.roundWorkbook = function (d, floor) {
    var XL = window.XLSX;
    var svc = d.config.services;
    var head = ['S.No.', 'Date', 'Floor', 'Bed', 'Patient Name', 'IP No', 'UMR No', 'Unit', 'Consultant'].concat(svc.map(function (x) { return x.l; }))
      .concat(['Bill explained', 'Remarks', 'Positive/Negative', 'Department', 'Relative', 'Relation', 'Signature', 'Resolved', 'Resolved remarks', 'Taken by', 'Time']);
    var title = 'Daily Patient Feedback (floor round)' + (floor ? ' · ' + floor : '') + ' · ' + (d.from === d.to ? dmy(d.from) : dmy(d.from) + ' to ' + dmy(d.to));
    var rows = [[title], head], images = [], sigCol = head.indexOf('Signature');
    d.rows.forEach(function (r, i) {
      var x = r.data || {}, s = x.snap || {}, skip = r.k === 'round_skip';
      rows.push([i + 1, dmy(r.d), r.floor, s.bed || '', r.name, r.admn, r.umr || s.umr_no || '', s.unit || '', s.consultant || '']
        .concat(svc.map(function (v) { return skip ? '' : okMark((x.services || {})[v.k]); }))
        .concat([skip ? '' : x.bill, skip ? (x.reason || 'No one in room') : (x.remarks || (x.bad && x.bad.length ? '' : 'All OK')), r.st || '', r.dep || '',
          x.signer || '', x.relation || '', '', x.resolved || '', x.resolved_remark || '', r.u, msTime(r.ts).slice(11)]));
      if (x.sig && d.sigs[x.sig]) images.push({ row: rows.length - 1, col: sigCol, b64: d.sigs[x.sig], w: 105, h: 35 });
    });
    var wb = XL.utils.book_new();
    add(wb, 'Floor round', sheet(rows, [6, 11, 12, 8, 24, 13, 13, 10, 22].concat(svc.map(function () { return 10; })).concat([9, 40, 12, 22, 20, 11, 16, 9, 28, 18, 8])));
    var name = 'Floor round ' + (floor || 'all floors') + ' ' + (d.from === d.to ? dmy(d.from) : dmy(d.from) + ' to ' + dmy(d.to)) + '.xlsx';
    return X.save(wb, name, { title: 'Daily Patient Feedback', period: d.from === d.to ? dmy(d.from) : dmy(d.from) + ' to ' + dmy(d.to), images: { 'Floor round': images }, freezeCols: 5 });
  };

  /** All feedback list (with the filters used) as Excel. */
  X.feedbackWorkbook = function (list, meta) {
    var XL = window.XLSX;
    var head = ['S.No.', 'Date', 'Type', 'Patient Name', 'IP No', 'UMR No', 'Bed', 'Floor', 'Unit', 'Feedback', 'Positive/Negative', 'Department', 'Resolved',
      'Resolved remarks', 'Complaint', 'Taken by'];
    var rows = [['All feedback · ' + dmy(meta.from) + ' to ' + dmy(meta.to)], head];
    list.forEach(function (r, i) {
      var d = r.data || {};
      var text = r.k === 'tablet' ? 'Score ' + d.score + (d.feedback ? ' · ' + d.feedback : '') : r.k === 'google_review' ? (d.review || '') : (d.feedback || d.outcome || '');
      rows.push([i + 1, dmy(r.d), meta.typeLabel[r._type] || r.k, r.name || d.reviewer || '', r.admn || '', r.umr || '', r._bed || '', r._floor || '', r._unit || '',
        text, r.st || '', r.dep || '', d.resolved || '', d.resolved_remark || '', d.cmp ? d.cmp + ' (' + (d.cs || 'open') + ')' : '', r.u || '']);
    });
    var wb = XL.utils.book_new();
    add(wb, 'Feedback', sheet(rows, [6, 11, 15, 24, 13, 13, 8, 12, 11, 60, 12, 22, 9, 30, 18, 18]));
    return X.save(wb, 'Feedback ' + dmy(meta.from) + ' to ' + dmy(meta.to) + '.xlsx', { title: 'All feedback', period: dmy(meta.from) + ' to ' + dmy(meta.to), freezeCols: 4 });
  };
})();
