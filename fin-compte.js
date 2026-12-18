/* ============================================================
   FIN DE SCÉNARIO — « Termine ton compte pour garder ton badge »
   ------------------------------------------------------------
   Pour un joueur INVITÉ (par ex. arrivé par le QR code du musée) :

   1. À la fin du scénario, l'écran de récompense (badge, temps, XP)
      s'affiche comme d'habitude. Le résultat est mis de côté sur
      l'appareil (localStorage : ff_pending_completion).
   2. Au clic sur « Continuer », un pop-up propose de terminer la
      création du compte (pseudo, e-mail, mot de passe : l'équipe et
      l'e-mail de la préinscription sont déjà remplis).
   3. Dès que le compte est actif (tout de suite si l'e-mail n'a pas à
      être confirmé, sinon à la première connexion), le temps, l'XP, les
      boussoles et le badge sont enregistrés une seule fois.

   Points d'accroche dans index.html :
   - renderRewardMode()      → FinCompte.record(...)
   - submitSatisfaction()    → FinCompte.maybePrompt()
   - loadCurrentPlayer()     → FinCompte.applyPending()
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'ff_pending_completion';
  var MAX_AGE = 30 * 24 * 3600 * 1000; // 30 jours
  var applying = false;
  var MUSEUM_ID = '9e4eb0f4-823f-4c5c-88bb-2d3c2228b6ef'; // « Dans le secret des œuvres »
  var museumDone = false; // le joueur vient de terminer le scénario du musée
  var profile = { team_size: null, age_range: null, city: null };
  var AGES = [['moins-12', 'Moins de 12 ans'], ['12-17', '12 à 17 ans'], ['18-34', '18 à 34 ans'], ['35-54', '35 à 54 ans'], ['55+', '55 ans et plus']];

  var CSS = '\
.fc-overlay{position:fixed;inset:0;z-index:19600;display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;background:rgba(20,36,26,.66);-webkit-tap-highlight-color:transparent}\
.fc-card{width:100%;max-width:400px;margin:auto;background:var(--beige-light,#F5EDD8);border:1.5px solid rgba(45,74,45,.22);border-radius:18px;overflow:hidden;box-shadow:0 18px 44px rgba(0,0,0,.38);animation:fc-in .28s ease-out both}\
@keyframes fc-in{from{transform:translateY(14px) scale(.98);opacity:0}to{transform:none;opacity:1}}\
.fc-head{background:var(--green-dark,#2D4A2D) var(--topo-pattern-green,none) no-repeat center;background-size:cover;color:var(--beige-light,#F5EDD8);padding:20px 20px 16px;text-align:center}\
.fc-badge{width:84px;height:84px;border-radius:50%;object-fit:cover;display:block;margin:0 auto 10px;border:3px solid var(--amber,#E8A020);background:var(--beige-light,#F5EDD8)}\
.fc-title{font-family:"Roboto Slab",Georgia,serif;font-weight:700;font-size:21px;line-height:1.25;margin:0}\
.fc-body{padding:18px 20px 18px}\
.fc-lead{margin:0 0 16px;font-size:14.5px;line-height:1.5;color:var(--text-dark,#1A2A1A)}\
.fc-field{display:block;margin:0 0 13px}\
.fc-label{display:block;font-size:13px;font-weight:700;color:var(--green-dark,#2D4A2D);margin:0 0 5px}\
.fc-input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:10px;border:1.5px solid rgba(45,74,45,.35);background:#FBF7EC;font:inherit;font-size:16px;color:var(--text-dark,#1A2A1A);outline:none}\
.fc-input:focus{border-color:var(--green-dark,#2D4A2D);background:#fff;box-shadow:0 0 0 3px rgba(45,74,45,.16)}\
.fc-input.fc-bad{border-color:#B91C1C;background:#FFF5F5}\
.fc-hint{display:block;margin:5px 0 0;font-size:12px;color:var(--text-mid,#4A5A4A)}\
.fc-error{display:none;margin:0 0 12px;font-size:13px;font-weight:600;color:#B91C1C}\
.fc-error.fc-on{display:block}\
.fc-check{display:flex;gap:10px;align-items:flex-start;margin:0 0 10px;font-size:12.5px;line-height:1.4;color:var(--text-mid,#4A5A4A);cursor:pointer}\
.fc-check input{flex:none;width:20px;height:20px;margin:1px 0 0;accent-color:var(--green-dark,#2D4A2D)}\
.fc-check a{color:var(--terra,#C4622D)}\
.fc-btn{width:100%;border:none;border-radius:var(--radius-md,14px);padding:14px;margin-top:6px;background:var(--terra,#C4622D);color:#fff;font:inherit;font-size:16px;font-weight:700;letter-spacing:.2px;cursor:pointer;transition:transform .12s,background .12s}\
.fc-btn:active{background:var(--terra-dark,#A34E22);transform:scale(.98)}\
.fc-btn[disabled]{opacity:.65;cursor:default}\
.fc-later{display:block;width:100%;margin-top:6px;padding:12px;border:none;background:none;font:inherit;font-size:14px;font-weight:600;color:var(--text-mid,#4A5A4A);text-decoration:underline;cursor:pointer}\
.fc-done{text-align:center}\
.fc-done p{margin:0 0 14px;font-size:14.5px;line-height:1.5;color:var(--text-dark,#1A2A1A)}\
\
.fc-recap{display:flex;align-items:center;gap:10px;margin:0 0 14px;padding:11px 14px;border-radius:12px;background:#FBF7EC;border:1.5px solid rgba(45,74,45,.22)}\
.fc-recap-txt{flex:1;min-width:0;font-size:14px;line-height:1.35;color:var(--text-dark,#1A2A1A)}\
.fc-recap-txt strong{display:block;font-size:15px;overflow-wrap:anywhere}\
.fc-recap-txt span{display:block;color:var(--text-mid,#4A5A4A);overflow-wrap:anywhere}\
.fc-link{flex:none;border:none;background:none;padding:6px 2px;font:inherit;font-size:13px;font-weight:600;color:var(--terra,#C4622D);text-decoration:underline;cursor:pointer}\
.fc-sep{height:1px;margin:4px 0 14px;background:rgba(45,74,45,.18)}\
.fc-opt{font-weight:400;color:var(--text-mid,#4A5A4A)}\
.fc-chips{display:flex;gap:7px}\
.fc-chip{flex:1;padding:11px 0;border-radius:10px;border:1.5px solid rgba(45,74,45,.35);background:#FBF7EC;font:inherit;font-size:15px;font-weight:700;color:var(--text-mid,#4A5A4A);cursor:pointer}\
.fc-chip.fc-on{border-color:var(--terra,#C4622D);background:#FFF3EA;color:var(--terra,#C4622D)}\
select.fc-input{appearance:auto}\
.fc-city{position:relative}\
.fc-sug{position:absolute;left:0;right:0;top:100%;z-index:2;margin:4px 0 0;padding:4px 0;list-style:none;background:#fff;border:1.5px solid rgba(45,74,45,.35);border-radius:10px;box-shadow:0 8px 20px rgba(0,0,0,.18);max-height:210px;overflow-y:auto}\
.fc-sug li{padding:11px 14px;font-size:15px;color:var(--text-dark,#1A2A1A);cursor:pointer}\
.fc-sug li:active,.fc-sug li:hover{background:#F5EDD8}\
.fc-sug li small{color:var(--text-mid,#4A5A4A)}\
.fc-city-ok{display:none;align-items:center;gap:8px;padding:11px 14px;border-radius:10px;background:#EAF3EA;border:1.5px solid rgba(45,74,45,.35);font-size:15px;font-weight:600;color:var(--green-dark,#2D4A2D)}\
.fc-city-ok.fc-on{display:flex}\
.fc-city-ok button{margin-left:auto}\
\
@media (prefers-reduced-motion:reduce){.fc-card{animation:none}.fc-btn{transition:none}}';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function read() {
    try {
      var p = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!p || !p.adventure_id) return null;
      if (p.at && Date.now() - p.at > MAX_AGE) { localStorage.removeItem(KEY); return null; }
      return p;
    } catch (e) { return null; }
  }
  function write(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {} }
  function guest() { return typeof isGuest === 'function' && isGuest(); }
  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); }
  function injectCss() {
    if (document.getElementById('fc-css')) return;
    var st = document.createElement('style');
    st.id = 'fc-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // Copie du résultat côté serveur (musée), pour le retrouver plus tard avec l'adresse e-mail
  function saveServer(info) {
    var mail = (localStorage.getItem('ff_prereg_email') || '').trim().toLowerCase();
    if (!validEmail(mail) || typeof trySupaWrite !== 'function') return;
    try {
      // Adresse déjà enregistrée pour ce scénario : la base refuse le doublon (409), sans conséquence.
      // Sans réseau, l'écriture est mise en file d'attente et rejouée dès que possible.
      trySupaWrite('museum_results', {
        method: 'POST',
        prefer: 'return=minimal',
        body: {
          adventure_id: info.adventure_id,
          email: mail,
          team_name: (localStorage.getItem('ff_team_name') || '').slice(0, 30) || null,
          duration_seconds: Math.min(Math.max(Math.round(info.duration || 0), 0), 86400),
          attempts: Math.max(Math.round(info.attempts || 0), 0),
          xp: Math.max(Math.round(info.xp || 0), 0)
        }
      }).catch(function (e) { console.error('Résultat du musée non gardé :', e); });
    } catch (e) { console.error(e); }
  }

  // ── 1. Mise de côté du résultat d'un invité ───────────────────────────
  function record(info) {
    if (!guest() || !info || !info.adventure_id) return;
    museumDone = info.adventure_id === MUSEUM_ID;
    if (museumDone) saveServer(info);
    write({
      adventure_id: info.adventure_id,
      title: info.title || '',
      badge: info.badge || '',
      content_type: info.content_type || '',
      duration: info.duration || 0,
      attempts: info.attempts || 0,
      xp: info.xp || 0,
      email: '',
      at: Date.now()
    });
  }

  // ── 2. Pop-up après « Continuer » ─────────────────────────────────────
  function maybePrompt() {
    if (!guest()) return false;
    var p = read();
    if (!p) return false;
    if (document.getElementById('fc-overlay')) return true;
    showPopup(p);
    return true;
  }

  function close() {
    var ov = document.getElementById('fc-overlay');
    if (ov) ov.remove();
    document.body.style.overflow = '';
  }
  function leave() {
    close();
    finish();
  }
  function home() { if (typeof goBack === 'function') goBack(); }
  // Fin de parcours : page de remerciement pour le scénario du musée, sinon retour à l'accueil
  function finish() {
    if (museumDone) { museumDone = false; showThanks(); } else home();
  }

  // ── Page de remerciement (scénario du musée) ──────────────────────────
  function isIos() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function isInstalled() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true || !!localStorage.getItem('ff_app_installed');
  }
  function showThanks() {
    injectCss();
    var p = read();
    var ov = document.createElement('div');
    ov.id = 'fc-thanks';
    ov.className = 'fc-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'fc-thanks-title');
    var installed = isInstalled();
    ov.innerHTML =
      '<div class="fc-card">' +
        '<div class="fc-head">' +
          (p && p.badge ? '<img class="fc-badge" src="' + esc(p.badge) + '" alt="">' : '') +
          '<h2 class="fc-title" id="fc-thanks-title">Merci d’avoir joué !</h2>' +
        '</div>' +
        '<div class="fc-body fc-done">' +
          '<p>L’équipe Récits d’Aventures vous remercie d’avoir joué à notre escape game au Musée des Beaux-Arts de Draguignan.</p>' +
          (installed ? '' :
            '<p>Si vous avez aimé cet univers, installez notre application gratuite et partez à la découverte de nos autres aventures.</p>' +
            '<button type="button" class="fc-btn" id="fc-install">Installer l’application</button>' +
            '<p class="fc-hint" id="fc-install-help" style="display:none;margin:10px 0 0;text-align:left"></p>') +
          (p && validEmail(localStorage.getItem('ff_prereg_email') || '') ? '<p class="fc-hint" style="margin:0 0 6px">Ton résultat est conservé : crée ton compte plus tard avec l’adresse ' + esc(localStorage.getItem('ff_prereg_email')) + ' pour retrouver ton badge.</p>' : '') +
          '<p style="margin-top:14px"><strong>À bientôt pour suivre les aventures de Flavia Flint !</strong></p>' +
          '<button type="button" class="' + (installed ? 'fc-btn' : 'fc-later') + '" id="fc-thanks-home">' + (installed ? 'Retour à l’accueil' : 'Plus tard, retourner à l’accueil') + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    document.getElementById('fc-thanks-home').addEventListener('click', function () {
      ov.remove();
      document.body.style.overflow = '';
      home();
    });
    var ib = document.getElementById('fc-install');
    if (ib) ib.addEventListener('click', function () {
      var help = document.getElementById('fc-install-help');
      var dp = (typeof deferredPrompt !== 'undefined') ? deferredPrompt : null;
      if (dp && dp.prompt) {
        dp.prompt();
        if (dp.userChoice) dp.userChoice.then(function (c) {
          if (c && c.outcome === 'accepted') { ov.remove(); document.body.style.overflow = ''; home(); }
        });
        return;
      }
      help.textContent = isIos()
        ? 'Sur iPhone ou iPad : touche le bouton Partager (le carré avec une flèche), puis « Sur l’écran d’accueil ».'
        : 'Ouvre le menu de ton navigateur (⋮ ou ⋯), puis choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».';
      help.style.display = 'block';
    });
  }

  function showPopup(p) {
    injectCss();
    var team = localStorage.getItem('ff_team_name') || '';
    var mail = localStorage.getItem('ff_prereg_email') || '';
    var known = team.length >= 2 && validEmail(mail); // équipe et e-mail déjà saisis à la préinscription
    var ov = document.createElement('div');
    ov.id = 'fc-overlay';
    ov.className = 'fc-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'fc-title');
    ov.innerHTML =
      '<div class="fc-card">' +
        '<div class="fc-head">' +
          (p.badge ? '<img class="fc-badge" src="' + esc(p.badge) + '" alt="">' : '') +
          '<h2 class="fc-title" id="fc-title">Garde ton aventure et ton badge</h2>' +
        '</div>' +
        '<div class="fc-body" id="fc-body">' +
          '<p class="fc-lead">Pour sauvegarder ton aventure et collectionner ton badge, il te reste à terminer la création de ton compte. C’est très rapide.</p>' +
          (known ? '<div class="fc-recap" id="fc-recap"><div class="fc-recap-txt"><strong>' + esc(team) + '</strong><span>' + esc(mail) + '</span></div><button type="button" class="fc-link" id="fc-edit">Modifier</button></div>' : '') +
          '<div id="fc-ident"' + (known ? ' style="display:none"' : '') + '>' +
            '<label class="fc-field"><span class="fc-label">Pseudo</span>' +
              '<input class="fc-input" id="fc-pseudo" type="text" maxlength="30" autocomplete="nickname" value="' + esc(team) + '"></label>' +
            '<label class="fc-field"><span class="fc-label">Adresse e-mail</span>' +
              '<input class="fc-input" id="fc-email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" value="' + esc(mail) + '"></label>' +
          '</div>' +
          '<label class="fc-field"><span class="fc-label">Mot de passe</span>' +
            '<input class="fc-input" id="fc-pass" type="password" autocomplete="new-password" minlength="6">' +
            '<span class="fc-hint">6 caractères minimum</span></label>' +
          '<div class="fc-sep"></div>' +
          '<div class="fc-field"><span class="fc-label">Combien de joueurs dans l’équipe ? <span class="fc-opt">(facultatif)</span></span>' +
            '<div class="fc-chips" id="fc-size">' +
              [1,2,3,4,5,6].map(function (n) { return '<button type="button" class="fc-chip" data-n="' + n + '">' + n + (n === 6 ? '+' : '') + '</button>'; }).join('') +
            '</div></div>' +
          '<label class="fc-field"><span class="fc-label">Âge du joueur principal <span class="fc-opt">(facultatif)</span></span>' +
            '<select class="fc-input" id="fc-age"><option value="">Choisir…</option>' +
              AGES.map(function (a) { return '<option value="' + a[0] + '">' + a[1] + '</option>'; }).join('') +
            '</select></label>' +
          '<div class="fc-field"><span class="fc-label">Ville où vous habitez <span class="fc-opt">(facultatif)</span></span>' +
            '<div class="fc-city" id="fc-city-wrap">' +
              '<input class="fc-input" id="fc-city" type="text" autocomplete="off" placeholder="Écris ta ville puis choisis-la">' +
              '<ul class="fc-sug" id="fc-sug" hidden></ul>' +
              '<div class="fc-city-ok" id="fc-city-ok"><span id="fc-city-name"></span><button type="button" class="fc-link" id="fc-city-clear">Changer</button></div>' +
            '</div>' +
            '<label class="fc-check" style="margin:8px 0 0"><input type="checkbox" id="fc-abroad"><span>J’habite hors de France</span></label>' +
          '</div>' +
          '<label class="fc-check"><input type="checkbox" id="fc-parental"><span>Je suis le parent ou tuteur légal et j’autorise la création de ce compte pour mon enfant, conformément au RGPD</span></label>' +
          '<label class="fc-check"><input type="checkbox" id="fc-cgu"><span>J’accepte les <a href="cgu.html" target="_blank" rel="noopener">Conditions Générales d’Utilisation</a> et la <a href="confidentialite.html" target="_blank" rel="noopener">Politique de confidentialité</a></span></label>' +
          '<div class="fc-error" id="fc-error" role="alert"></div>' +
          '<button type="button" class="fc-btn" id="fc-go">Terminer mon compte</button>' +
          '<button type="button" class="fc-later" id="fc-later">Plus tard</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    document.getElementById('fc-go').addEventListener('click', function () { submit(p); });
    document.getElementById('fc-later').addEventListener('click', leave);
    var ed = document.getElementById('fc-edit');
    if (ed) ed.addEventListener('click', function () {
      document.getElementById('fc-recap').style.display = 'none';
      document.getElementById('fc-ident').style.display = '';
      document.getElementById('fc-pseudo').focus();
    });
    initProfileFields();
    ov.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') submit(p); });
  }

  // Taille d'équipe, âge, ville (liste officielle des communes, geo.api.gouv.fr)
  function initProfileFields() {
    profile = { team_size: null, age_range: null, city: null };
    var chips = document.querySelectorAll('#fc-size .fc-chip');
    Array.prototype.forEach.call(chips, function (c) {
      c.addEventListener('click', function () {
        var n = parseInt(c.getAttribute('data-n'), 10);
        profile.team_size = (profile.team_size === n) ? null : n; // second clic = décocher
        Array.prototype.forEach.call(chips, function (x) { x.classList.toggle('fc-on', parseInt(x.getAttribute('data-n'), 10) === profile.team_size); });
      });
    });
    document.getElementById('fc-age').addEventListener('change', function (e) { profile.age_range = e.target.value || null; });

    var inp = document.getElementById('fc-city'), list = document.getElementById('fc-sug');
    var ok = document.getElementById('fc-city-ok'), abroad = document.getElementById('fc-abroad');
    var timer = null, seq = 0;
    function choose(label) {
      profile.city = label;
      list.hidden = true; list.innerHTML = '';
      inp.style.display = 'none';
      document.getElementById('fc-city-name').textContent = label;
      ok.classList.add('fc-on');
    }
    function unchoose() {
      profile.city = null; abroad.checked = false;
      ok.classList.remove('fc-on');
      inp.style.display = ''; inp.value = ''; inp.focus();
    }
    document.getElementById('fc-city-clear').addEventListener('click', unchoose);
    abroad.addEventListener('change', function () {
      if (abroad.checked) { choose('Hors de France'); } else { unchoose(); }
    });
    inp.addEventListener('input', function () {
      clearTimeout(timer);
      var q = inp.value.trim();
      if (q.length < 2) { list.hidden = true; list.innerHTML = ''; return; }
      timer = setTimeout(function () {
        var my = ++seq;
        fetch('https://geo.api.gouv.fr/communes?nom=' + encodeURIComponent(q) + '&fields=nom,codeDepartement&boost=population&limit=6')
          .then(function (r) { return r.ok ? r.json() : []; })
          .then(function (rows) {
            if (my !== seq) return;
            list.innerHTML = '';
            rows.forEach(function (c) {
              var li = document.createElement('li');
              var label = c.nom + ' (' + c.codeDepartement + ')';
              li.innerHTML = esc(c.nom) + ' <small>(' + esc(c.codeDepartement) + ')</small>';
              li.addEventListener('mousedown', function (e) { e.preventDefault(); choose(label); });
              li.addEventListener('touchend', function (e) { e.preventDefault(); choose(label); });
              list.appendChild(li);
            });
            list.hidden = !rows.length;
          })
          .catch(function () { list.hidden = true; }); // liste indisponible : la ville reste facultative
      }, 250);
    });
    inp.addEventListener('blur', function () { setTimeout(function () { list.hidden = true; }, 200); });
  }

  function setError(msg, bad) {
    var el = document.getElementById('fc-error');
    if (el) { el.textContent = msg || ''; el.classList.toggle('fc-on', !!msg); }
    ['fc-pseudo', 'fc-email', 'fc-pass'].forEach(function (id) {
      var i = document.getElementById(id);
      if (i) i.classList.toggle('fc-bad', (bad || []).indexOf(id) !== -1);
    });
  }

  function showDone(html, withLogin) {
    var body = document.getElementById('fc-body');
    if (!body) return;
    body.className = 'fc-body fc-done';
    body.innerHTML = html +
      (withLogin ? '<button type="button" class="fc-btn" id="fc-login">Me connecter</button><button type="button" class="fc-later" id="fc-ok">Fermer</button>'
                 : '<button type="button" class="fc-btn" id="fc-ok">Compris</button>');
    var ok = document.getElementById('fc-ok');
    if (ok) ok.addEventListener('click', leave);
    var lg = document.getElementById('fc-login');
    if (lg) lg.addEventListener('click', function () {
      close();
      if (typeof leaveGuestMode === 'function') leaveGuestMode(); // écran de connexion ; le résultat reste en attente
    });
  }

  async function submit(p) {
    var pseudo = document.getElementById('fc-pseudo').value.trim();
    var email = document.getElementById('fc-email').value.trim();
    var pass = document.getElementById('fc-pass').value;
    var btn = document.getElementById('fc-go');

    if (pseudo.length < 2) return setError('Choisis un pseudo (2 caractères minimum).', ['fc-pseudo']);
    if (!validEmail(email)) return setError('Cette adresse e-mail ne semble pas valide.', ['fc-email']);
    if (pass.length < 6) return setError('Le mot de passe doit faire 6 caractères minimum.', ['fc-pass']);
    if (!document.getElementById('fc-parental').checked) return setError('Le consentement parental est obligatoire.', []);
    if (!document.getElementById('fc-cgu').checked) return setError('Tu dois accepter les CGU pour continuer.', []);
    setError('', []);

    btn.disabled = true;
    btn.textContent = 'Création en cours…';

    try {
      // Pseudo déjà pris ? (même contrôle que l'inscription classique)
      var taken = await supaFetch(
        'players_public?pseudo=ilike.' + encodeURIComponent(escapeIlikePattern(pseudo)) + '&select=id&limit=1'
      ).catch(function () { return null; });
      if (taken && taken.length > 0) {
        btn.disabled = false; btn.textContent = 'Terminer mon compte';
        return setError('Ce pseudo est déjà pris, choisis-en un autre.', ['fc-pseudo']);
      }

      var res = await fetch(SUPA_URL + '/auth/v1/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': SUPA_KEY },
        body: JSON.stringify({ email: email, password: pass, data: { pseudo: pseudo, avatar_emoji: 'avatar1', team_size: profile.team_size, age_range: profile.age_range, city: profile.city } })
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.msg || data.error_description || 'Erreur inscription');

      if (typeof gtag === 'function') gtag('event', 'sign_up', { method: 'email', source: 'fin_scenario' });

      // Adresse déjà utilisée : Supabase répond « ok » avec une identité vide.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        p.email = email; p.profile = profile; write(p);
        return showDone('<p>Un compte existe déjà avec cette adresse. Connecte-toi : ton temps et ton badge seront enregistrés sur ce compte.</p>', true);
      }

      p.email = email; p.profile = profile; write(p);

      if (data.access_token && data.user) {
        // Pas de confirmation d'e-mail exigée : le compte est actif tout de suite.
        localStorage.setItem('ff_access_token', data.access_token);
        if (data.refresh_token) localStorage.setItem('ff_refresh_token', data.refresh_token);
        localStorage.setItem('ff_user', JSON.stringify(data.user));
        localStorage.removeItem('ff_no_persist');
        localStorage.removeItem('ff_guest');
        await loadCurrentPlayer(data.user); // enregistre le résultat via applyPending()
        if (typeof loadAdventures === 'function') loadAdventures();
        close();
        finish();
        return;
      }

      showDone('<p><strong>Compte créé !</strong> Confirme ton adresse e-mail (pense à regarder dans les spams), puis connecte-toi.</p>' +
               '<p>À ta première connexion, ton temps et ton badge seront enregistrés automatiquement.</p>', false);
    } catch (e) {
      btn.disabled = false;
      btn.textContent = 'Terminer mon compte';
      var msg = (typeof translateAuthError === 'function') ? translateAuthError(e) : 'La création a échoué. Réessaie.';
      setError(msg, []);
    }
  }

  // ── 3. Enregistrement du résultat dès que le compte est actif ────────
  async function applyPending() {
    var p = read();
    if (p) await applyResult(p, null);
    await claimFromServer();
  }

  // Résultats gardés côté serveur pour l'adresse (confirmée) de ce compte
  async function claimFromServer() {
    if (applying) return;
    var token = localStorage.getItem('ff_access_token');
    if (!token || typeof currentPlayer === 'undefined' || !currentPlayer || !currentPlayer.id) return;
    var rows;
    try { rows = await supaFetch('rpc/claim_museum_results', { method: 'POST', body: {} }); }
    catch (e) { return; } // fonction indisponible : sans conséquence, nouvel essai à la prochaine connexion
    if (!Array.isArray(rows)) return;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      await applyResult({
        adventure_id: r.adventure_id,
        title: 'Dans le secret des œuvres',
        content_type: 'balade_decouverte',
        duration: r.duration_seconds || 0,
        attempts: r.attempts || 0,
        xp: r.xp || 0,
        email: r.email
      }, r.id);
    }
  }

  async function applyResult(p, serverId) {
    if (!p || applying) return;
    var token = localStorage.getItem('ff_access_token');
    if (!token || typeof currentPlayer === 'undefined' || !currentPlayer || !currentPlayer.id) return;

    var userEmail = '';
    try { userEmail = (JSON.parse(localStorage.getItem('ff_user') || '{}').email || '').toLowerCase(); } catch (e) {}
    // Résultat réservé à l'adresse utilisée pour créer le compte.
    if (p.email && userEmail && p.email.toLowerCase() !== userEmail) return;

    applying = true;
    try {
      var uid = currentPlayer.id;
      var existing = await supaFetch('adventure_completions?player_id=eq.' + uid + '&adventure_id=eq.' + p.adventure_id + '&select=id');
      var first = !existing.length;

      if (first) {
        var reward = p.content_type === 'tresors_oublies' ? COMPASS_PER_TRESOR : COMPASS_PER_ADVENTURE;
        var before = await readCompassBalance(uid);

        await trySupaWrite('adventure_completions', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates',
          body: {
            player_id: uid,
            adventure_id: p.adventure_id,
            total_duration_seconds: p.duration || 0,
            total_attempts: p.attempts || 0,
            total_xp_earned: p.xp || 0
          }
        });

        if (p.xp > 0) {
          var cur = currentPlayer.total_xp || 0;
          try {
            var row = await supaFetch('players?id=eq.' + uid + '&select=total_xp');
            cur = (row[0] && row[0].total_xp != null) ? row[0].total_xp : cur;
          } catch (e) {}
          await trySupaWrite('players?id=eq.' + uid, { method: 'PATCH', prefer: 'return=minimal', body: { total_xp: cur + p.xp } });
          currentPlayer.total_xp = cur + p.xp;
        }
        if (typeof awardCompasses === 'function') awardCompasses(uid, reward, before);
      }

      // Profil saisi à la création du compte (équipe, âge, ville) — n'empêche jamais l'enregistrement du badge
      var pr = p.profile || {}, patch = {};
      if (pr.team_size) patch.team_size = pr.team_size;
      if (pr.age_range) patch.age_range = pr.age_range;
      if (pr.city) patch.city = pr.city;
      if (Object.keys(patch).length) {
        try { await supaFetch('players?id=eq.' + uid, { method: 'PATCH', prefer: 'return=minimal', body: patch }); }
        catch (e) { console.error('Profil joueur non enregistré :', e); }
      }

      if (serverId) {
        try { await supaFetch('rpc/mark_museum_result_claimed', { method: 'POST', body: { p_id: serverId } }); } catch (e) { console.error(e); }
      } else {
        localStorage.removeItem(KEY);
      }
      if (typeof checkAndAwardTitles === 'function') checkAndAwardTitles();
      if (typeof showToast === 'function' && (first || !serverId)) {
        showToast(first ? 'Badge « ' + (p.title || 'du scénario') + ' » ajouté à ta collection !' : 'Ton compte a retrouvé ta partie.', 4500);
      }
    } catch (e) {
      console.error('Enregistrement du résultat en attente :', e); // le résultat reste en attente, nouvel essai à la prochaine connexion
    } finally {
      applying = false;
    }
  }

  window.FinCompte = { record: record, maybePrompt: maybePrompt, applyPending: applyPending };
})();
