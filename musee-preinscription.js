/* ============================================================
   PRÉINSCRIPTION — lien direct depuis une affiche (QR code)
   ------------------------------------------------------------
   Lien : https://app.recitsdaventures.com/?musee

   Ce que fait le lien :
   1. saute connexion/inscription ET le chapitre 0 (mode invité),
   2. ouvre directement la page du scénario « Dans le secret des œuvres »,
   3. affiche par-dessus un pop-up : nom d'équipe + e-mail,
   4. enregistre la préinscription (table museum_preregistrations),
      débloque le scénario et laisse le joueur lancer l'enquête.

   Un joueur déjà connecté n'a pas de pop-up (son compte fait foi).
   Une équipe déjà préinscrite sur cet appareil n'a plus de pop-up.

   Pour ajouter un autre lieu : ajouter une entrée dans EVENTS.
   ============================================================ */
(function () {
  'use strict';

  var EVENTS = {
    musee: {
      event: 'musee-beaux-arts-draguignan',
      adventureId: '9e4eb0f4-823f-4c5c-88bb-2d3c2228b6ef',
      place: 'Musée des Beaux-Arts de Draguignan',
      // true : une fois l'équipe préinscrite, le mot de passe du scénario
      // n'est plus demandé (le QR code de l'affiche, sur place, fait office
      // d'accès). Mettre false pour garder le mot de passe.
      autoUnlock: true
    }
  };

  var CSS = '\
.mp-overlay{position:fixed;inset:0;z-index:19500;display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;background:rgba(20,36,26,.66);-webkit-tap-highlight-color:transparent}\
.mp-card{width:100%;max-width:400px;margin:auto;background:var(--beige-light,#F5EDD8);border:1.5px solid rgba(45,74,45,.22);border-radius:18px;overflow:hidden;box-shadow:0 18px 44px rgba(0,0,0,.38);animation:mp-in .28s ease-out both}\
@keyframes mp-in{from{transform:translateY(14px) scale(.98);opacity:0}to{transform:none;opacity:1}}\
.mp-head{position:relative;background:var(--green-dark,#2D4A2D) var(--topo-pattern-green,none) no-repeat center;background-size:cover;color:var(--beige-light,#F5EDD8);padding:22px 20px 18px;text-align:center}\
.mp-badge{width:76px;height:76px;object-fit:contain;display:block;margin:0 auto 10px}\
.mp-place{font-size:12.5px;font-weight:600;letter-spacing:.2px;opacity:.82;margin:0 0 4px}\
.mp-title{font-family:"Roboto Slab",Georgia,serif;font-weight:700;font-size:23px;line-height:1.2;margin:0}\
.mp-body{padding:18px 20px 20px}\
.mp-lead{margin:0 0 16px;font-size:14.5px;line-height:1.5;color:var(--text-dark,#1A2A1A)}\
.mp-field{display:block;margin:0 0 14px}\
.mp-label{display:block;font-size:13px;font-weight:700;color:var(--green-dark,#2D4A2D);margin:0 0 5px}\
.mp-input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:10px;border:1.5px solid rgba(45,74,45,.35);background:#FBF7EC;font:inherit;font-size:16px;color:var(--text-dark,#1A2A1A);outline:none}\
.mp-input:focus{border-color:var(--green-dark,#2D4A2D);background:#fff;box-shadow:0 0 0 3px rgba(45,74,45,.16)}\
.mp-input.mp-bad{border-color:#B91C1C;background:#FFF5F5}\
.mp-hint{display:block;margin:5px 0 0;font-size:12px;color:var(--text-mid,#4A5A4A)}\
.mp-error{display:none;margin:-4px 0 12px;font-size:13px;font-weight:600;color:#B91C1C}\
.mp-error.mp-on{display:block}\
.mp-check{display:flex;gap:10px;align-items:flex-start;margin:2px 0 16px;font-size:13px;line-height:1.4;color:var(--text-mid,#4A5A4A);cursor:pointer}\
.mp-check input{flex:none;width:20px;height:20px;margin:1px 0 0;accent-color:var(--green-dark,#2D4A2D)}\
.mp-btn{width:100%;border:none;border-radius:var(--radius-md,14px);padding:14px;background:var(--terra,#C4622D);color:#fff;font:inherit;font-size:16px;font-weight:700;letter-spacing:.2px;cursor:pointer;transition:transform .12s,background .12s}\
.mp-btn:active{background:var(--terra-dark,#A34E22);transform:scale(.98)}\
.mp-btn[disabled]{opacity:.65;cursor:default}\
.mp-legal{margin:12px 0 0;font-size:11.5px;line-height:1.45;color:var(--text-mid,#4A5A4A);text-align:center}\
.mp-legal a{color:var(--terra,#C4622D)}\
@media (prefers-reduced-motion:reduce){.mp-card{animation:none}.mp-btn{transition:none}}';

  var cfg = null;      // événement demandé par le lien
  var cfgKey = null;
  var shown = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function storeKey() { return 'ff_prereg_' + cfgKey; }
  function isLoggedIn() {
    return !!(localStorage.getItem('ff_access_token') && localStorage.getItem('ff_user'));
  }
  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); }

  function injectCss() {
    if (document.getElementById('mp-css')) return;
    var st = document.createElement('style');
    st.id = 'mp-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // ── Appelé UNE fois, tout en haut de checkExistingSession() ──────────
  // Prépare le mode invité (donc : pas de connexion, pas de chapitre 0),
  // puis attend que l'app soit prête pour ouvrir le scénario.
  function handleEntry() {
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { return; }
    var key = null;
    params.forEach(function (v, k) { if (!key && EVENTS[k]) key = k; });
    if (!key) return;

    cfgKey = key;
    cfg = EVENTS[key];
    try { history.replaceState(null, '', location.pathname); } catch (e) {}

    localStorage.setItem('ff_visited', '1');
    localStorage.setItem('ff_intro_seen', '1');
    if (!isLoggedIn()) localStorage.setItem('ff_guest', '1');

    waitAndOpen();
  }

  function waitAndOpen() {
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      var app = document.getElementById('app');
      var ready = app && !app.classList.contains('auth-mode') &&
        typeof adventures !== 'undefined' && adventures.some(function (a) { return a.id === cfg.adventureId; });
      if (ready) {
        clearInterval(timer);
        openScenario();
      } else if (tries > 100) { // ~30 s
        clearInterval(timer);
      }
    }, 300);
  }

  // ── Préchargement du scénario (textes + images) ───────────────────────
  // Les images portent l'histoire du scénario : elles doivent TOUTES être sur le téléphone
  // avant de perdre le réseau. Lancé dès l'ouverture du scénario, pendant que le joueur
  // saisit son équipe et son e-mail. Les textes sont déjà chargés avec la liste des aventures
  // (copie locale automatique). Les images (vignettes affichées, puis versions en grand pour
  // le zoom) sont mises en cache par le service worker. Quelques images à la fois, avec de
  // nombreuses nouvelles tentatives, et reprise automatique au retour du réseau, à chaque
  // retour dans l'app et à chaque nouvelle ouverture du scénario, jusqu'à ce que tout y soit.
  var warmAdv = null, warmRunning = false;
  function warmList(adv) {
    var seen = {}, thumbs = [], fulls = [];
    function add(list, u) { if (u && !seen[u]) { seen[u] = 1; list.push(u); } }
    add(thumbs, adv.cover_thumb_url || adv.cover_image_url);
    add(thumbs, adv.badge_thumb_url || adv.badge_image_url);
    (adv.steps || []).forEach(function (st) { add(thumbs, st.image_thumb_url || st.image_url); });
    (adv.steps || []).forEach(function (st) { add(fulls, st.image_url); });
    return thumbs.concat(fulls);
  }
  function isCached(url) {
    if (!('caches' in window)) return Promise.resolve(false);
    return caches.match(url).then(function (r) { return !!r; }).catch(function () { return false; });
  }
  function fetchWithRetry(url, tries) {
    return fetch(url, { mode: 'no-cors' }).catch(function () {
      if (tries <= 0) return null;
      return new Promise(function (r) { setTimeout(r, 3000); }).then(function () { return fetchWithRetry(url, tries - 1); });
    });
  }
  function runWarm() {
    if (warmRunning || !warmAdv) return;
    warmRunning = true;
    var all = warmList(warmAdv);
    // Ne retélécharger que ce qui manque encore
    Promise.all(all.map(isCached)).then(function (flags) {
      var queue = all.filter(function (u, i) { return !flags[i]; });
      window._museumWarm = { total: all.length, missing: queue.length };
      function worker() {
        var u = queue.shift();
        if (!u) return Promise.resolve();
        return fetchWithRetry(u, 5).then(function () {
          if (window._museumWarm) window._museumWarm.missing = queue.length;
          return worker();
        });
      }
      var workers = [];
      for (var i = 0; i < 3; i++) workers.push(worker());
      return Promise.all(workers);
    }).catch(function () {}).then(function () { warmRunning = false; });
  }
  function warmOffline(adv) {
    if (!adv) return;
    warmAdv = adv;
    // Attendre que le service worker contrôle la page, sinon les images ne seraient pas mises en cache
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(function () {
        if (navigator.serviceWorker.controller) return runWarm();
        var started = false;
        function once() { if (!started) { started = true; runWarm(); } }
        navigator.serviceWorker.addEventListener('controllerchange', once);
        setTimeout(once, 4000);
      }).catch(runWarm);
    } else { runWarm(); }
  }
  window.addEventListener('online', function () { runWarm(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && navigator.onLine) runWarm(); });

  function openScenario() {
    var adv = adventures.find(function (a) { return a.id === cfg.adventureId; });
    if (!adv) return;
    warmOffline(adv);
    var registered = !!localStorage.getItem(storeKey()) || isLoggedIn();
    if (registered) {
      if (cfg.autoUnlock && typeof unlockAdv === 'function') unlockAdv(adv.id);
      showAdventureDetail(adv.id, 'home');
      return;
    }
    // Page du scénario affichée directement (sans demander le mot de passe) :
    // le pop-up bloque ensuite tout tant que l'équipe n'est pas inscrite.
    _renderAdventureDetail(adv, 'home');
    showPopup(adv);
  }

  function showPopup(adv) {
    if (shown) return;
    shown = true;
    injectCss();
    var badge = adv.badge_thumb_url || adv.badge_image_url || '';
    var ov = document.createElement('div');
    ov.className = 'mp-overlay';
    ov.id = 'mp-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'mp-title');
    ov.innerHTML =
      '<form class="mp-card" id="mp-form" novalidate>' +
        '<div class="mp-head">' +
          (badge ? '<img class="mp-badge" src="' + esc(badge) + '" alt="">' : '') +
          '<p class="mp-place">' + esc(cfg.place) + '</p>' +
          '<h2 class="mp-title" id="mp-title">Inscris ton équipe</h2>' +
        '</div>' +
        '<div class="mp-body">' +
          '<p class="mp-lead">Dis-nous qui joue, puis lance l’enquête avec Flavia.</p>' +
          '<label class="mp-field"><span class="mp-label">Nom de l’équipe</span>' +
            '<input class="mp-input" id="mp-team" type="text" maxlength="30" autocomplete="off" autocapitalize="words" placeholder="Les Fins Limiers" required></label>' +
          '<label class="mp-field"><span class="mp-label">Adresse e-mail</span>' +
            '<input class="mp-input" id="mp-email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="prenom@exemple.fr" required></label>' +
          '<div class="mp-error" id="mp-error" role="alert"></div>' +
          '<label class="mp-check"><input type="checkbox" id="mp-news"><span>Je veux aussi recevoir des nouvelles de Flavia Flint (facultatif)</span></label>' +
          '<button class="mp-btn" id="mp-submit" type="submit">Lancer l’enquête</button>' +
          '<p class="mp-legal">Ton e-mail sert à te contacter au sujet de cette animation. ' +
            '<a href="confidentialite.html" target="_blank" rel="noopener">Confidentialité</a></p>' +
        '</div>' +
      '</form>';
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    document.getElementById('mp-form').addEventListener('submit', function (e) {
      e.preventDefault();
      submit(adv);
    });
    setTimeout(function () {
      var t = document.getElementById('mp-team');
      if (t) t.focus();
    }, 350);
  }

  function setError(msg, fieldIds) {
    var box = document.getElementById('mp-error');
    ['mp-team', 'mp-email'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.toggle('mp-bad', !!msg && fieldIds.indexOf(id) !== -1);
    });
    if (!box) return;
    box.textContent = msg || '';
    box.classList.toggle('mp-on', !!msg);
  }

  async function submit(adv) {
    var team = document.getElementById('mp-team').value.replace(/\s+/g, ' ').trim();
    var email = document.getElementById('mp-email').value.trim().toLowerCase();
    var news = document.getElementById('mp-news').checked;
    var btn = document.getElementById('mp-submit');

    if (team.length < 2) { setError('Donne un nom à ton équipe (2 lettres minimum).', ['mp-team']); document.getElementById('mp-team').focus(); return; }
    if (!validEmail(email)) { setError('Cette adresse e-mail ne semble pas correcte.', ['mp-email']); document.getElementById('mp-email').focus(); return; }
    setError('', []);

    btn.disabled = true;
    btn.textContent = 'Inscription…';
    var ok = false;
    try {
      // trySupaWrite : si le réseau du musée lâche, l'écriture est mise en
      // file d'attente et partira dès que la connexion revient.
      await trySupaWrite('museum_preregistrations', {
        method: 'POST',
        prefer: 'return=minimal',
        body: {
          event: cfg.event,
          adventure_id: cfg.adventureId,
          team_name: team,
          email: email,
          newsletter_opt_in: news
        }
      });
      ok = true;
    } catch (e) {
      // 23505 = cette adresse est déjà préinscrite pour cet événement : on laisse passer.
      if (String(e && e.message).indexOf('23505') !== -1) ok = true;
      else console.error('Préinscription :', e);
    }

    if (!ok) {
      btn.disabled = false;
      btn.textContent = 'Lancer l’enquête';
      setError('L’inscription n’a pas pu être enregistrée. Vérifie ta connexion et réessaie.', []);
      return;
    }

    localStorage.setItem(storeKey(), JSON.stringify({ team: team, at: Date.now() }));
    localStorage.setItem('ff_team_name', team);
    localStorage.setItem('ff_prereg_email', email);
    if (cfg.autoUnlock && typeof unlockAdv === 'function') unlockAdv(adv.id);
    var ov = document.getElementById('mp-overlay');
    if (ov) ov.remove();
    document.body.style.overflow = '';
    if (typeof showToast === 'function') showToast('Équipe « ' + team + ' » inscrite. Bonne enquête !', 3500);
  }

  window.MuseePre = { handleEntry: handleEntry };
})();
