/*
 * admin-carte.js — page « Carte » de l'admin : toutes les caches virtuelles et
 * tous les scénarios sur OpenStreetMap, filtres, brouillons en gris, fiche de
 * modification/validation dans la colonne de droite.
 *
 * S'appuie sur les fonctions et variables globales d'admin.html : supa,
 * loadAdventures, adventures, allCaches, allCollections, openModal,
 * cacheFormHtml, readCacheForm, handleCoordPaste, parseCoord, escapeHtml,
 * showToast, setLoading, uploadSimpleImage.
 * Leaflet, markercluster et flavia-markers.js ne sont chargés qu'à la première
 * ouverture de la page.
 */
(function () {
  'use strict';

  const CATEGORIES = {
    cache:        { label: 'Échos du Patrimoine' },
    chasse:       { label: 'Chasses de Flavia' },
    enquete:      { label: 'Enquêtes de Flavia' },
    coffre:       { label: 'Coffres cachés' },
    unclassified: { label: 'Non classés' }
  };
  const PAGE_SIZE = 1000; // plafond par requête de l'API Supabase

  const state = {
    items: [],
    cats: new Set(Object.keys(CATEGORIES)),
    status: 'all',
    commune: 'all',
    collection: 'all',
    search: '',
    sharedOnly: false,
    selectedKey: null,
    dirty: false,
    uploading: 0,
    saving: false,
    built: false,
    loading: false,
    fitted: false
  };

  let map = null, cacheLayer = null, advLayer = null, selMarker = null, selCircle = null;
  let libsPromise = null;

  const $ = id => document.getElementById(id);
  const esc = s => escapeHtml(s ?? '');
  const isActive = () => !!$('page-carte')?.classList.contains('active');
  const isDraft = it => it.status !== 'published';
  const hasPos = it => Number.isFinite(it.lat) && Number.isFinite(it.lng);
  const itemByKey = key => state.items.find(i => i.key === key) || null;
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const posKey = it => `${it.lat.toFixed(6)},${it.lng.toFixed(6)}`;

  // ── Chargement paresseux des bibliothèques ──
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { s.remove(); reject(new Error('Impossible de charger ' + src)); };
      document.head.appendChild(s);
    });
  }
  function loadCss(href) {
    if (document.querySelector(`link[href="${href}"]`)) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    document.head.appendChild(l);
  }
  function loadLibs() {
    if (!libsPromise) {
      loadCss('https://unpkg.com/leaflet@1.9.4/dist/leaflet.css');
      loadCss('https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css');
      libsPromise = (async () => {
        if (!window.L) await loadScript('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js');
        if (!window.L.markerClusterGroup) await loadScript('https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js');
        if (!window.FlaviaMarkers) await loadScript('flavia-markers.js');
        window.FlaviaMarkers.ensure();
      })().catch(e => { libsPromise = null; throw e; });
    }
    return libsPromise;
  }

  // ── Données ──
  function advCategory(a) {
    if (a.content_type === 'chasse_tresor_flavia') return 'chasse';
    if (a.content_type === 'balade_decouverte') return 'enquete';
    if (a.content_type === 'tresors_oublies') return 'coffre';
    return 'unclassified';
  }
  // Même correspondance que advMarkerCategory() côté joueur (index.html).
  function advMarkerCategory(a) {
    if (a.content_type === 'tresors_oublies') return 'tresor';
    if (a.content_type === 'balade_decouverte') {
      const bySubTheme = { patrimoine: 'patrimoine', biodiversite: 'nature', arts_metiers: 'savoir_faire', legendes: 'legende' };
      return bySubTheme[a.sub_theme] || 'nature';
    }
    return 'chasses';
  }
  // Même priorité que la carte joueur : coordonnées principales, sinon 1re étape.
  function advPosition(a) {
    const main = [parseCoord(a.main_lat), parseCoord(a.main_lng)];
    if (main[0] !== null && main[1] !== null) return { lat: main[0], lng: main[1], source: 'main' };
    const step = (a.steps || [])[0];
    const first = [parseCoord(step?.lat), parseCoord(step?.lng)];
    if (first[0] !== null && first[1] !== null) return { lat: first[0], lng: first[1], source: 'step' };
    return { lat: null, lng: null, source: 'none' };
  }
  function cacheItem(c) {
    return {
      key: 'c:' + c.id, type: 'cache', id: c.id, cat: 'cache',
      title: c.title || '(sans titre)', status: c.status,
      lat: parseCoord(c.lat), lng: parseCoord(c.lng),
      commune: c.commune || '', collectionId: c.collection_id || '', raw: c
    };
  }
  function advItem(a) {
    const p = advPosition(a);
    return {
      key: 'a:' + a.id, type: 'adv', id: a.id, cat: advCategory(a),
      title: a.title || '(sans titre)', status: a.status,
      lat: p.lat, lng: p.lng, posSource: p.source,
      commune: a.location || '', collectionId: a.collection_id || '', raw: a
    };
  }

  async function fetchAllCaches() {
    const rows = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await supa('GET', 'virtual_caches', null,
        `?select=*&order=created_at.desc,id.asc&limit=${PAGE_SIZE}&offset=${offset}`);
      rows.push(...page);
      if (page.length < PAGE_SIZE) return rows;
    }
  }

  async function reload() {
    if (state.loading) return;
    state.loading = true;
    setLoading(true);
    try {
      const [caches, collections] = await Promise.all([
        fetchAllCaches(),
        supa('GET', 'collections', null, '?order=name.asc'),
        loadAdventures() // remplit la variable globale `adventures`, utilisée par openModal()
      ]);
      allCaches = caches;
      allCollections = collections;
      state.items = [...adventures.map(advItem), ...caches.map(cacheItem)];
      renderFilterOptions();
      render();
      if (!state.fitted) { state.fitted = true; fitToVisible(); }
      // On ne réécrit pas une fiche en cours de saisie.
      if (!state.dirty && !state.uploading) {
        if (state.selectedKey && itemByKey(state.selectedKey)) showSelected();
        else clearSelection();
      }
    } catch (e) {
      showToast('Erreur chargement carte : ' + e.message, true);
    } finally {
      state.loading = false;
      setLoading(false);
    }
  }

  // ── Filtres ──
  function sharedPositions() {
    const count = {};
    state.items.filter(i => i.type === 'cache' && hasPos(i)).forEach(i => {
      count[posKey(i)] = (count[posKey(i)] || 0) + 1;
    });
    return count;
  }
  function matches(it, shared, ignoreCategory) {
    if (!ignoreCategory && !state.cats.has(it.cat)) return false;
    if (state.status === 'published' && isDraft(it)) return false;
    if (state.status === 'draft' && !isDraft(it)) return false;
    if (state.commune !== 'all') {
      // Les caches ont une commune exacte ; les scénarios un lieu en texte libre.
      const ok = it.type === 'cache' ? it.commune === state.commune : norm(it.commune).includes(norm(state.commune));
      if (!ok) return false;
    }
    if (state.collection !== 'all' && it.collectionId !== state.collection) return false;
    if (state.search && !norm(it.title).includes(norm(state.search))) return false;
    if (state.sharedOnly && !(it.type === 'cache' && hasPos(it) && shared[posKey(it)] > 1)) return false;
    return true;
  }
  function visibleItems() {
    const shared = sharedPositions();
    return state.items.filter(i => matches(i, shared, false));
  }

  function renderFilterOptions() {
    const communes = [...new Set(state.items.filter(i => i.type === 'cache' && i.commune).map(i => i.commune))]
      .sort((a, b) => a.localeCompare(b, 'fr'));
    if (state.commune !== 'all' && !communes.includes(state.commune)) state.commune = 'all';
    $('cm-commune').innerHTML = '<option value="all">Toutes les communes</option>' +
      communes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    $('cm-commune').value = state.commune;

    if (state.collection !== 'all' && !allCollections.some(c => c.id === state.collection)) state.collection = 'all';
    $('cm-collection').innerHTML = '<option value="all">Toutes les collections</option>' +
      allCollections.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    $('cm-collection').value = state.collection;
  }

  function renderChips() {
    const shared = sharedPositions();
    $('cm-chips').innerHTML = Object.entries(CATEGORIES).map(([key, cat]) => {
      if (key === 'unclassified' && !state.items.some(i => i.cat === key)) return '';
      const list = state.items.filter(i => i.cat === key && matches(i, shared, true));
      const drafts = list.filter(isDraft).length;
      const on = state.cats.has(key);
      return `<button type="button" class="cm-chip${on ? ' on' : ''}" data-cat="${key}" aria-pressed="${on}">
        ${esc(cat.label)} <span>${list.length}</span>${drafts ? `<em>${drafts} brouillon${drafts > 1 ? 's' : ''}</em>` : ''}
      </button>`;
    }).join('');
  }

  // ── Carte ──
  function iconFor(it) {
    const icon = it.type === 'cache'
      ? FlaviaMarkers.cacheIcon('discover')
      : FlaviaMarkers.icon(advMarkerCategory(it.raw), 'discover');
    if (isDraft(it)) icon.options.className += ' cm-draft';
    return icon;
  }
  function clusterIconFor(cluster) {
    const kids = cluster.getAllChildMarkers();
    const drafts = kids.filter(m => m.options.cmDraft).length;
    const tone = drafts === kids.length ? ' all-draft' : drafts ? ' some-draft' : '';
    return L.divIcon({
      className: 'cm-cluster-wrap',
      html: `<div class="cm-cluster${tone}" title="${kids.length} points, dont ${drafts} brouillon(s)">${kids.length}</div>`,
      iconSize: [38, 38]
    });
  }
  function buildMap() {
    if (map) return;
    map = L.map('cm-map').setView([43.5367, 6.4647], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);
    const group = radius => L.markerClusterGroup({
      maxClusterRadius: radius, spiderfyOnMaxZoom: true, showCoverageOnHover: false,
      iconCreateFunction: clusterIconFor
    }).addTo(map);
    cacheLayer = group(45);
    advLayer = group(18); // les scénarios restent individuels sauf s'ils se superposent
  }

  function popupFor(it) {
    const el = document.createElement('div');
    el.className = 'cm-popup';
    el.innerHTML = `<strong>${esc(it.title)}</strong>
      <div class="cm-popup-sub">${esc(CATEGORIES[it.cat].label)}${it.commune ? ' · ' + esc(it.commune) : ''}</div>
      ${statusPill(it)}
      <button type="button" class="btn btn-primary btn-sm">Ouvrir la fiche</button>`;
    el.querySelector('button').addEventListener('click', () => select(it.key));
    return el;
  }

  function renderMarkers() {
    cacheLayer.clearLayers();
    advLayer.clearLayers();
    visibleItems().filter(i => hasPos(i) && i.key !== state.selectedKey).forEach(it => {
      const marker = L.marker([it.lat, it.lng], {
        icon: iconFor(it), title: it.title, cmDraft: isDraft(it), cmKey: it.key,
        zIndexOffset: it.type === 'adv' ? 500 : 0
      });
      marker.bindPopup(() => popupFor(it), { minWidth: 210 });
      (it.type === 'cache' ? cacheLayer : advLayer).addLayer(marker);
    });
  }

  function render() {
    if (!map) return;
    renderChips();
    renderMarkers();
    const list = visibleItems();
    const drafts = list.filter(isDraft).length;
    $('cm-count').textContent = `${list.length} affiché${list.length > 1 ? 's' : ''} · ${drafts} brouillon${drafts > 1 ? 's' : ''}`;
    if (!state.selectedKey) renderOverview();
  }

  function fitToVisible() {
    const points = visibleItems().filter(hasPos).map(i => [i.lat, i.lng]);
    if (points.length) map.fitBounds(points, { padding: [30, 30], maxZoom: 17 });
  }

  // ── Colonne de droite ──
  function statusPill(it) {
    return `<span class="status-pill ${isDraft(it) ? 'status-draft' : 'status-published'}">${isDraft(it) ? '✏️ Brouillon' : '✓ Publié'}</span>`;
  }

  function renderOverview() {
    const drafts = visibleItems().filter(isDraft)
      .sort((a, b) => a.commune.localeCompare(b.commune, 'fr') || a.title.localeCompare(b.title, 'fr'));
    $('cm-panel').innerHTML = `
      <div class="cm-panel-head"><h2>À valider</h2></div>
      <div class="cm-panel-body">
        <p class="cm-help">Clique sur un point de la carte puis sur « Ouvrir la fiche », ou choisis un brouillon dans la liste. Les brouillons sont en gris.</p>
        ${drafts.length ? drafts.map(it => `
          <button type="button" class="cm-row" data-key="${esc(it.key)}">
            <strong>${esc(it.title)}</strong>
            <span>${esc(CATEGORIES[it.cat].label)}${it.commune ? ' · ' + esc(it.commune) : ''}${hasPos(it) ? '' : ' · sans position'}</span>
          </button>`).join('') : '<p class="cm-help">Aucun brouillon avec ces filtres.</p>'}
      </div>`;
  }

  function externalLinks(it) {
    if (!hasPos(it)) return '';
    const p = `${it.lat},${it.lng}`;
    return `<div class="cm-links" id="cm-links">
      <a id="cm-gmaps" href="https://www.google.com/maps/search/?api=1&query=${p}" target="_blank" rel="noopener">Google Maps ↗</a>
      <a id="cm-street" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p}" target="_blank" rel="noopener">Street View ↗</a>
    </div>`;
  }

  function panelShell(it, body) {
    return `
      <div class="cm-panel-head">
        <div><h2>${esc(it.title)}</h2><div class="cm-sub">${esc(CATEGORIES[it.cat].label)} ${statusPill(it)}</div></div>
        <button type="button" class="modal-close" data-action="close" aria-label="Fermer la fiche">✕</button>
      </div>
      <div class="cm-panel-body">
        <div class="cm-hint">Fais glisser le point sur la carte pour corriger sa position.</div>
        ${externalLinks(it)}
        ${body}
      </div>`;
  }

  function renderCachePanel(it) {
    const shared = hasPos(it) ? (sharedPositions()[posKey(it)] || 1) - 1 : 0;
    const warning = shared > 0
      ? `<div class="cm-warn">⚠️ Même point GPS que ${shared} autre${shared > 1 ? 's' : ''} cache${shared > 1 ? 's' : ''} : position à vérifier.</div>` : '';
    $('cm-panel').innerHTML = panelShell(it, warning + `<div class="form-grid">${cacheFormHtml(it.raw)}</div>`) + `
      <div class="cm-actions">
        ${isDraft(it) ? '<button type="button" class="btn btn-primary" data-action="publish">✓ Valider et publier</button>' : ''}
        <button type="button" class="btn ${isDraft(it) ? 'btn-secondary' : 'btn-primary'}" data-action="save">Enregistrer</button>
        <button type="button" class="btn btn-secondary" data-action="cancel">Annuler les changements</button>
        <button type="button" class="btn btn-secondary" data-action="next">Brouillon le plus proche →</button>
      </div>`;
  }

  function renderAdvPanel(it) {
    const a = it.raw;
    const steps = (a.steps || []).length;
    const origin = it.posSource === 'step'
      ? 'Repère actuellement placé sur l\'étape 1. Enregistrer fixe des coordonnées principales, sans modifier les étapes.'
      : it.posSource === 'none' ? 'Aucune position : saisis des coordonnées pour afficher le repère.' : '';
    $('cm-panel').innerHTML = panelShell(it, `
      ${a.cover_image_url ? `<img class="cm-cover" src="${esc(a.cover_thumb_url || a.cover_image_url)}" alt=""/>` : ''}
      <dl class="cm-facts">
        <dt>Lieu</dt><dd>${esc(a.location) || '—'}</dd>
        <dt>Étapes</dt><dd>${steps}</dd>
        <dt>Durée</dt><dd>${esc(a.duration) || '—'}</dd>
        <dt>Difficulté</dt><dd>${esc(a.difficulty) || '—'}</dd>
      </dl>
      ${a.description ? `<p class="cm-desc">${esc(a.description)}</p>` : ''}
      <button type="button" class="btn btn-secondary cm-full" data-action="full">📄 Ouvrir la fiche complète (texte, étapes, images)</button>
      <div class="form-grid">
        <div class="form-group"><label>Latitude</label>
          <input type="text" id="cm-adv-lat" value="${it.lat ?? ''}" onpaste="handleCoordPaste(event,'cm-adv-lat','cm-adv-lng')"/></div>
        <div class="form-group"><label>Longitude</label>
          <input type="text" id="cm-adv-lng" value="${it.lng ?? ''}" onpaste="handleCoordPaste(event,'cm-adv-lat','cm-adv-lng')"/></div>
      </div>
      ${origin ? `<p class="cm-help">${origin}</p>` : ''}`) + `
      <div class="cm-actions">
        ${isDraft(it)
          ? '<button type="button" class="btn btn-primary" data-action="publish">✓ Valider et publier</button>'
          : '<button type="button" class="btn btn-secondary" data-action="unpublish">Repasser en brouillon</button>'}
        <button type="button" class="btn btn-secondary" data-action="save">Enregistrer la position</button>
        <button type="button" class="btn btn-secondary" data-action="cancel">Annuler les changements</button>
        <button type="button" class="btn btn-secondary" data-action="next">Brouillon le plus proche →</button>
      </div>`;
  }

  function formIds(it) {
    return it.type === 'cache' ? ['cache-lat', 'cache-lng'] : ['cm-adv-lat', 'cm-adv-lng'];
  }

  function removeSelectionLayers() {
    if (selMarker) { selMarker.remove(); selMarker = null; }
    if (selCircle) { selCircle.remove(); selCircle = null; }
  }

  function placeSelection(it, lat, lng) {
    const radius = it.type === 'cache' ? parseInt($('cache-radius')?.value, 10) || 10 : null;
    if (!selMarker) {
      const icon = iconFor(it);
      icon.options.className += ' cm-selected';
      selMarker = L.marker([lat, lng], { icon, draggable: true, zIndexOffset: 10000, title: it.title }).addTo(map);
      selMarker.on('drag dragend', () => {
        const p = selMarker.getLatLng();
        const [latId, lngId] = formIds(it);
        $(latId).value = p.lat.toFixed(6);
        $(lngId).value = p.lng.toFixed(6);
        if (selCircle) selCircle.setLatLng(p);
        updateLinks(p.lat.toFixed(6), p.lng.toFixed(6));
        state.dirty = true;
      });
    } else {
      selMarker.setLatLng([lat, lng]);
    }
    if (radius) {
      if (!selCircle) selCircle = L.circle([lat, lng], { radius, color: '#C2662F', weight: 1.5, fillOpacity: 0.12, interactive: false }).addTo(map);
      else selCircle.setLatLng([lat, lng]).setRadius(radius);
    }
  }

  function updateLinks(lat, lng) {
    const g = $('cm-gmaps'), s = $('cm-street');
    if (g) g.href = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    if (s) s.href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
  }

  // Formulaire → carte (saisie ou collage de coordonnées, changement de rayon)
  function syncFromForm() {
    const it = itemByKey(state.selectedKey);
    if (!it) return;
    const [latId, lngId] = formIds(it);
    const lat = parseCoord($(latId)?.value), lng = parseCoord($(lngId)?.value);
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
    const moved = !selMarker || !selMarker.getLatLng().equals([lat, lng], 1e-7);
    placeSelection(it, lat, lng);
    updateLinks(lat, lng);
    if (moved) map.panTo([lat, lng]);
  }

  function showSelected() {
    const it = itemByKey(state.selectedKey);
    if (!it) return;
    state.dirty = false;
    removeSelectionLayers();
    if (it.type === 'cache') renderCachePanel(it); else renderAdvPanel(it);
    if (hasPos(it)) placeSelection(it, it.lat, it.lng);
    $('cm-panel').scrollTop = 0;
  }

  function canLeaveForm() {
    if (state.uploading || state.saving) { showToast('Envoi en cours, patiente un instant', true); return false; }
    return !state.dirty || confirm('Abandonner les modifications non enregistrées ?');
  }

  function select(key) {
    if (key !== state.selectedKey && !canLeaveForm()) return;
    const it = itemByKey(key);
    if (!it) return;
    map.closePopup();
    state.selectedKey = key;
    renderMarkers();
    showSelected();
    if (hasPos(it)) map.setView([it.lat, it.lng], Math.max(map.getZoom(), 17));
  }

  function clearSelection() {
    state.selectedKey = null;
    state.dirty = false;
    removeSelectionLayers();
    render();
  }

  function selectNearestDraft() {
    const current = itemByKey(state.selectedKey);
    const from = current && hasPos(current) ? L.latLng(current.lat, current.lng) : map.getCenter();
    const next = visibleItems()
      .filter(i => isDraft(i) && hasPos(i) && i.key !== state.selectedKey)
      .sort((a, b) => from.distanceTo([a.lat, a.lng]) - from.distanceTo([b.lat, b.lng]))[0];
    if (next) select(next.key);
    else showToast('Aucun autre brouillon avec ces filtres');
  }

  // ── Enregistrement ──
  async function save(newStatus) {
    const it = itemByKey(state.selectedKey);
    if (!it || state.saving) return;
    if (state.uploading) { showToast('Image en cours d\'envoi, patiente un instant', true); return; }

    let table, data;
    if (it.type === 'cache') {
      table = 'virtual_caches';
      data = readCacheForm();
      if (!data) return;
      if (newStatus) data.status = newStatus;
      const isPublishing = data.status === 'published' && isDraft(it);
      if (isPublishing) {
        const twins = state.items.filter(o => o.type === 'cache' && o.key !== it.key && hasPos(o) &&
          posKey(o) === posKey({ lat: data.lat, lng: data.lng })).length;
        if (twins && !confirm(`Cette cache est au même point GPS que ${twins} autre(s). Publier quand même ?`)) return;
      }
    } else {
      table = 'adventures';
      data = {};
      if (state.dirty) {
        const lat = parseCoord($('cm-adv-lat').value), lng = parseCoord($('cm-adv-lng').value);
        if (lat === null || lng === null) { showToast('Latitude et longitude sont obligatoires', true); return; }
        data.main_lat = lat;
        data.main_lng = lng;
      }
      if (newStatus) data.status = newStatus;
      if (!Object.keys(data).length) { showToast('Aucune modification à enregistrer'); return; }
      if (newStatus === 'published') {
        if (!hasPos(it) && data.main_lat === undefined) { showToast('Ajoute une position avant de publier', true); return; }
        const steps = (it.raw.steps || []).length;
        if (!confirm(`Publier « ${it.title} » (${steps} étape${steps > 1 ? 's' : ''}) ? Il sera visible par les joueurs.`)) return;
      }
    }

    state.saving = true;
    const buttons = $('cm-panel').querySelectorAll('.cm-actions button');
    buttons.forEach(b => { b.disabled = true; });
    try {
      const rows = await supa('PATCH', table, data, `?id=eq.${it.id}`);
      // Une règle de sécurité Supabase peut refuser une écriture sans erreur : 0 ligne renvoyée.
      if (!rows || !rows.length) throw new Error('aucune ligne modifiée (droits ou fiche supprimée)');
      let updated;
      if (it.type === 'cache') {
        updated = cacheItem(rows[0]);
        allCaches = allCaches.map(c => c.id === it.id ? { ...c, ...rows[0] } : c);
      } else {
        const merged = { ...it.raw, ...rows[0], steps: it.raw.steps };
        adventures = adventures.map(a => a.id === it.id ? merged : a);
        updated = advItem(merged);
      }
      state.items = state.items.map(o => o.key === it.key ? updated : o);
      state.dirty = false;
      showToast(newStatus === 'published' ? 'Validé et publié ✓' : 'Enregistré ✓');
      render();
      showSelected();
    } catch (e) {
      showToast('Erreur : ' + e.message, true);
      buttons.forEach(b => { b.disabled = false; });
    } finally {
      state.saving = false;
    }
  }

  // ── Évènements ──
  function bindEvents() {
    $('cm-chips').addEventListener('click', e => {
      const chip = e.target.closest('[data-cat]');
      if (!chip) return;
      const cat = chip.dataset.cat;
      if (state.cats.has(cat)) state.cats.delete(cat); else state.cats.add(cat);
      render();
    });
    $('cm-status').addEventListener('change', e => { state.status = e.target.value; render(); });
    $('cm-commune').addEventListener('change', e => { state.commune = e.target.value; render(); fitToVisible(); });
    $('cm-collection').addEventListener('change', e => { state.collection = e.target.value; render(); fitToVisible(); });
    $('cm-search').addEventListener('input', e => { state.search = e.target.value.trim(); render(); });
    $('cm-shared').addEventListener('change', e => { state.sharedOnly = e.target.checked; render(); fitToVisible(); });
    $('cm-fit').addEventListener('click', fitToVisible);
    $('cm-reload').addEventListener('click', reload);

    const panel = $('cm-panel');
    panel.addEventListener('click', e => {
      const row = e.target.closest('[data-key]');
      if (row) { select(row.dataset.key); return; }
      if (e.target.closest('.img-preview-remove')) state.dirty = true;
      const action = e.target.closest('[data-action]')?.dataset.action;
      if (action === 'close') { if (canLeaveForm()) clearSelection(); }
      else if (action === 'publish') save('published');
      else if (action === 'unpublish') save('draft');
      else if (action === 'save') save();
      else if (action === 'cancel') { if (!state.uploading && !state.saving) showSelected(); }
      else if (action === 'next') selectNearestDraft();
      else if (action === 'full') {
        if (state.dirty) showToast('Enregistre ou annule la position avant d\'ouvrir la fiche', true);
        else openModal(state.selectedKey.slice(2));
      }
    });
    panel.addEventListener('input', () => { if (state.selectedKey) { state.dirty = true; syncFromForm(); } });
    panel.addEventListener('change', e => {
      if (!state.selectedKey || e.target.type === 'file') return;
      state.dirty = true;
      syncFromForm();
    });
    // Le collage d'une paire "lat, lng" remplit les champs sans évènement "input".
    panel.addEventListener('paste', () => setTimeout(() => {
      if (state.selectedKey) { state.dirty = true; syncFromForm(); }
    }, 0));

    // Pendant l'envoi d'une image depuis la colonne, on bloque le changement de
    // fiche : l'image arriverait sinon dans le formulaire d'une autre cache.
    const upload = window.uploadSimpleImage;
    window.uploadSimpleImage = async function (event, ...args) {
      const fromPanel = !!event.target.closest('#cm-panel');
      if (fromPanel) state.uploading++;
      try { return await upload(event, ...args); }
      finally { if (fromPanel) { state.uploading--; state.dirty = true; } }
    };

    // Retour de l'éditeur complet d'aventure : on recharge la carte.
    const editor = $('modal-overlay');
    let wasOpen = editor.classList.contains('open');
    new MutationObserver(() => {
      const open = editor.classList.contains('open');
      if (wasOpen && !open && isActive()) reload();
      wasOpen = open;
    }).observe(editor, { attributes: true, attributeFilter: ['class'] });

    window.addEventListener('beforeunload', e => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('resize', fitHeight);
  }

  function fitHeight() {
    const topbar = document.querySelector('.topbar');
    $('page-carte').style.setProperty('--cm-top', (topbar?.offsetHeight || 0) + 'px');
    if (map && isActive()) map.invalidateSize();
  }

  // ── API utilisée par showPage() ──
  async function open() {
    fitHeight();
    try {
      await loadLibs();
    } catch (e) {
      showToast(e.message, true);
      return;
    }
    if (!isActive()) return;
    buildMap();
    if (!state.built) { state.built = true; bindEvents(); }
    map.invalidateSize();
    await reload();
  }

  // Renvoie false si l'utilisateur refuse d'abandonner une saisie en cours.
  // La fiche est retirée en quittant la page : elle partage les identifiants du
  // formulaire de la page « Caches virtuelles ».
  function leave() {
    if (!isActive() || !state.built) return true;
    if (!canLeaveForm()) return false;
    state.selectedKey = null;
    state.dirty = false;
    removeSelectionLayers();
    map.closePopup();
    $('cm-panel').innerHTML = '';
    return true;
  }

  window.AdminCarte = { open, leave };
})();
