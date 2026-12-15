// =====================================================================
// Admin — page « Prospection » (GRC B2B : mairies, offices de tourisme, associations…)
// Données : tables crm_* (Supabase, RLS admin uniquement). Utilise supa() et escapeHtml() d'admin.html.
// Envoi : manuel pour l'instant (copier le brouillon, envoyer depuis Gmail, puis « Marqué envoyé »).
// =====================================================================
(function () {
  const LIEN = 'https://app.recitsdaventures.com/presentation/?utm_source=email&utm_medium=prospection&utm_campaign=collectivites';
  const TYPES = { mairie:'Mairie', intercommunalite:'Intercommunalité', office_tourisme:'Office de tourisme', organisme_tourisme:'Organisme de tourisme', association:'Association', musee:'Musée', site_patrimoine:'Site de patrimoine', domaine_viticole:'Domaine viticole', chateau:'Château', hebergement:'Hébergement', accueil_jeunesse:'Accueil jeunesse', relais:'Relais', media:'Média', autre:'Autre' };
  const STATUTS = { a_contacter:'À contacter', contacte:'Contactée', a_repondu:'A répondu', interesse:'Intéressée', rdv:'RDV', client:'Client', refus:'Refus', exclu:'Exclue' };
  const ZONES = { dracenie:'Dracénie', var:'Var', hors_var:'Hors Var' };
  const CATEGORIES = { reponse:'Réponse', interesse:'Intéressée', refus:'Refus', absence:'Absence (réponse auto)', rebond:'Rebond (adresse invalide)', opposition:'Opposition (STOP)', autre:'Autre' };
  const e = (s) => escapeHtml(s);
  const st = { tab: 'orgs', orgs: [], contacts: [], templates: [], relances: [], sequences: [], filtre: { type: '', zone: '', statut: '', q: '' }, selection: new Set() };

  function opts(map, selected, withAll) {
    return (withAll ? `<option value="">${withAll}</option>` : '') +
      Object.entries(map).map(([k, v]) => `<option value="${e(k)}"${k === selected ? ' selected' : ''}>${e(v)}</option>`).join('');
  }
  const inp = 'padding:8px 10px;border:1px solid var(--gray-brd);border-radius:8px;font-size:13px;';

  window.loadProspectionPage = async function () {
    const root = document.getElementById('page-prospection');
    if (!root) return;
    if (!root.dataset.ready) {
      root.dataset.ready = '1';
      root.innerHTML = `
        <div style="display:flex;gap:8px;margin-bottom:16px;border-bottom:2px solid var(--gray-brd);">
          <button class="b2b-tab active" data-t="orgs">🏛️ Organisations</button>
          <button class="b2b-tab" data-t="contacts">✉️ Contacts</button>
          <button class="b2b-tab" data-t="relances">⏰ Relances dues</button>
          <button class="b2b-tab" data-t="modeles">📝 Modèles</button>
        </div>
        <div id="pros-body"></div>`;
      root.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
        root.querySelectorAll('[data-t]').forEach(x => x.classList.remove('active'));
        b.classList.add('active'); st.tab = b.dataset.t; render();
      });
    }
    await render();
  };

  async function load() {
    const [orgs, contacts, templates, sequences] = await Promise.all([
      supa('GET', 'crm_organisations', null, '?select=*&order=priorite.asc,nom.asc&limit=2000'),
      supa('GET', 'crm_contacts', null, '?select=*&order=created_at.desc&limit=5000'),
      supa('GET', 'crm_templates', null, '?select=*&order=created_at.asc'),
      supa('GET', 'crm_sequences', null, '?select=*&order=created_at.asc')
    ]);
    st.orgs = orgs; st.contacts = contacts; st.templates = templates; st.sequences = sequences;
  }

  async function render() {
    const body = document.getElementById('pros-body');
    body.innerHTML = '<div style="padding:24px;color:#6B7280;">Chargement…</div>';
    try {
      await load();
      if (st.tab === 'orgs') renderOrgs(body);
      else if (st.tab === 'contacts') renderContacts(body);
      else if (st.tab === 'relances') await renderRelances(body);
      else renderModeles(body);
    } catch (err) {
      body.innerHTML = `<div style="padding:24px;color:#B91C1C;">Erreur : ${e(err.message)}</div>`;
    }
  }

  // ---------- Modale générique ----------
  function modal(titre, html, onSave, saveLabel) {
    const m = document.createElement('div');
    m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;';
    m.innerHTML = `<div style="background:#fff;border-radius:14px;max-width:640px;width:100%;max-height:90vh;overflow:auto;padding:22px;">
      <div style="font-weight:700;font-size:17px;margin-bottom:14px;">${e(titre)}</div>
      <div id="pm-body">${html}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">
        <button class="btn btn-sm" id="pm-cancel">Annuler</button>
        ${onSave ? `<button class="btn btn-primary btn-sm" id="pm-save">${e(saveLabel || 'Enregistrer')}</button>` : ''}
      </div></div>`;
    document.body.appendChild(m);
    const close = () => m.remove();
    m.querySelector('#pm-cancel').onclick = close;
    m.addEventListener('mousedown', ev => { if (ev.target === m) close(); });
    if (onSave) m.querySelector('#pm-save').onclick = async () => {
      try { await onSave(m); close(); await render(); } catch (err) { showToast(err.message, true); }
    };
    return m;
  }
  const val = (m, id) => (m.querySelector('#' + id)?.value || '').trim();
  const field = (label, control) => `<label style="display:block;margin-bottom:10px;font-size:12px;color:#6B7280;">${e(label)}<br>${control}</label>`;

  // ---------- Organisations ----------
  function renderOrgs(body) {
    const f = st.filtre;
    const nbContacts = {};
    st.contacts.forEach(c => { nbContacts[c.organisation_id] = (nbContacts[c.organisation_id] || 0) + 1; });
    const rows = st.orgs.filter(o =>
      (!f.type || o.type === f.type) && (!f.zone || o.zone === f.zone) && (!f.statut || o.statut === f.statut) &&
      (!f.q || (o.nom + ' ' + (o.commune || '')).toLowerCase().includes(f.q.toLowerCase())));
    const count = {}; st.orgs.forEach(o => { count[o.statut] = (count[o.statut] || 0) + 1; });
    const parType = {}, avecMail = {};
    st.orgs.forEach(o => { parType[o.type] = (parType[o.type] || 0) + 1; if (nbContacts[o.id]) avecMail[o.type] = (avecMail[o.type] || 0) + 1; });
    const tuilesTypes = Object.keys(TYPES).filter(t => parType[t]).sort((a, b) => parType[b] - parType[a]).map(t =>
      `<div data-type-tuile="${e(t)}" style="cursor:pointer;background:${f.type === t ? '#EEF2FF' : '#fff'};border:1px solid var(--gray-brd);border-radius:10px;padding:8px 14px;min-width:92px;"><div style="font-size:20px;font-weight:700;">${parType[t]}</div><div style="font-size:11px;color:#6B7280;">${e(TYPES[t])}</div><div style="font-size:10px;color:#9CA3AF;">${avecMail[t] || 0} avec e-mail</div></div>`).join('');
    body.innerHTML = `
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <div style="background:#111827;color:#fff;border-radius:10px;padding:8px 14px;"><div style="font-size:20px;font-weight:700;">${st.orgs.length}</div><div style="font-size:11px;opacity:.8;">Total</div></div>
        ${tuilesTypes}
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px;">
        ${['a_contacter','contacte','a_repondu','interesse','rdv','refus','exclu'].map(s => `<div style="background:#fff;border:1px solid var(--gray-brd);border-radius:10px;padding:8px 14px;"><div style="font-size:20px;font-weight:700;">${count[s] || 0}</div><div style="font-size:11px;color:#6B7280;">${STATUTS[s]}</div></div>`).join('')}
      </div>
      <div class="section-header" style="gap:8px;flex-wrap:wrap;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <input id="pf-q" placeholder="Rechercher…" value="${e(f.q)}" style="${inp}">
          <select id="pf-type" style="${inp}">${opts(TYPES, f.type, 'Tous types')}</select>
          <select id="pf-zone" style="${inp}">${opts(ZONES, f.zone, 'Toutes zones')}</select>
          <select id="pf-statut" style="${inp}">${opts(STATUTS, f.statut, 'Tous statuts')}</select>
        </div>
        <button class="btn btn-primary" id="p-add-org">+ Organisation</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Organisation</th><th>Type</th><th>Zone</th><th>Prio</th><th>Statut</th><th>Contacts</th><th></th></tr></thead><tbody>
      ${rows.map(o => `<tr>
        <td><strong>${e(o.nom)}</strong><br><small style="color:#9CA3AF;">${e(o.commune || '')}${o.exclu_motif ? ' · ' + e(o.exclu_motif) : ''}</small></td>
        <td>${e(TYPES[o.type] || o.type)}</td><td>${e(ZONES[o.zone] || o.zone)}</td><td>${o.priorite}</td>
        <td><select data-statut="${e(o.id)}" style="${inp}">${opts(STATUTS, o.statut)}</select></td>
        <td>${nbContacts[o.id] || 0}</td>
        <td style="white-space:nowrap;"><button class="btn btn-sm" data-addc="${e(o.id)}">+ Contact</button> <button class="btn btn-sm" data-rep="${e(o.id)}">Réponse reçue</button></td>
      </tr>`).join('') || '<tr><td colspan="7" style="padding:20px;color:#9CA3AF;">Aucune organisation.</td></tr>'}
      </tbody></table></div>`;
    const bind = (id, k) => body.querySelector(id).onchange = ev => { st.filtre[k] = ev.target.value; renderOrgs(body); };
    bind('#pf-type', 'type'); bind('#pf-zone', 'zone'); bind('#pf-statut', 'statut');
    body.querySelector('#pf-q').oninput = ev => { st.filtre.q = ev.target.value; renderOrgs(body); body.querySelector('#pf-q').focus(); };
    body.querySelectorAll('[data-type-tuile]').forEach(d => d.onclick = () => { st.filtre.type = st.filtre.type === d.dataset.typeTuile ? '' : d.dataset.typeTuile; renderOrgs(body); });
    body.querySelector('#p-add-org').onclick = () => modalOrg();
    body.querySelectorAll('[data-statut]').forEach(s => s.onchange = async () => {
      let motif = null;
      if (s.value === 'exclu') { motif = prompt('Motif de l\'exclusion (ex. employeur, partenaire déjà suivi) :') || 'exclu'; }
      try { await supa('PATCH', 'crm_organisations', { statut: s.value, exclu_motif: motif }, `?id=eq.${s.dataset.statut}`); showToast('Statut mis à jour'); await render(); }
      catch (err) { showToast(err.message, true); }
    });
    body.querySelectorAll('[data-addc]').forEach(b => b.onclick = () => modalContact(b.dataset.addc));
    body.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => modalReponse(b.dataset.rep));
  }

  function modalOrg() {
    modal('Nouvelle organisation', `
      ${field('Nom', `<input id="o-nom" style="${inp}width:100%;">`)}
      ${field('Type', `<select id="o-type" style="${inp}width:100%;">${opts(TYPES, 'mairie')}</select>`)}
      ${field('Commune', `<input id="o-commune" style="${inp}width:100%;">`)}
      ${field('Zone', `<select id="o-zone" style="${inp}width:100%;">${opts(ZONES, 'dracenie')}</select>`)}
      ${field('Site web', `<input id="o-site" style="${inp}width:100%;">`)}
      ${field('Priorité (1 = haute)', `<input id="o-prio" type="number" min="1" max="5" value="3" style="${inp}width:100%;">`)}`,
      async (m) => {
        if (!val(m, 'o-nom')) throw new Error('Nom obligatoire');
        await supa('POST', 'crm_organisations', { nom: val(m, 'o-nom'), type: val(m, 'o-type'), commune: val(m, 'o-commune') || null, zone: val(m, 'o-zone'), site_web: val(m, 'o-site') || null, priorite: parseInt(val(m, 'o-prio'), 10) || 3, source: 'saisie manuelle' });
      });
  }

  function modalContact(orgId) {
    const org = st.orgs.find(o => o.id === orgId);
    modal('Nouveau contact — ' + (org ? org.nom : ''), `
      ${field('Adresse e-mail', `<input id="c-mail" type="email" style="${inp}width:100%;">`)}
      ${field('Type', `<select id="c-type" style="${inp}width:100%;"><option value="generique">Générique (contact@, mairie@…)</option><option value="nominatif">Nominatif (prenom.nom@…)</option></select>`)}
      ${field('Nom / fonction (facultatif)', `<input id="c-nom" style="${inp}width:100%;">`)}
      ${field('Page source de l\'adresse (preuve, obligatoire)', `<input id="c-src" placeholder="https://…" style="${inp}width:100%;">`)}
      <div style="font-size:12px;color:#B45309;">Adresses nominatives : à éviter sauf fonction publique du poste. Toujours garder la source.</div>`,
      async (m) => {
        const mail = val(m, 'c-mail').toLowerCase();
        if (!mail) throw new Error('Adresse obligatoire');
        if (!val(m, 'c-src')) throw new Error('Indiquez la page où vous avez trouvé l\'adresse');
        await supa('POST', 'crm_contacts', { organisation_id: orgId, email: mail, email_type: val(m, 'c-type'), nom: val(m, 'c-nom') || null, source: 'site public', source_url: val(m, 'c-src') });
      });
  }

  function modalReponse(orgId) {
    const org = st.orgs.find(o => o.id === orgId);
    const cs = st.contacts.filter(c => c.organisation_id === orgId);
    modal('Réponse reçue — ' + (org ? org.nom : ''), `
      ${field('Catégorie', `<select id="r-cat" style="${inp}width:100%;">${opts(CATEGORIES, 'reponse')}</select>`)}
      ${field('Adresse qui a répondu', `<select id="r-from" style="${inp}width:100%;">${cs.map(c => `<option value="${e(c.id)}">${e(c.email)}</option>`).join('') || '<option value="">(aucun contact)</option>'}</select>`)}
      ${field('Résumé (facultatif)', `<textarea id="r-txt" rows="3" style="${inp}width:100%;"></textarea>`)}
      <div style="font-size:12px;color:#6B7280;">Toute réponse humaine (hors absence/rebond) arrête automatiquement les relances de cette organisation. « Opposition » met l'adresse en liste d'opposition définitive.</div>`,
      async (m) => {
        const c = cs.find(x => x.id === val(m, 'r-from'));
        await supa('POST', 'crm_messages', { organisation_id: orgId, contact_id: c ? c.id : null, direction: 'entrant', categorie: val(m, 'r-cat'), expediteur: c ? c.email : null, sujet: 'Réponse saisie à la main', extrait: val(m, 'r-txt').slice(0, 500) || null, date_message: new Date().toISOString() });
        showToast('Réponse enregistrée, relances mises à jour');
      }, 'Enregistrer');
  }

  // ---------- Contacts ----------
  function renderContacts(body) {
    const org = Object.fromEntries(st.orgs.map(o => [o.id, o]));
    const seq = st.sequences[0];
    body.innerHTML = `
      <div class="section-header"><div class="section-title">${st.contacts.length} contact(s)</div>
        <div style="display:flex;gap:8px;"><button class="btn btn-sm" id="p-opp">Mettre en opposition</button>
        <button class="btn btn-primary btn-sm" id="p-enrol" ${seq ? '' : 'disabled'}>Inscrire la sélection${seq ? ' : ' + e(seq.nom) : ''}</button></div></div>
      <div class="table-wrap"><table><thead><tr><th></th><th>E-mail</th><th>Organisation</th><th>Type</th><th>Statut</th><th>Source</th></tr></thead><tbody>
      ${st.contacts.map(c => `<tr>
        <td><input type="checkbox" data-sel="${e(c.id)}" ${st.selection.has(c.id) ? 'checked' : ''}></td>
        <td>${e(c.email)}</td><td>${e(org[c.organisation_id]?.nom || '—')}</td><td>${e(c.email_type)}</td><td>${e(c.statut)}</td>
        <td>${c.source_url ? `<a href="${e(c.source_url)}" target="_blank" rel="noopener noreferrer">source</a>` : '—'}</td></tr>`).join('') || '<tr><td colspan="6" style="padding:20px;color:#9CA3AF;">Aucun contact. Ajoutez-les depuis l\'onglet Organisations (« + Contact »).</td></tr>'}
      </tbody></table></div>`;
    body.querySelectorAll('[data-sel]').forEach(cb => cb.onchange = () => cb.checked ? st.selection.add(cb.dataset.sel) : st.selection.delete(cb.dataset.sel));
    body.querySelector('#p-enrol').onclick = async () => {
      const ids = [...st.selection]; if (!ids.length) return showToast('Sélectionnez des contacts', true);
      if (!confirm(`Inscrire ${ids.length} contact(s) ? Les contacts exclus, en opposition ou déjà inscrits sont ignorés automatiquement. Rien n'est envoyé : les brouillons apparaissent dans « Relances dues ».`)) return;
      try { const n = await supa('POST', 'rpc/crm_enrol', { p_contact_ids: ids, p_sequence_id: seq.id }); st.selection.clear(); showToast(`${n} contact(s) inscrit(s) sur ${ids.length}`); await render(); }
      catch (err) { showToast(err.message, true); }
    };
    body.querySelector('#p-opp').onclick = async () => {
      const ids = [...st.selection]; if (!ids.length) return showToast('Sélectionnez des contacts', true);
      if (!confirm(`Mettre ${ids.length} adresse(s) en liste d'opposition ? C'est définitif : elles ne seront plus jamais contactées.`)) return;
      try {
        for (const id of ids) { const c = st.contacts.find(x => x.id === id); if (c) await supa('POST', 'crm_opposition', { email: c.email.toLowerCase(), motif: 'saisie manuelle' }); }
        st.selection.clear(); showToast('Adresses en opposition'); await render();
      } catch (err) { showToast(err.message, true); }
    };
  }

  // ---------- Relances dues ----------
  function fill(txt, r) {
    const org = st.orgs.find(o => o.id === r.organisation_id) || {};
    return String(txt).replace(/\{\{nom_organisation\}\}/g, org.nom || r.organisation || '').replace(/\{\{commune\}\}/g, org.commune || '').replace(/\{\{lien\}\}/g, LIEN);
  }
  async function renderRelances(body) {
    st.relances = await supa('GET', 'crm_relances_dues', null, '?select=*&order=prochaine_action_at.asc&limit=200');
    body.innerHTML = `
      <div class="section-header"><div class="section-title">${st.relances.length} message(s) à envoyer</div></div>
      <div style="font-size:12px;color:#6B7280;margin-bottom:12px;">Mode brouillon : copiez le message, envoyez-le depuis votre boîte, puis cliquez « Marqué envoyé » pour programmer la relance suivante. Les organisations qui ont répondu n'apparaissent plus ici.</div>
      <div class="table-wrap"><table><thead><tr><th>Organisation</th><th>E-mail</th><th>Étape</th><th></th></tr></thead><tbody>
      ${st.relances.map(r => `<tr><td><strong>${e(r.organisation)}</strong></td><td>${e(r.email)}</td><td>${r.etape}</td>
        <td style="white-space:nowrap;"><button class="btn btn-sm" data-prev="${e(r.enrolment_id)}">Voir le brouillon</button></td></tr>`).join('') || '<tr><td colspan="4" style="padding:20px;color:#9CA3AF;">Rien à envoyer pour le moment.</td></tr>'}
      </tbody></table></div>`;
    body.querySelectorAll('[data-prev]').forEach(b => b.onclick = () => {
      const r = st.relances.find(x => x.enrolment_id === b.dataset.prev); const t = st.templates.find(x => x.id === r.template_id);
      if (!t) return showToast('Modèle introuvable', true);
      const sujet = fill(t.sujet, r), corps = fill(t.corps, r);
      const m = modal(`Brouillon — ${r.organisation}`, `
        <div style="font-size:12px;color:#6B7280;">À : <strong>${e(r.email)}</strong></div>
        ${field('Objet', `<input id="b-sujet" readonly value="${e(sujet)}" style="${inp}width:100%;">`)}
        ${field('Message', `<textarea id="b-corps" readonly rows="14" style="${inp}width:100%;">${e(corps)}</textarea>`)}
        <button class="btn btn-sm" id="b-copy">Copier objet + message</button>`,
        async () => {
          await supa('POST', 'crm_messages', { organisation_id: r.organisation_id, contact_id: r.contact_id, enrolment_id: r.enrolment_id, direction: 'sortant', categorie: r.etape === 1 ? 'envoi' : 'relance', destinataire: r.email, sujet, extrait: corps.slice(0, 500), date_message: new Date().toISOString() });
          showToast('Marqué envoyé, prochaine relance programmée');
        }, 'Marqué envoyé');
      m.querySelector('#b-copy').onclick = () => { navigator.clipboard.writeText(sujet + '\n\n' + corps).then(() => showToast('Copié')); };
    });
  }

  // ---------- Modèles ----------
  function renderModeles(body) {
    body.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Modèle</th><th>Objet</th><th></th></tr></thead><tbody>
      ${st.templates.map(t => `<tr><td><strong>${e(t.nom)}</strong></td><td>${e(t.sujet)}</td><td><button class="btn btn-sm" data-edit="${e(t.id)}">Modifier</button></td></tr>`).join('')}
      </tbody></table></div>
      <div style="font-size:12px;color:#6B7280;margin-top:10px;">Variables : {{nom_organisation}}, {{commune}}, {{lien}}. Gardez la mention « STOP » en bas du premier message.</div>`;
    body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
      const t = st.templates.find(x => x.id === b.dataset.edit);
      modal('Modifier : ' + t.nom, `
        ${field('Objet', `<input id="t-sujet" value="${e(t.sujet)}" style="${inp}width:100%;">`)}
        ${field('Message', `<textarea id="t-corps" rows="14" style="${inp}width:100%;">${e(t.corps)}</textarea>`)}`,
        async (m) => { await supa('PATCH', 'crm_templates', { sujet: val(m, 't-sujet'), corps: m.querySelector('#t-corps').value }, `?id=eq.${t.id}`); });
    });
  }
})();
