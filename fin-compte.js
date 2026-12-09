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

  // ── 1. Mise de côté du résultat d'un invité ───────────────────────────
  function record(info) {
    if (!guest() || !info || !info.adventure_id) return;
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
    if (typeof goBack === 'function') goBack();
  }

  function showPopup(p) {
    injectCss();
    var team = localStorage.getItem('ff_team_name') || '';
    var mail = localStorage.getItem('ff_prereg_email') || '';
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
          '<label class="fc-field"><span class="fc-label">Pseudo</span>' +
            '<input class="fc-input" id="fc-pseudo" type="text" maxlength="30" autocomplete="nickname" value="' + esc(team) + '"></label>' +
          '<label class="fc-field"><span class="fc-label">Adresse e-mail</span>' +
            '<input class="fc-input" id="fc-email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" value="' + esc(mail) + '"></label>' +
          '<label class="fc-field"><span class="fc-label">Mot de passe</span>' +
            '<input class="fc-input" id="fc-pass" type="password" autocomplete="new-password" minlength="6">' +
            '<span class="fc-hint">6 caractères minimum</span></label>' +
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
    ov.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') submit(p); });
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
        body: JSON.stringify({ email: email, password: pass, data: { pseudo: pseudo, avatar_emoji: 'avatar1' } })
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.msg || data.error_description || 'Erreur inscription');

      if (typeof gtag === 'function') gtag('event', 'sign_up', { method: 'email', source: 'fin_scenario' });

      // Adresse déjà utilisée : Supabase répond « ok » avec une identité vide.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        p.email = email; write(p);
        return showDone('<p>Un compte existe déjà avec cette adresse. Connecte-toi : ton temps et ton badge seront enregistrés sur ce compte.</p>', true);
      }

      p.email = email; write(p);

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
        if (typeof goBack === 'function') goBack();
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

      localStorage.removeItem(KEY);
      if (typeof checkAndAwardTitles === 'function') checkAndAwardTitles();
      if (typeof showToast === 'function') {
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
