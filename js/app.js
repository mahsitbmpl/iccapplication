/**
 * App shell: login / first start / password change, layout, branch switcher, routing.
 * Data shows from the device cache first, then refreshes from the server.
 */
(function () {
  'use strict';
  var I = window.ICC, h = I.h, S = I.State;
  var root = document.getElementById('app');

  /**
   * Version 5.3: the menu is grouped into sections; a section with several screens shows them as tabs.
   * Discharge calls keeps its own section (Reception works there). Upload sits on Home and in the top bar.
   */
  var FEEDBACK_PERMS = ['active_feedback', 'google_reviews', 'raise_complaints', 'close_complaints', 'view_dashboard'];
  var RECORD_PERMS = FEEDBACK_PERMS.concat(['discharge_calls', 'dama_dor_lama', 'inventory_training', 'leads', 'night_ipd_opd', 'room_upgrade',
    'wow_video_loyalty', 'pcc']);
  var SECTIONS = [
    { id: 'home', label: 'Home', ico: 'home', pages: [{ page: 'home', label: 'Home' }] },
    { id: 'patients', label: 'Patients', ico: 'patients', pages: [
      { page: 'patients', label: 'Patients' },
      { page: 'bedready', label: 'Bed Ready', perm: ['view_dashboard', 'active_feedback', 'manage_lists'] },
      { page: 'estimate', label: 'Estimate sheet', perm: 'estimate_sheet' },
      { page: 'tat', label: 'Discharge TAT', perm: 'discharge_tat' }] },
    { id: 'feedback', label: 'Feedback', ico: 'feedback', pages: [
      { page: 'round', label: 'Floor round', perm: 'active_feedback' },
      { page: 'feedback', label: 'All feedback', perm: FEEDBACK_PERMS },
      { page: 'greviews', label: 'Google reviews', perm: 'google_reviews' },
      { page: 'complaints', label: 'Complaints', perm: ['raise_complaints', 'close_complaints'] },
      { page: 'tablet', label: 'Discharge Feedback (Tablet)', perm: FEEDBACK_PERMS }] },
    { id: 'calls', label: 'Discharge Feedback Calls', short: 'Calls', ico: 'phone', pages: [{ page: 'calls', label: 'Discharge Feedback Calls', perm: 'discharge_calls' }] },
    { id: 'er', label: 'Emergency (ER)', short: 'ER', ico: 'er', pages: [{ page: 'er', label: 'Emergency (ER)', perm: 'er_register' }] },
    // 5.5: Dashboard and ICC Records have their own sections; Reports keeps the Excel downloads.
    { id: 'dashboard', label: 'Dashboard', ico: 'chart', pages: [{ page: 'dashboard', label: 'Dashboard', perm: 'view_dashboard' }] },
    { id: 'records', label: 'ICC Records', short: 'Records', ico: 'list', pages: [{ page: 'records', label: 'ICC Records', perm: RECORD_PERMS }] },
    { id: 'reports', label: 'Reports', ico: 'file', pages: [
      { page: 'exports', label: 'Excel', perm: 'download_excel' }] },
    { id: 'general', label: 'General', ico: 'clipboard', pages: [
      { page: 'general', label: 'Training & activities', perm: ['inventory_training', 'leads', 'night_ipd_opd', 'dama_dor_lama'] },
      { page: 'inventory', label: 'Inventory', perm: 'inventory_training' }] },
    { id: 'admin', label: 'Admin', ico: 'settings', pages: [
      { page: 'settings', label: 'Settings', perm: ['manage_lists', 'manage_departments'] },
      { page: 'users', label: 'Users', perm: 'manage_users' },
      { page: 'mail', label: 'Email', perm: 'mail_settings' },
      { page: 'health', label: 'Health', perm: 'manage_users' },
      { page: 'quality', label: 'Data quality' },
      { page: 'system', label: 'System / Audit', perm: 'manage_users' },
      { page: 'branches', label: 'Branches', superOnly: true }] }
  ];
  var EXTRA_PAGE_SECTION = { patient: 'patients', upload: 'home', tabletform: 'feedback' };
  var LAZY_PAGES = ['settings', 'users', 'branches', 'system'];
  function pageAllowed(pg) {
    if (pg.superOnly) return !!(S.profile && S.profile.user.is_super);
    return !pg.perm || [].concat(pg.perm).some(I.can);
  }
  function visibleSections() {
    return SECTIONS.map(function (sec) {
      return { id: sec.id, label: sec.label, short: sec.short, ico: sec.ico, pages: sec.pages.filter(pageAllowed) };
    }).filter(function (sec) { return sec.pages.length; });
  }
  function sectionOf(page) {
    var id = EXTRA_PAGE_SECTION[page];
    var hit = null;
    SECTIONS.forEach(function (sec) { if (sec.id === id || sec.pages.some(function (pg) { return pg.page === page; })) hit = hit || sec.id; });
    return hit;
  }

  var App = {
    init: function () {
      if (!window.ICC_CONFIG || /PASTE_YOUR/.test(window.ICC_CONFIG.API_URL)) return App.showConfigNeeded();
      if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
      window.addEventListener('hashchange', App.render);
      if (App.hodLink()) return;
      if (!S.token || !S.profile) return App.showLogin();
      if (S.profile.user.must_change) return App.showChangePassword(true);
      App.startBranch();
    },

    showConfigNeeded: function () {
      I.clear(root).appendChild(h('div', { class: 'auth' }, h('div', { class: 'card' },
        h('h2', null, 'Setup needed'),
        h('p', null, 'Open js/config.js and paste the Apps Script web app URL into API_URL, then reload.')), App.footer()));
    },

    /* ---------- auth screens ---------- */
    /** 5.4: password box with a show / hide eye, to check what was typed. */
    pw: function (input) {
      var btn = h('button', { type: 'button', class: 'pweye', 'aria-label': 'Show password', 'aria-pressed': 'false' }, I.icon('eye', 18));
      btn.addEventListener('click', function () {
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', show ? 'true' : 'false');
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        I.clear(btn).appendChild(I.icon(show ? 'eyeoff' : 'eye', 18));
        input.focus();
      });
      return h('span', { class: 'pwwrap' }, input, btn);
    },

    showLogin: function (msg) {
      var err = h('div');
      if (msg) err.appendChild(h('div', { class: 'msg warn' }, msg));
      var u = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', id: 'lg-user' });
      var p = h('input', { type: 'password', autocomplete: 'current-password', id: 'lg-pass' });
      var btn = h('button', { class: 'btn primary', type: 'submit', style: 'width:100%' }, 'Log in');
      var form = h('form', { onsubmit: function (e) {
        e.preventDefault();
        btn.disabled = true; btn.textContent = 'Logging in…'; I.clear(err);
        I.Api.call('login', { username: u.value, password: p.value }, { branch: false }).then(function (d) {
          if (d.needSetup) return App.showSetup();
          App.sessionStarted(d);
        }).catch(function (e) {
          err.appendChild(h('div', { class: 'msg err' }, I.errText(e)));
          btn.disabled = false; btn.textContent = 'Log in';
        });
      } }, h('label', { class: 'f' }, h('span', null, 'Username'), u), h('label', { class: 'f' }, h('span', null, 'Password'), App.pw(p)), err, btn);
      I.clear(root).appendChild(h('div', { class: 'auth' }, App.logo(), h('div', { class: 'card' }, form), App.footer()));
      setTimeout(function () { u.focus(); }, 30);
    },

    showSetup: function () {
      var err = h('div');
      var code = h('input', { type: 'text', autocapitalize: 'characters' });
      var p1 = h('input', { type: 'password', autocomplete: 'new-password' });
      var p2 = h('input', { type: 'password', autocomplete: 'new-password' });
      var btn = h('button', { class: 'btn primary', type: 'submit', style: 'width:100%' }, 'Set admin password');
      var form = h('form', { onsubmit: function (e) {
        e.preventDefault(); I.clear(err);
        if (p1.value !== p2.value) return err.appendChild(h('div', { class: 'msg err' }, 'The two passwords differ.'));
        btn.disabled = true;
        I.Api.call('setupAdmin', { setupCode: code.value, newPassword: p1.value }, { branch: false })
          .then(App.sessionStarted)
          .catch(function (e) { err.appendChild(h('div', { class: 'msg err' }, I.errText(e))); btn.disabled = false; });
      } },
        h('p', { class: 'small' }, 'First start. Enter the setup code shown in the Apps Script log after running setup(), and choose the admin password (8+ characters, letters and numbers).'),
        h('label', { class: 'f' }, h('span', null, 'Setup code'), code),
        h('label', { class: 'f' }, h('span', null, 'New admin password'), App.pw(p1)),
        h('label', { class: 'f' }, h('span', null, 'Repeat password'), App.pw(p2)), err, btn);
      I.clear(root).appendChild(h('div', { class: 'auth' }, App.logo(), h('div', { class: 'card' }, form), App.footer()));
    },

    showChangePassword: function (forced) {
      var err = h('div');
      var o = h('input', { type: 'password', autocomplete: 'current-password' });
      var p1 = h('input', { type: 'password', autocomplete: 'new-password' });
      var p2 = h('input', { type: 'password', autocomplete: 'new-password' });
      var btn = h('button', { class: 'btn primary', type: 'submit', style: 'width:100%' }, 'Save new password');
      var form = h('form', { onsubmit: function (e) {
        e.preventDefault(); I.clear(err);
        if (p1.value !== p2.value) return err.appendChild(h('div', { class: 'msg err' }, 'The two passwords differ.'));
        btn.disabled = true;
        I.Api.call('changePassword', { oldPassword: o.value, newPassword: p1.value }, { branch: false }).then(function (d) {
          S.profile = d.profile; I.Store.set('profile', d.profile);
          I.toast('Password changed');
          App.startBranch();
        }).catch(function (e) { err.appendChild(h('div', { class: 'msg err' }, I.errText(e))); btn.disabled = false; });
      } },
        h('p', { class: 'small' }, forced ? 'Please choose your own password before you start.' : 'Change your password.'),
        h('label', { class: 'f' }, h('span', null, forced ? 'Temporary password' : 'Current password'), App.pw(o)),
        h('label', { class: 'f' }, h('span', null, 'New password (8+ characters, letters and numbers)'), App.pw(p1)),
        h('label', { class: 'f' }, h('span', null, 'Repeat new password'), App.pw(p2)), err, btn,
        forced ? h('p', { class: 'small' }, h('a', { href: '#', onclick: function (e) { e.preventDefault(); App.logout(); } }, 'Log out')) : null);
      I.clear(root).appendChild(h('div', { class: 'auth' }, App.logo(), h('div', { class: 'card' }, form), App.footer()));
    },

    logo: function () {
      document.body.classList.add('authbg');
      return h('div', { class: 'logo' }, h('img', { src: 'img/logo.png', alt: 'Marengo Asia Hospitals', width: 190 }),
        h('span', { class: 'wordmark' }, 'MAHS ICC'), h('span', { class: 'tag' }, 'Internal Customer Care'));
    },

    footer: function () {
      return h('footer', { class: 'credit' }, 'Designed & Developed by IT Department, Marengo Asia Hospital, Surat');
    },

    sessionStarted: function (d) {
      S.token = d.token; S.profile = d.profile;
      I.Store.set('token', d.token); I.Store.set('profile', d.profile);
      if (d.profile.user.must_change) return App.showChangePassword(true);
      App.startBranch();
    },

    sessionEnded: function () {
      if (!S.token) return;
      S.token = ''; S.profile = null; S.boot = null; S.index = null; S.patients = {};
      I.swrClear();
      I.Store.clearAll(true);             // records saved offline wait for the same user to log in again
      App.showLogin('Your session has ended. Please log in again.');
    },

    mustChange: function () {
      if (S.profile) { S.profile.user.must_change = true; I.Store.set('profile', S.profile); }
      App.showChangePassword(true);
    },

    logout: function () {
      var waiting = I.Outbox.count();
      if (waiting && !App._logoutOk) {
        I.confirmBox('Records not sent yet', waiting + ' record' + (waiting > 1 ? 's were' : ' was') + ' saved on this device while offline and ' +
          (waiting > 1 ? 'are' : 'is') + ' not sent yet. Logging out deletes ' + (waiting > 1 ? 'them' : 'it') + ' from this device.\n\nStay logged in and connect to the internet to send ' + (waiting > 1 ? 'them' : 'it') + '.',
          'Log out and delete').then(function (yes) { if (yes) { App._logoutOk = true; App.logout(); App._logoutOk = false; } });
        return;
      }
      var token = S.token;
      I.Api.call('logout', { token: token }, { branch: false }).catch(function () {});
      S.token = ''; S.profile = null; S.boot = null; S.index = null; S.patients = {};
      I.swrClear();
      I.Store.clearAll();                 // patient data never stays on a shared device
      App.showLogin();
    },

    /* ---------- branch ---------- */
    startBranch: function () {
      var ids = Object.keys(S.profile.branches || {});
      if (!ids.length) {
        I.clear(root).appendChild(h('div', { class: 'auth' }, App.logo(), h('div', { class: 'card' },
          h('p', null, 'Your account has no branch yet. Ask the Admin to give you access.'),
          h('button', { class: 'btn', onclick: App.logout }, 'Log out')), App.footer()));
        return;
      }
      if (ids.indexOf(S.branchId) < 0) { S.branchId = ids[0]; I.Store.set('branchId', S.branchId); }
      S.boot = I.Store.get('boot.' + S.branchId, null);
      I.Store.del('index.' + S.branchId);                     // 5.5: the patient list has a new column (doctor department)
      S.index = I.Store.get('index3.' + S.branchId, null);
      S.patients = {};
      App.renderShell();
      App.refreshBranch();
    },

    /**
     * One call on opening: settings, upload status and the patient list (only the changes
     * since this device's copy). Screens show the cached copy first, then re-render if needed.
     */
    refreshBranch: function () {
      var bid = S.branchId;
      App.setRefreshing(true);
      return I.Api.call('bootstrap', { indexVersion: S.index ? S.index.version : '' }).then(function (boot) {
        if (bid !== S.branchId) return;
        var ix = boot.index;
        delete boot.index;
        var changed = !S.boot || S.boot.dataVersion !== boot.dataVersion;
        S.boot = boot; I.Store.set('boot.' + bid, boot);
        App.checkVersions(boot.appVersion);
        if (boot.todo) { I.swrSeed('todo', {}, boot.todo); App.setBadges(boot.todo); }
        App.prefetchScreens();
        I.Outbox.flush();
        if (App.callsOnly()) { if (changed) App.render(); return; }
        var res = I.applyIndex(ix);
        if (res === 'need-full') return App.refreshIndex(true).then(function () { App.render(); });
        if (changed || res) App.render();
      }).catch(function (e) {
        if (e.code !== 'SESSION') I.toast(I.errText(e), true);
      }).then(function () { App.setRefreshing(false); });
    },

    /** After start, quietly load the screens this user opens most, so they open at once. */
    prefetchScreens: function () {
      if (App._prefetched === S.branchId) return;
      App._prefetched = S.branchId;
      var list = [];
      if (I.can('discharge_calls')) list.push(['callList', { from: new Date(Date.now() + 5.5 * 3600000 - 2 * 86400000).toISOString().slice(0, 10), to: new Date(Date.now() + 5.5 * 3600000 - 2 * 86400000).toISOString().slice(0, 10) }]);
      if (I.can('view_dashboard') || I.can('active_feedback') || I.can('manage_lists')) list.push(['bedReady', {}]);
      if (I.can('raise_complaints') || I.can('close_complaints')) list.push(['complaintBoard', {}]);
      if (I.can('view_dashboard')) list.push(['dayReport', { day: new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10) }]);
      setTimeout(function () { I.prefetch(list); }, 2500);
    },

    /** The app (GitHub) and the server (Apps Script) must be the same version, or new screens fail. */
    checkVersions: function (server) {
      var app = window.ICC_CONFIG.APP_VERSION || '';
      var old = document.getElementById('verwarn');
      if (old) old.parentNode.removeChild(old);
      var mm = function (v) { return v.split('-')[0].split('.').slice(0, 2).join('.'); };
      if (!server || mm(server) === mm(app)) return;
      var main = document.getElementById('main');
      if (!main || !I.can('manage_users')) return;
      main.parentNode.insertBefore(h('div', { id: 'verwarn', class: 'msg warn', style: 'margin:12px 16px 0' },
        'The server (Apps Script) runs version ' + server.split('-')[0] + ' but the app is ' + app.split('-')[0] +
        '. Paste all new .gs files, then Deploy → Manage deployments → pencil → Version: New version → Deploy.'), main);
    },

    /** Reception (role) works only on the Calls page and gets no patient list. */
    callsOnly: function () {
      var e = S.profile && S.profile.branches ? S.profile.branches[S.branchId] : null;
      return !!(e && e.role === 'Reception' && !S.profile.user.is_super);
    },

    refreshIndex: function (force) {
      var bid = S.branchId;
      if (App.callsOnly()) return Promise.resolve(false);
      var have = S.index && !force ? S.index.version : '';
      return I.Api.call('searchIndex', { version: have }).then(function (ix) {
        if (bid !== S.branchId) return false;
        var res = I.applyIndex(ix);
        if (res === 'need-full') return App.refreshIndex(true);
        return res;
      });
    },

    /** Called after any save that changes data: refresh index quietly. */
    dataChanged: function () {
      return App.refreshIndex().then(function (changed) {
        if (changed && ['home', 'patients'].indexOf(I.route().page) >= 0) App.render();
      }).catch(function () {});
    },

    setRefreshing: function (on) {
      var el = document.getElementById('refreshing');
      if (el) el.textContent = on ? 'Updating…' : '';
    },

    renderShell: function () {
      document.body.classList.remove('authbg');
      var p = S.profile;
      var entry = p.branches[S.branchId];
      var multi = Object.keys(p.branches).length > 1;
      function branchControl() {
        if (!multi) return h('span', { class: 'branchname' }, I.icon('branches', 15), entry.name);
        var sel = h('select', { 'aria-label': 'Branch', onchange: function () {
          S.branchId = sel.value; I.Store.set('branchId', S.branchId); I.go('home'); App.startBranch();
        } });
        Object.keys(p.branches).forEach(function (id) {
          sel.appendChild(h('option', { value: id, selected: id === S.branchId ? 'selected' : null }, p.branches[id].name));
        });
        return h('label', { class: 'branchsel' }, I.icon('branches', 15), sel);
      }
      var callsOnly = App.callsOnly();
      var secs = callsOnly ? [{ id: 'calls', label: 'Discharge Feedback Calls', short: 'Calls', ico: 'phone', pages: [{ page: 'calls' }] }] : visibleSections();
      var nav = h('nav', { class: 'navlist', 'aria-label': 'Main' });
      secs.forEach(function (sec) {
        nav.appendChild(h('a', { href: '#/' + sec.pages[0].page, 'data-sec': sec.id }, I.icon(sec.ico), h('span', null, sec.label)));
      });
      var initials = String(p.user.display_name || p.user.username).split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase();
      var side = h('aside', { class: 'sidenav' },
        h('a', { class: 'side-brand', href: '#/home' }, h('span', { class: 'markwrap' }, h('img', { src: 'img/mark.png', alt: '', width: 28, height: 28 })),
          h('span', null, h('span', { class: 'wordmark' }, 'MAHS ICC'), h('span', { class: 'tagline' }, 'Internal Customer Care'))),
        h('div', { class: 'brandline' }),
        nav,
        h('div', { class: 'side-user' }, h('span', { class: 'avatar' }, initials),
          h('span', { class: 'who' }, h('b', null, p.user.display_name), h('span', null, entry.role)),
          h('button', { class: 'iconbtn', title: 'Log out', 'aria-label': 'Log out', onclick: App.logout }, I.icon('logout'))));
      // Phone bottom bar: Home, Patients, Feedback, ER, More.
      var bottom = h('nav', { class: 'bottomnav', 'aria-label': 'Main' });
      if (!callsOnly) {
        var mainIds = ['home', 'patients', 'feedback', 'er'];
        secs.filter(function (sec) { return mainIds.indexOf(sec.id) >= 0; }).forEach(function (sec) {
          bottom.appendChild(h('a', { href: '#/' + sec.pages[0].page, 'data-sec': sec.id }, I.icon(sec.ico, 20), h('span', null, sec.short || sec.label)));
        });
        bottom.appendChild(h('a', { href: '#/more', 'data-sec': 'more' }, I.icon('more', 20), h('span', null, 'More')));
      }
      var outPill = h('button', { class: 'outpill hidden', id: 'outpill', title: 'Saved on this device, waiting for the network', onclick: function () { I.Outbox.flush(); } });
      function showOut() {
        var n = I.Outbox.count();
        outPill.classList.toggle('hidden', !n);
        I.clear(outPill).appendChild(I.icon('cloudoff', 15));
        outPill.appendChild(document.createTextNode(n + ' waiting to send'));
      }
      I.Outbox.listeners = [showOut];
      showOut();
      setTimeout(function () { if (App._lastTodo) App.setBadges(App._lastTodo); }, 0);
      var main = h('main', { class: 'main', id: 'main' });
      App.touchNav(main);
      var top = h('header', { class: 'topbar' },
        h('a', { class: 'top-brand', href: '#/home' }, h('img', { src: 'img/mark.png', alt: '', width: 26, height: 26 }), h('span', { class: 'wordmark' }, 'MAHS ICC')),
        branchControl(),
        h('span', { id: 'refreshing', class: 'refreshing' }),
        h('span', { class: 'spacer' }),
        outPill,
        !callsOnly && I.can('upload') ? h('a', { class: 'btn small topupload', href: '#/upload', title: 'Upload HIS files' }, I.icon('upload', 15), h('span', null, 'Upload')) : null,
        h('button', { class: 'iconbtn top-logout', title: 'Log out', 'aria-label': 'Log out', onclick: App.logout }, I.icon('logout')));
      I.clear(root).appendChild(h('div', { class: 'shell' }, side,
        h('div', { class: 'mainwrap' }, h('div', { class: 'brandline top-line' }), top, main, App.footer()), bottom));
      App.render();
    },

    /** HOD private link from a complaint mail: its own page, no login. */
    hodLink: function () {
      var m = location.hash.match(/^#\/hod\/(.+)$/);
      if (!m) return false;
      document.body.classList.add('authbg');
      window.HodPage.render(root, m[1].split('/'));
      return true;
    },

    render: function () {
      if (App.hodLink()) return;
      var main = document.getElementById('main');
      if (!main) return;
      var r = I.route();
      var sec = r.page === 'more' ? 'more' : sectionOf(r.page);
      document.querySelectorAll('[data-sec]').forEach(function (a) { a.classList.toggle('active', a.getAttribute('data-sec') === sec); });
      // 5.4: Settings, Users, Branches and System are in a second file, fetched the first time one is opened.
      if (!window.Views[r.page] && LAZY_PAGES.indexOf(r.page) >= 0) {
        I.clear(main).appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Opening…'));
        I.loadLib('more').then(function () { if (I.route().page === r.page) App.render(); })
          .catch(function (e) { I.clear(main).appendChild(h('div', { class: 'msg err' }, I.errText(e))); });
        return;
      }
      var view = window.Views[r.page] || window.Views.home;
      if (App.callsOnly()) view = window.Views.calls;           // Reception opens only the Calls page
      I.clear(main);
      if (!S.boot) { main.appendChild(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' Loading branch…')); return; }
      // Section tabs (for example Feedback: Floor round, All feedback, Google reviews, Complaints, Tablet feedback)
      var cur = App.callsOnly() ? null : visibleSections().filter(function (x) { return x.id === sec; })[0];
      // 5.7: the patient fills the Discharge Feedback (Tablet) form full screen (no menus).
      document.body.classList.toggle('kiosk', r.page === 'tabletform' && !App.callsOnly());
      if (cur && cur.pages.length > 1 && r.page !== 'patient' && r.page !== 'tabletform') {
        var tabs = h('nav', { class: 'sectabs', 'aria-label': cur.label });
        cur.pages.forEach(function (pg) {
          tabs.appendChild(h('a', { href: '#/' + pg.page, class: pg.page === r.page ? 'on' : null, 'aria-current': pg.page === r.page ? 'page' : null }, pg.label));
        });
        main.appendChild(tabs);
      }
      try { view(main, r.arg); } catch (e) { main.appendChild(h('div', { class: 'msg err' }, 'Screen error: ' + I.errText(e))); console.error(e); }
      window.scrollTo(0, 0);
    }
  };

  App.sections = visibleSections;

  /**
   * 5.4 on tablets and phones: swipe left / right to the next or previous tab of the section,
   * and pull down at the top of a screen to refresh it.
   */
  App.touchNav = function (main) {
    var x0 = 0, y0 = 0, t0 = 0, active = false, atTop = false;
    var pull = h('div', { class: 'pullhint' }, 'Release to refresh');
    function skip(el) {
      for (; el && el !== main; el = el.parentNode) {
        if (/^(INPUT|TEXTAREA|SELECT|CANVAS)$/.test(el.tagName)) return true;
        if (el.scrollWidth > el.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;   // a sideways list
      }
      return false;
    }
    main.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1 || skip(e.target)) { active = false; return; }
      active = true; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); atTop = window.scrollY <= 0;
    }, { passive: true });
    main.addEventListener('touchmove', function (e) {
      if (!active || !atTop) return;
      var dy = e.touches[0].clientY - y0;
      if (dy > 90 && Math.abs(e.touches[0].clientX - x0) < 60) { if (!pull.parentNode) main.insertBefore(pull, main.firstChild); }
      else if (pull.parentNode) pull.remove();
    }, { passive: true });
    main.addEventListener('touchend', function (e) {
      if (!active) return;
      active = false;
      var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (pull.parentNode) {
        pull.remove();
        I.swrClear(); S.patients = {};
        I.toast('Refreshing…');
        App.refreshIndex().catch(function () {}).then(function () { App.render(); });
        return;
      }
      if (Date.now() - t0 > 600 || Math.abs(dx) < 90 || Math.abs(dy) > Math.abs(dx) / 2) return;
      var tabs = Array.prototype.slice.call(main.querySelectorAll('.sectabs a'));
      var i = tabs.map(function (a) { return a.classList.contains('on'); }).indexOf(true);
      if (i < 0) return;
      var next = tabs[dx < 0 ? i + 1 : i - 1];
      if (next) location.hash = next.getAttribute('href');
    }, { passive: true });
  };

  /** 5.4: bigger text on this device (More → Text size). */
  App.applyTextSize = function () {
    document.documentElement.classList.toggle('bigtext', I.Store.get('textsize', '') === 'large');
  };
  App.applyTextSize();
  /** 5.4: counts on the menu (Feedback: negative feedback not resolved), so nobody opens a screen just to check. */
  App.setBadges = function (todo) {
    App._lastTodo = todo;
    var n = todo ? todo.negOpen || 0 : 0;
    document.querySelectorAll('[data-sec="feedback"]').forEach(function (a) {
      var b = a.querySelector('.navcount');
      if (!n) { if (b) b.remove(); return; }
      if (!b) { b = h('span', { class: 'navcount' }); a.appendChild(b); }
      b.textContent = n > 99 ? '99+' : String(n);
      b.setAttribute('aria-label', n + ' negative feedback not resolved');
    });
  };
  window.App = App;
  document.addEventListener('DOMContentLoaded', App.init);
})();
