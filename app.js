(function () {
  'use strict';
  var CFG = window.EDU_CONFIG || {};
  var SUBJECTS = [
    { id: 'math', label: 'Math' }, { id: 'science', label: 'Science' },
    { id: 'languages', label: 'Languages' }, { id: 'history', label: 'History' }, { id: 'other', label: 'Other' }
  ];
  var CHANNELS = [{ id: 'general', label: 'General' }].concat(SUBJECTS);
  var VIEWS = ['videos', 'library', 'chat', 'quizzes'];
  var $ = function (id) { return document.getElementById(id); };

  var sb = null, session = null, profile = null, authMode = 'signin';
  var state = {
    videos: [], docs: [], msgs: [], notices: [], noticesError: '', showAllNotices: false,
    loaded: { videos: false, docs: false, msgs: false },
    vSub: 'all', dSub: 'all', channel: 'general', view: 'videos'
  };
  var busy = { v: false, d: false, c: false, a: false };
  var stickBottom = true;

  /* ---------- helpers ---------- */
  function h(tag, props) {
    var e = document.createElement(tag), k, kids = Array.prototype.slice.call(arguments, 2);
    if (props) {
      for (k in props) {
        var v = props[k];
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
        else if (v === true) e.setAttribute(k, '');
        else if (v !== false && v != null) e.setAttribute(k, v);
      }
    }
    kids.forEach(function flat(c) {
      if (Array.isArray(c)) return c.forEach(flat);
      if (c == null || c === false) return;
      e.append(c.nodeType ? c : document.createTextNode(String(c)));
    });
    return e;
  }
  function uid() { return session && session.user ? session.user.id : null; }
  function isTeacher() { return !!(profile && profile.role === 'teacher'); }
  function say(id, text, isErr) { var n = $(id); n.textContent = text || ''; n.className = 'msg' + (isErr ? ' err' : ''); }
  function banner(text) { var b = $('banner'); b.textContent = text || ''; b.hidden = !text; }
  function subLabel(id) {
    var s = CHANNELS.filter(function (x) { return x.id === id; })[0];
    return s ? s.label : 'Other';
  }
  function subClass(id) { return 's-' + (SUBJECTS.some(function (s) { return s.id === id; }) ? id : 'other'); }
  function ago(iso) {
    var ts = Date.parse(iso);
    if (isNaN(ts)) return '';
    var s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    if (s < 604800) return Math.floor(s / 86400) + ' d ago';
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function size(b) { if (!b) return ''; return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1) + ' MB'; }
  function ytId(raw) {
    var u, t = String(raw || '').trim();
    if (!t) return null;
    try { u = new URL(t); } catch (e) { try { u = new URL('https://' + t); } catch (e2) { return null; } }
    var host = u.hostname.replace(/^(www|m|music)\./, ''), id = null, m;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else { m = u.pathname.match(/^\/(embed|shorts|live|v)\/([\w-]{11})/); if (m) id = m[2]; }
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  }
  function errText(err) {
    var m = String((err && err.message) || '').toLowerCase();
    if (m.indexOf('row-level security') >= 0 || (err && err.code === '42501')) return 'You don’t have permission to do that.';
    if (m.indexOf('exceeded the maximum') >= 0 || m.indexOf('too large') >= 0) return 'That file is over 32 MB.';
    if (m.indexOf('mime') >= 0) return 'Only PDF files can be added here.';
    if (m.indexOf('jwt') >= 0 || m.indexOf('expired') >= 0) return 'Your sign-in expired. Sign in again.';
    return 'That didn’t go through. Try again in a moment.';
  }
  function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }
  function initials(name) {
    var p = String(name || '?').trim().split(/\s+/);
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function removeBtn(onConfirm) {
    var b = h('button', { type: 'button', class: 'quiet', text: 'Remove' }), armed = false, t;
    b.addEventListener('click', function () {
      if (!armed) {
        armed = true; b.textContent = 'Confirm remove'; b.className = 'quiet warn';
        t = setTimeout(function () { armed = false; b.textContent = 'Remove'; b.className = 'quiet'; }, 4000);
        return;
      }
      clearTimeout(t); b.disabled = true;
      onConfirm().catch(function () { b.disabled = false; b.textContent = 'Remove'; b.className = 'quiet'; });
    });
    return b;
  }
  function chips(box, items, current, pick) {
    box.replaceChildren.apply(box, items.map(function (it) {
      return h('button', { type: 'button', class: 'chip' + (it.id === current ? ' on' : ''), 'aria-pressed': String(it.id === current), text: it.label, onclick: function () { pick(it.id); } });
    }));
  }
  function emptyBox(title, body) { return h('div', { class: 'empty' }, h('b', { text: title }), h('span', { text: body })); }
  function authorName(row) { return row && row.author && row.author.display_name ? row.author.display_name : ''; }

  /* ---------- views ---------- */
  function showView(v) {
    if (VIEWS.indexOf(v) < 0) v = 'videos';
    state.view = v;
    VIEWS.forEach(function (n) {
      $('panel-' + n).hidden = n !== v;
      $('tab-' + n).setAttribute('aria-selected', String(n === v));
      $('tab-' + n).tabIndex = n === v ? 0 : -1;
    });
    if (v === 'quizzes') window.renderEduQuizzes(sb,session,isTeacher());
    if (v === 'chat') { stickBottom = true; renderChat(); if (session) loadMessages(); }
  }
  function go(v) { try { history.replaceState(null, '', '#' + v); } catch (e) { location.hash = v; } showView(v); }
  document.querySelector('.tabs').addEventListener('click', function (e) {
    var b = e.target.closest('.tab'); if (b) go(b.getAttribute('data-view'));
  });
  document.querySelector('.tabs').addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    var i = VIEWS.indexOf(state.view) + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1);
    var v = VIEWS[i % VIEWS.length]; go(v); $('tab-' + v).focus();
  });
  window.addEventListener('hashchange', function () { showView((location.hash || '').replace('#', '')); });

  /* ---------- renderers ---------- */
  function renderVideos() {
    chips($('v-chips'), [{ id: 'all', label: 'All' }].concat(SUBJECTS), state.vSub, function (id) { state.vSub = id; renderVideos(); });
    var g = $('vgrid');
    $('n-videos').textContent = state.videos.length;
    if (!state.loaded.videos) { g.replaceChildren(emptyBox('Loading videos…', 'Shared lessons appear here in a moment.')); return; }
    var list = state.videos.filter(function (v) { return /^[\w-]{11}$/.test(v.video_id || '') && (state.vSub === 'all' || v.subject === state.vSub); });
    if (!list.length) {
      g.replaceChildren(emptyBox(state.vSub === 'all' ? 'No videos yet' : 'No ' + subLabel(state.vSub) + ' videos yet',
        isTeacher() ? 'Use “Post a YouTube video” above to add the first lesson.' : 'Your teacher will add lessons here.'));
      return;
    }
    g.replaceChildren.apply(g, list.map(function (v) {
      var href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.video_id);
      var thumb = h('a', { class: 'vthumb', href: href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Watch ' + String(v.title || 'video') + ' on YouTube' });
      thumb.innerHTML = '<svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="28" fill="currentColor"/><path d="M24 19l18 11-18 11z" fill="var(--tint)"/></svg>';
      thumb.append(h('span', { class: 'tl', text: subLabel(v.subject) }), h('span', { class: 'tr', text: 'youtube.com ↗' }));
      var who = authorName(v);
      return h('article', { class: 'vcard ' + subClass(v.subject) },
        thumb,
        h('div', { class: 'vbody' },
          h('h3', { text: v.title || 'Untitled video' }),
          v.note ? h('p', { class: 'note', text: v.note }) : null,
          h('div', { class: 'meta' },
            h('span', { text: (who ? who + ' · ' : '') + ago(v.created_at) }),
            h('span', { class: 'grow' }),
            isTeacher() ? removeBtn(function () { return remove('videos', v.id, loadVideos); }) : null)));
    }));
  }

  function pdfUrl(path) {
    if (!/^[\w-]+\/[\w.\-]+$/.test(path || '')) return null;
    return sb.storage.from('pdfs').getPublicUrl(path).data.publicUrl;
  }
  function renderDocs() {
    chips($('d-chips'), [{ id: 'all', label: 'All' }].concat(SUBJECTS), state.dSub, function (id) { state.dSub = id; renderDocs(); });
    var box = $('doclist');
    $('n-library').textContent = state.docs.length;
    if (!state.loaded.docs) { box.replaceChildren(emptyBox('Loading library…', 'Shared PDFs appear here in a moment.')); return; }
    var list = state.docs.filter(function (d) { return pdfUrl(d.file_path) && (state.dSub === 'all' || d.subject === state.dSub); });
    if (!list.length) {
      box.replaceChildren(emptyBox(state.dSub === 'all' ? 'The library is empty' : 'No ' + subLabel(state.dSub) + ' files yet',
        isTeacher() ? 'Use “Upload a PDF” above to add the first handout.' : 'Your teacher will add handouts and worksheets here.'));
      return;
    }
    box.replaceChildren.apply(box, list.map(function (d) {
      var who = authorName(d);
      return h('article', { class: 'doc ' + subClass(d.subject) },
        h('div', { class: 'badge', text: 'PDF' }),
        h('div', { class: 'main' },
          h('h3', { text: d.title || d.file_name || 'Untitled file' }),
          h('div', { class: 'meta' },
            h('span', { class: 'tag', text: subLabel(d.subject) }),
            h('span', { text: [size(d.size_bytes), who, ago(d.created_at)].filter(Boolean).join(' · ') }))),
        h('a', { class: 'open', href: pdfUrl(d.file_path), target: '_blank', rel: 'noopener noreferrer', text: 'Open PDF ↗' }),
        isTeacher() ? removeBtn(function () {
          return remove('documents', d.id, loadDocs).then(function () { return sb.storage.from('pdfs').remove([d.file_path]); });
        }) : null);
    }));
  }

  function renderChat() {
    chips($('c-chips'), CHANNELS, state.channel, function (id) {
      state.channel = id; stickBottom = true; state.loaded.msgs = false; renderChat(); loadMessages();
    });
    var log = $('log');
    if (!session) {
      log.replaceChildren(emptyBox('Sign in to join the chat', 'Use the sign-in box at the top of the page. Chat is for signed-in students and teachers only.'));
      return;
    }
    if (!state.loaded.msgs) { log.replaceChildren(emptyBox('Loading messages…', 'Recent messages appear in a moment.')); return; }
    var list = state.msgs.slice().reverse();
    var near = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    if (!list.length) { log.replaceChildren(emptyBox('Nothing in ' + subLabel(state.channel) + ' yet', 'Start the conversation below.')); return; }
    log.replaceChildren.apply(log, list.map(function (m) {
      var mine = m.author_id === uid(), nm = authorName(m) || 'Someone';
      return h('div', { class: 'm' + (mine ? ' mine' : '') },
        h('div', { class: 'av', 'aria-hidden': 'true', text: initials(nm) }),
        h('div', null,
          h('div', { class: 'top' }, h('b', { text: mine ? 'You' : nm }), h('span', { text: ago(m.created_at) }),
            (mine || isTeacher()) ? removeBtn(function () { return remove('messages', m.id, loadMessages); }) : null),
          h('div', { class: 'txt', text: m.text })));
    }));
    if (stickBottom || near) { log.scrollTop = log.scrollHeight; stickBottom = false; }
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
  }
  function renderNotices() {
    var sec = $('board'), box = $('notices'), more = $('n-more'), teacher = isTeacher(), list = state.notices;
    sec.hidden = !(teacher || list.length);
    if (sec.hidden) return;
    if (state.noticesError && teacher) {
      box.replaceChildren(emptyBox('The notice board needs one more setup step', 'Run supabase-notices.sql in the Supabase SQL Editor. (' + state.noticesError + ')'));
      more.hidden = true; return;
    }
    if (!list.length) {
      box.replaceChildren(emptyBox('No notices yet', 'Use “Post a notice” to add a welcome message for students.'));
      more.hidden = true; return;
    }
    var shown = state.showAllNotices ? list : list.slice(0, 3);
    box.replaceChildren.apply(box, shown.map(function (n) {
      var who = authorName(n);
      return h('article', { class: 'notice' + (n.pinned ? ' pinned' : '') },
        h('div', { class: 'meta' },
          n.pinned ? h('span', { class: 'pin', text: 'Pinned' }) : null,
          h('time', { datetime: n.created_at, text: fmtDate(n.created_at) }),
          who ? h('span', { text: 'from ' + who }) : null,
          h('span', { class: 'grow' }),
          teacher ? removeBtn(function () { return remove('notices', n.id, loadNotices); }) : null),
        h('h3', { text: n.title }),
        h('p', { class: 'body', text: n.body }));
    }));
    more.hidden = list.length <= 3;
    more.textContent = state.showAllNotices ? 'Show fewer notices' : 'Show all ' + list.length + ' notices';
  }
  function loadNotices() {
    return sb.from('notices').select('id,title,body,pinned,author_id,created_at,author:profiles(display_name)')
      .order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(50).then(function (r) {
        if (r.error) { state.noticesError = r.error.message; state.notices = []; }
        else { state.noticesError = ''; state.notices = r.data || []; }
        renderNotices();
      });
  }
  $('n-more').addEventListener('click', function () { state.showAllNotices = !state.showAllNotices; renderNotices(); });
  function renderAll() { renderNotices(); renderVideos(); renderDocs(); renderChat(); }

  /* ---------- data ---------- */
  function remove(table, id, reload) {
    return sb.from(table).delete().eq('id', id).then(function (r) {
      if (r.error) { banner(errText(r.error)); throw r.error; }
      return reload();
    });
  }
  function loadVideos() {
    return sb.from('videos').select('id,video_id,title,note,subject,author_id,created_at,author:profiles(display_name)')
      .order('created_at', { ascending: false }).limit(200).then(function (r) {
        if (r.error) { banner('Couldn’t load videos (' + r.error.message + ').'); return; }
        state.videos = r.data || []; state.loaded.videos = true; renderVideos();
      });
  }
  function loadDocs() {
    return sb.from('documents').select('id,title,subject,file_path,file_name,size_bytes,author_id,created_at,author:profiles(display_name)')
      .order('created_at', { ascending: false }).limit(200).then(function (r) {
        if (r.error) { banner('Couldn’t load the library (' + r.error.message + ').'); return; }
        state.docs = r.data || []; state.loaded.docs = true; renderDocs();
      });
  }
  function loadMessages() {
    if (!session) return Promise.resolve();
    var ch = state.channel;
    return sb.from('messages').select('id,channel,text,author_id,created_at,author:profiles(display_name)')
      .eq('channel', ch).order('created_at', { ascending: false }).limit(200).then(function (r) {
        if (ch !== state.channel) return;
        if (r.error) { banner('Couldn’t load messages. Reload to try again.'); return; }
        state.msgs = r.data || []; state.loaded.msgs = true; renderChat();
      });
  }

  /* ---------- sign in ---------- */
  function drawAuth() {
    var signup = authMode === 'signup';
    chips($('a-mode'), [{ id: 'signin', label: 'Sign in' }, { id: 'signup', label: 'Create account' }], authMode, function (id) {
      authMode = id; say('a-msg', ''); drawAuth();
    });
    $('a-name-field').hidden = !signup;
    $('a-btn').textContent = signup ? 'Create account' : 'Sign in';
    $('a-pass').autocomplete = signup ? 'new-password' : 'current-password';
  }
  $('aform').addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy.a || !sb) return;
    var email = $('a-email').value.trim(), pass = $('a-pass').value, name = $('a-name').value.trim();
    if (!email || !pass) { say('a-msg', 'Enter your email and password.', true); return; }
    if (authMode === 'signup') {
      if (!name) { say('a-msg', 'Add the name classmates will see.', true); return; }
      if (pass.length < 8) { say('a-msg', 'Use a password with at least 8 characters.', true); return; }
    }
    busy.a = true; $('a-btn').disabled = true; say('a-msg', authMode === 'signup' ? 'Creating account…' : 'Signing in…');
    var p = authMode === 'signup'
      ? sb.auth.signUp({ email: email, password: pass, options: { data: { display_name: name } } })
      : sb.auth.signInWithPassword({ email: email, password: pass });
    p.then(function (r) {
      if (r.error) { say('a-msg', r.error.message, true); return; }
      $('a-pass').value = '';
      if (authMode === 'signup' && !(r.data && r.data.session)) say('a-msg', 'Account created. Check your email for a confirmation link, then sign in.');
      else say('a-msg', '');
    }).catch(function () { say('a-msg', 'Couldn’t reach the sign-in service. Try again.', true); })
      .then(function () { busy.a = false; $('a-btn').disabled = false; });
  });
  $('signout').addEventListener('click', function () { sb.auth.signOut(); });

  function applyAccess() {
    if(state.view === 'quizzes') window.renderEduQuizzes(sb,session,isTeacher());
    var teacher = isTeacher(), signedIn = !!session;
    $('auth').hidden = signedIn;
    $('sess').hidden = !signedIn;
    $('auth-hint').hidden = signedIn;
    if (signedIn) {
      $('s-name').textContent = (profile && profile.display_name) || 'you';
      $('s-role').textContent = teacher ? 'Teacher' : 'Student';
    }
    $('npost').hidden = !teacher;
    $('vpost').hidden = !teacher;
    $('dpost').hidden = !teacher;
    $('v-ro').hidden = teacher;
    $('up-note').hidden = teacher;
    $('cfs').disabled = !signedIn;
    $('c-text').placeholder = signedIn ? 'Ask a question or share what helped' : 'Sign in to send messages';
  }
  function refreshProfile() {
    banner('');
    if (!uid()) { profile = null; state.msgs = []; state.loaded.msgs = false; applyAccess(); renderAll(); loadVideos(); loadDocs(); loadNotices(); return Promise.resolve(); }
    return sb.from('profiles').select('display_name,role').eq('id', uid()).maybeSingle().then(function (r) {
      if (r && r.error) banner('Couldn’t read your account role (' + r.error.message + '). The database permissions need fixing. See README.md, “If you are stuck as Student”.');
      profile = (r && r.data) || { display_name: 'Student', role: 'student' };
      applyAccess(); renderAll(); loadMessages(); loadVideos(); loadDocs(); loadNotices();
    });
  }

  /* ---------- posting (teachers) ---------- */
  function fillSelect(sel) { sel.replaceChildren.apply(sel, SUBJECTS.map(function (s) { return h('option', { value: s.id, text: s.label }); })); }
  fillSelect($('v-subject')); fillSelect($('d-subject'));

  var noticeBusy = false;
  $('nform').addEventListener('submit', function (e) {
    e.preventDefault();
    if (noticeBusy || !sb) return;
    var title = $('n-title').value.trim(), body = $('n-body').value.trim();
    if (!title) { say('n-msg', 'Add a title for the notice.', true); return; }
    if (!body) { say('n-msg', 'Write the message students should read.', true); return; }
    noticeBusy = true; $('n-btn').disabled = true; say('n-msg', 'Posting…');
    sb.from('notices').insert({ title: title, body: body, pinned: $('n-pin').checked }).then(function (r) {
      if (r.error) { say('n-msg', errText(r.error), true); return; }
      $('n-title').value = ''; $('n-body').value = ''; $('n-pin').checked = false;
      say('n-msg', 'Posted. Everyone who visits can see it now.');
      return loadNotices();
    }).catch(function (err) { say('n-msg', errText(err), true); })
      .then(function () { noticeBusy = false; $('n-btn').disabled = false; });
  });

  $('vform').addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy.v || !sb) return;
    var id = ytId($('v-url').value), title = $('v-title').value.trim();
    if (!id) { say('v-msg', 'That doesn’t look like a YouTube link. Paste the address from the browser bar or the Share button.', true); return; }
    if (!title) { say('v-msg', 'Add a title so classmates know what the video covers.', true); return; }
    busy.v = true; $('v-btn').disabled = true; say('v-msg', 'Posting…');
    sb.from('videos').insert({ video_id: id, title: title, note: $('v-note').value.trim(), subject: $('v-subject').value }).then(function (r) {
      if (r.error) { say('v-msg', errText(r.error), true); return; }
      $('v-url').value = ''; $('v-title').value = ''; $('v-note').value = '';
      say('v-msg', 'Posted. It is now visible to everyone.');
      return loadVideos();
    }).catch(function (err) { say('v-msg', errText(err), true); })
      .then(function () { busy.v = false; $('v-btn').disabled = false; });
  });

  var pickedFile = null;
  function pick(file) {
    pickedFile = file || null;
    $('d-name').textContent = file ? file.name + ' (' + size(file.size) + ')' : 'Choose a PDF or drop it here';
    if (file && !$('d-title').value.trim()) $('d-title').value = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
  }
  $('d-file').addEventListener('change', function () { pick($('d-file').files[0]); });
  ['dragenter', 'dragover'].forEach(function (n) { $('drop').addEventListener(n, function (e) { e.preventDefault(); $('drop').classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (n) { $('drop').addEventListener(n, function (e) { e.preventDefault(); $('drop').classList.remove('over'); }); });
  $('drop').addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) pick(f); });

  $('dform').addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy.d || !sb) return;
    var f = pickedFile, title = $('d-title').value.trim();
    if (!f) { say('d-msg', 'Choose a PDF first.', true); return; }
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { say('d-msg', 'Only PDF files can be added here.', true); return; }
    if (f.size > 32 * 1048576) { say('d-msg', 'That file is over 32 MB. Compress it and try again.', true); return; }
    if (!title) { say('d-msg', 'Add a title for the library listing.', true); return; }
    busy.d = true; $('d-btn').disabled = true; say('d-msg', 'Uploading…');
    var safe = f.name.replace(/\.pdf$/i, '').replace(/[^\w-]+/g, '_').slice(0, 60) || 'file';
    var path = uid() + '/' + Date.now() + '-' + safe + '.pdf';
    sb.storage.from('pdfs').upload(path, f, { contentType: 'application/pdf', upsert: false }).then(function (u) {
      if (u.error) throw u.error;
      return sb.from('documents').insert({ title: title, subject: $('d-subject').value, file_path: path, file_name: f.name, size_bytes: f.size }).then(function (r) {
        if (r.error) { sb.storage.from('pdfs').remove([path]); throw r.error; }
      });
    }).then(function () {
      pick(null); $('d-file').value = ''; $('d-title').value = ''; say('d-msg', 'Uploaded. It is now in the library.');
      return loadDocs();
    }).catch(function (err) { say('d-msg', errText(err), true); })
      .then(function () { busy.d = false; $('d-btn').disabled = false; });
  });

  /* ---------- chat sending ---------- */
  function send() {
    var t = $('c-text').value.trim();
    if (!t || busy.c || !sb || !session) return;
    busy.c = true; $('c-btn').disabled = true; say('c-msg', '');
    sb.from('messages').insert({ text: t.slice(0, 1000), channel: state.channel }).then(function (r) {
      if (r.error) { say('c-msg', errText(r.error), true); return; }
      $('c-text').value = ''; $('c-text').style.height = ''; stickBottom = true;
      return loadMessages();
    }).catch(function (err) { say('c-msg', errText(err), true); })
      .then(function () { busy.c = false; $('c-btn').disabled = false; $('c-text').focus(); });
  }
  $('cform').addEventListener('submit', function (e) { e.preventDefault(); send(); });
  $('c-text').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  $('c-text').addEventListener('input', function () { var t = $('c-text'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; });

  /* ---------- start ---------- */
  drawAuth(); applyAccess(); renderAll();
  showView((location.hash || '').replace('#', ''));

  if (!window.supabase || !CFG.SUPABASE_URL || !CFG.SUPABASE_KEY) {
    banner('This site isn’t connected to its database yet. Check config.js.');
    return;
  }
  if (/^sb_secret_|service_role/.test(CFG.SUPABASE_KEY)) {
    banner('config.js holds a secret key. Replace it with the publishable key and revoke the secret one.');
    return;
  }
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);

  sb.auth.onAuthStateChange(function (event, s) {
    session = s;
    setTimeout(refreshProfile, 0);
  });
  loadVideos(); loadDocs(); loadNotices();

  var reVideos = debounce(loadVideos, 300), reDocs = debounce(loadDocs, 300), reMsgs = debounce(loadMessages, 300), reNotices = debounce(loadNotices, 300);
  sb.channel('classroom')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'videos' }, reVideos)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'documents' }, reDocs)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notices' }, reNotices)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, reMsgs)
    .subscribe();
  setInterval(function () { if (!document.hidden && session && state.view === 'chat') loadMessages(); }, 20000);
})();
