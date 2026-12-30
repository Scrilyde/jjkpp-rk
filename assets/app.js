/* JJKPP [RK] — interface « Ofuda ». Données : data/characters.json et data/categories.json (format inchangé).
   Routes : #/?filtres… (liste) et #/fiche/<clé_image>?niv=10&version=… (fiche partageable). */
(function () {
  'use strict';

  const ELEMENTS = ['Jaune', 'Vert', 'Bleu', 'Rouge'];
  const KANJI = { Jaune: '行', Vert: '夜', Bleu: '影', Rouge: '幻' };
  const RARITIES = ['SSR', 'SR', 'R'];
  const RANK = { SSR: 3, SR: 2, R: 1 };
  const SPECIALITIES = ['Taijutsu', 'Jujutsu', 'Hybride'];
  const GROUPS = ['élément', 'rareté', 'catégorie', 'spécialité'];
  const PARAM = { 'élément': 'element', 'rareté': 'rarete', 'catégorie': 'categorie', 'spécialité': 'specialite' };
  const GROUP_LABEL = { 'élément': 'Élément', 'rareté': 'Rareté', 'catégorie': 'Catégorie', 'spécialité': 'Spécialité' };
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  // Ligne restée en anglais (même repérage que l'ancienne page).
  const EN = /\b(the|to|of|and|when|with|enemy|enemies|applies|deals|increases|decreases|recovers|damage|turns?|while|after|self|state|status)\b/i;
  const DESKTOP = window.matchMedia('(min-width: 960px)');
  const MEMORY_PAGE_SIZE = 24;
  const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STILL_CARDS = window.matchMedia([
    '(prefers-reduced-motion: reduce)',
    '(min-width: 2560px)',
    '(min-width: 1700px) and (min-resolution: 1.5dppx)',
    '(min-width: 1280px) and (min-height: 700px) and (min-resolution: 2dppx)',
  ].join(', '));
  const LIST_TITLE = document.title;
  const watchMedia = (query, handler) => query.addEventListener ? query.addEventListener('change', handler) : query.addListener(handler);

  const view = document.getElementById('view');
  const live = document.getElementById('live');

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = v => (v == null || v === '' ? '—' : Number(v).toLocaleString('fr-FR'));
  const norm = s => String(s || '').toLocaleLowerCase('fr-FR').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const fiches = n => n + ' ' + (isMemory() ? (n > 1 ? 'souvenirs' : 'souvenir') : (n > 1 ? 'fiches' : 'fiche'));
  const pct = (v, max) => Math.max(3, Math.round((v || 0) / max * 100)) + '%';
  const marks = (r, cls = '') => `<span class="marks r${RANK[r] || 1}${cls ? ' ' + cls : ''}" aria-hidden="true"><i></i><i></i><i></i></span>`;
  const ficheHref = r => '#/fiche/' + encodeURIComponent(r.id);

  // Animation réencodée à partir de trames complètes pour éviter les artefacts.
  // La correction reste indépendante des synchronisations du wiki.
  const ART_OVERRIDES = { DazzledByDistantDay: 'assets/images/dazzled-by-the-distant-day.webp' };
  const ANIMATED_ART = /\.(?:gif|apng|webp|avif)(?:[/?#]|$)/i;

  const rawCollections = { personnages: [], souvenirs: [] };
  const collectionRequests = new Map();
  let categoriesRequest, routeVersion = 0, searchTimer;

  function previewAttrs(record) {
    const animation = record.d['url_image_animée'] || (ANIMATED_ART.test(record.art) ? record.art : '');
    return animation ? ` data-card-animation="${esc(animation)}"` : '';
  }

  function stillArtSource(record) {
    const key = (record.d['clé_image'] || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9_-]+/gi, '-');
    return key ? `assets/images/stills/${key}.webp` : '';
  }

  function stillArtAttrs(record) {
    const icon = /\.(?:jpe?g|png)(?:[/?#]|$)/i.test(record.icon) ? record.icon : '';
    const source = stillArtSource(record);
    if (!source) return icon ? `src="${esc(icon)}"` : '';
    const fallback = icon ? ` data-original-src="${esc(icon)}"` : '';
    return `src="${esc(source)}"${fallback}`;
  }

  // Le navigateur choisit une seule variante selon la place et la densité de l’écran.
  function imageAttrs(source, width, sizes = '') {
    if (!source) return 'src=""';
    // Les conversions d’animations à trames partielles peuvent produire des bandes
    // sans déclencher d’erreur réseau. Servir ces formats intacts, dès le départ.
    if (/\.(?:gif|webp|avif|apng)(?:[/?#]|$)/i.test(source)) return `src="${esc(source)}"`;
    if (!/^https:\/\/static\.wikia\.nocookie\.net\/jjk-phantom-parade\//.test(source)) return `src="${esc(source)}"`;
    const url = w => '/.netlify/images?url=' + encodeURIComponent(source) + '&w=' + w + '&q=' + (width > 192 ? 65 : 75);
    const widths = sizes ? [320, 480, 640, 960] : [width / 2, width];
    const srcset = widths.map(w => esc(url(w)) + ' ' + w + 'w').join(', ');
    return `src="${esc(url(sizes ? 480 : width))}" srcset="${srcset}" sizes="${esc(sizes || (width / 2 + 'px'))}" data-original-src="${esc(source)}"`;
  }

  const cardLoading = index => index === 0 ? 'loading="eager" fetchpriority="high"' : index < 3 ? 'loading="eager"' : 'loading="lazy"';

  function portraitSource(record) {
    const file = record.d['icône_jjkppdb'];
    return file ? `https://cdn.jjkppdb.com/character_icons/${encodeURIComponent(file)}` : '';
  }

  function ficheIconAttrs(record) {
    const source = portraitSource(record);
    if (!source) return imageAttrs(record.icon, 192);
    const fallback = record.icon ? ` data-original-src="${esc(record.icon)}"` : '';
    return `src="${esc(source)}"${fallback}`;
  }

  function tableIconHTML(record) {
    const icon = portraitSource(record) || record.icon;
    const still = stillArtSource(record);
    const fallback = icon && still && icon !== still ? ` data-original-src="${esc(still)}"` : '';
    const source = icon || still;
    if (!source) return '';
    return `<img class="icon" referrerpolicy="no-referrer" src="${esc(source)}"${fallback} alt="" loading="lazy" decoding="async" width="40" height="40">`;
  }

  function cardArtHTML(r, index) {
    return `<img class="card-art" referrerpolicy="no-referrer" ${stillArtAttrs(r)} alt="" ${cardLoading(index)} decoding="async">`;
  }

  function memoryArtHTML(r) {
    return `<div class="memory-art-preview"${previewAttrs(r)}><img class="memory-art" referrerpolicy="no-referrer" ${stillArtAttrs(r)} alt="${esc(r.name)}" fetchpriority="high" decoding="async"></div>`;
  }

  let cardPreview;
  function stopCardPreview() {
    if (!cardPreview) return;
    const { timer, image } = cardPreview;
    cardPreview = null;
    clearTimeout(timer);
    if (image) {
      image.remove();
      image.removeAttribute('src');
    }
  }

  function startCardPreview(card) {
    if (cardPreview?.card === card || REDUCED_MOTION.matches) return;
    stopCardPreview();
    const preview = { card };
    cardPreview = preview;
    preview.timer = setTimeout(() => {
      if (cardPreview !== preview || !card.isConnected || REDUCED_MOTION.matches) return;
      const still = card.querySelector('.card-art, .memory-art');
      const image = document.createElement('img');
      preview.image = image;
      image.className = still.className;
      image.alt = '';
      image.hidden = true;
      image.referrerPolicy = 'no-referrer';
      image.decoding = 'async';
      image.addEventListener('load', () => { image.hidden = false; }, { once: true });
      image.addEventListener('error', () => { if (cardPreview === preview) stopCardPreview(); }, { once: true });
      still.after(image);
      image.src = card.dataset.cardAnimation;
    }, 150);
  }

  let DATA = [], BY_ID = new Map(), CATEGORIES = [], maxPV = 1, maxST = 1;
  const state = { collection: 'personnages', q: '', 'élément': [], 'rareté': [], 'catégorie': [], 'spécialité': [], vue: 'cartes', tri: '', ordre: 'desc', page: 1 };
  let current = null, listScroll = 0, cameFromList = false, lastListHash = '#/', sheetOpen = false, lastFocus = null;

  /* ---------------- Données ---------------- */

  function prepare(list, categoryRoles, memories) {
    CATEGORIES = Object.keys(categoryRoles);
    const roleCats = {};
    for (const [cat, roles] of Object.entries(categoryRoles)) for (const role of roles) (roleCats[role] = roleCats[role] || []).push(cat);
    const used = new Set();
    DATA = [...list, ...memories].map((d, i) => {
      const memory = !!d.bonus;
      const s = d['statistiques'] || {};
      // identifiant stable pour l'URL : clé d'image du jeu (unique), sinon clé d'icône
      let id = String(d.id || d['clé_image'] || d['clé_icône'] || 'fiche-' + (i + 1));
      while (used.has(id)) id += '-' + (i + 1);
      used.add(id);
      const epi = d['épithète'] || (/^\((.*)\)/.exec(d['titre'] || '') || [])[1] || '';
      const name = (memory ? d['titre'] || d['nom'] : d['nom'] || d['titre']) || '';
      const cats = Array.isArray(d['catégories']) && d['catégories'].length ? d['catégories'] : (roleCats[d['rôle']] || []);
      return {
        d, id, i, memory, art: ART_OVERRIDES[d['clé_image']] || d.url_image || d.url_icône, el: d['élément'] || '', k: KANJI[d['élément']] || '', epi, name, rar: d['rareté'] || '', role: d['rôle'] || '', spe: d['spécialité'] || '', cats,
        pv: memory ? bonusNumber(d.bonus.pv) : s['pv'], tai: memory ? bonusNumber(d.bonus.tai) : s['atq'], juj: memory ? bonusNumber(d.bonus.juj) : s['jujutsu'], eoi: s['énergie_occulte_initiale'], eom: s['énergie_occulte_max'], js: s['jauge_spéciale'],
        duoGauge: s['jauge_duo'], rn: s['rayon_noir'] === 'Oui', icon: d['url_icône'] || '', search: norm([epi, name, d['titre'], d.page_wiki].join(' ')),
      };
    });
    maxPV = Math.max(1, ...DATA.filter(r => !r.memory).map(r => r.pv || 0));
    maxST = Math.max(1, ...DATA.filter(r => !r.memory).map(r => Math.max(r.tai || 0, r.juj || 0)));
    BY_ID = new Map(DATA.map(r => [r.id, r]));
  }

  /* ---------------- Filtres : OU dans un groupe, ET entre groupes ---------------- */

  const isMemory = () => state.collection === 'souvenirs';
  const collection = () => DATA.filter(r => r.memory === isMemory());
  const groups = () => isMemory() ? ['rareté'] : GROUPS;
  const bonusNumber = v => { const m = /([\d]+(?:[.,]\d+)?)\s*%/.exec(String(v || '')); return m ? Number(m[1].replace(',', '.')) : -1; };
  function bonusHTML(v) {
    const text = String(v || '—').replace(/^(?:HP|PV|Taijutsu|Jujutsu)\s*:\s*/i, '').replace(/\s*\((?:Level|Lvl?\.?|Niv\.?)\s*(\d+)\)/gi, ' (Niv. $1)');
    const m = /\s*(\(Niv\. \d+\))/.exec(text);
    return `<span class="bonus-value">${esc(text.replace(/\s*\(Niv\. \d+\)/, '').replace(/\./g, ','))}<small class="bonus-level">${m ? esc(m[1]) : '&nbsp;'}</small></span>`;
  }
  const dateKey = r => { const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(r.d.date_de_sortie || ''); return m ? Number(m[3]+m[2]+m[1]) : 0; };
  const has = (r, g, v) => (g === 'élément' ? r.el === v : g === 'rareté' ? r.rar === v : g === 'spécialité' ? r.spe === v : r.cats.includes(v));
  function matches(r, st, skip) {
    const q = norm(st.q.trim());
    if (skip !== 'q' && q && !r.search.includes(q)) return false;
    return groups().every(g => g === skip || !st[g].length || st[g].some(v => has(r, g, v)));
  }
  const filtered = (st = state) => collection().filter(r => matches(r, st));
  const active = (st = state) => groups().flatMap(g => st[g].map(v => ({ g, v })));
  const options = g => (g === 'élément' ? ELEMENTS : g === 'rareté' ? RARITIES : g === 'catégorie' ? CATEGORIES : SPECIALITIES);

  const SORTS = {
    personnage: r => norm(r.name + ' ' + r.epi),
    rarete: r => RANK[r.rar] || 0,
    pv: r => r.pv ?? -1, tai: r => r.tai ?? -1, juj: r => r.juj ?? -1,
  };
  function sorted(list) {
    const key = SORTS[state.tri];
    if (!key) return isMemory() ? list.slice().sort((a,b) => dateKey(b)-dateKey(a) || a.i-b.i) : list;
    const dir = state.ordre === 'asc' ? 1 : -1;
    return list.slice().sort((a, b) => {
      const x = key(a), y = key(b);
      return (typeof x === 'string' ? x.localeCompare(y, 'fr') : x - y) * dir || a.i - b.i;
    });
  }
  const tableMode = () => state.vue === 'tableau';
  const visibleOrder = () => sorted(filtered());

  function listPage(records) {
    if (!isMemory() || DESKTOP.matches) return { records, page: 1, total: 1 };
    const total = Math.max(1, Math.ceil(records.length / MEMORY_PAGE_SIZE));
    const page = Math.min(state.page, total);
    const start = (page - 1) * MEMORY_PAGE_SIZE;
    return { records: records.slice(start, start + MEMORY_PAGE_SIZE), page, total };
  }

  /* ---------------- URL ---------------- */

  function listHash() {
    const p = new URLSearchParams();
    if (isMemory()) p.set('collection', 'souvenirs');
    if (state.q.trim()) p.set('q', state.q.trim());
    for (const g of GROUPS) if (state[g].length) p.set(PARAM[g], state[g].join(','));
    if (state.vue === 'tableau') p.set('vue', 'tableau');
    if (state.tri) p.set('tri', state.tri + '-' + state.ordre);
    if (isMemory() && state.page > 1) p.set('page', state.page);
    const s = p.toString();
    return '#/' + (s ? '?' + s : '');
  }
  function readListParams(qs) {
    const p = new URLSearchParams(qs);
    state.collection = p.get('collection') === 'souvenirs' ? 'souvenirs' : 'personnages';
    state.q = p.get('q') || '';
    for (const g of GROUPS) state[g] = (p.get(PARAM[g]) || '').split(',').filter(v => options(g).includes(v));
    if (isMemory()) GROUPS.filter(g => g !== 'rareté').forEach(g => { state[g] = []; });
    state.vue = p.get('vue') === 'tableau' ? 'tableau' : 'cartes';
    const t = /^(personnage|rarete|pv|tai|juj)-(asc|desc)$/.exec(p.get('tri') || '');
    state.tri = t ? t[1] : '';
    state.ordre = t ? t[2] : 'desc';
    const page = Number(p.get('page'));
    state.page = isMemory() && Number.isSafeInteger(page) && page > 0 ? page : 1;
  }
  function parseRoute() {
    const h = location.hash || '#/';
    const f = /^#\/fiche\/([^?]+)(?:\?(.*))?$/.exec(h);
    if (f) { let id = f[1]; try { id = decodeURIComponent(id); } catch (e) { /* identifiant brut */ } return { name: 'fiche', id, qs: f[2] || '' }; }
    const l = /^#\/?(?:\?(.*))?$/.exec(h);
    return { name: 'list', qs: l ? l[1] || '' : '' };
  }
  // Seuls les résultats se croisent : les boutons restent vivants et cliquables.
  let contentAnimations = [], contentGhost;
  function stopContentAnimation() {
    contentAnimations.forEach(a => a.cancel());
    contentAnimations = [];
    if (contentGhost) contentGhost.remove();
    contentGhost = null;
  }
  function transitionContent(update, valid = () => true, animate = true) {
    stopContentAnimation();
    if (!valid()) return;
    const motion = animate && DESKTOP.matches && !STILL_CARDS.matches && !!view.animate;
    const before = motion ? view.querySelector('.results-body') : null;
    const previous = before ? [...before.childNodes] : [];
    update(); // L’état est appliqué sans attendre une animation.
    if (!motion) return;
    const after = view.querySelector('.results-body');
    const incoming = after ? after.firstElementChild : view;
    if (before === after && previous.length === 1 && previous[0] === incoming) return;
    if (before && before === after && previous.length) {
      const outgoing = document.createElement('div');
      outgoing.className = 'results-leaving';
      outgoing.setAttribute('aria-hidden', 'true');
      outgoing.inert = true;
      outgoing.append(...previous);
      after.appendChild(outgoing);
      contentGhost = outgoing;
      const leave = outgoing.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' });
      contentAnimations.push(leave);
      leave.finished.catch(() => {}).finally(() => {
        outgoing.remove();
        contentAnimations = contentAnimations.filter(a => a !== leave);
        if (contentGhost === outgoing) contentGhost = null;
      });
    }
    if (incoming) {
      const enter = incoming.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 180, easing: 'ease-out' });
      contentAnimations.push(enter);
      return enter.finished.catch(() => {}).finally(() => {
        contentAnimations = contentAnimations.filter(a => a !== enter);
      });
    }
  }

  function syncListControls() {
    view.querySelectorAll('[data-collection], [data-view]').forEach(b => {
      const pressed = String(b.dataset.collection ? b.dataset.collection === state.collection : b.dataset.view === state.vue);
      if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    });
  }
  function commitList(animate = false, page = 1) {
    state.page = page;
    lastListHash = listHash();
    history.replaceState(null, '', lastListHash);
    syncListControls();
    // Seule une collection encore absente attend le réseau. Les deux sélecteurs
    // appliquent sinon le même changement immédiat, en annulant la route en attente.
    if (!rawCollections[state.collection].length) return onRoute();
    ++routeVersion;
    view.removeAttribute('aria-busy');
    return transitionContent(updateList, () => current === 'list', animate);
  }

  /* ---------------- Liste ---------------- */

  function paginationHTML(page, total) {
    return `<nav class="memory-pages" aria-label="Pages des souvenirs"><button type="button" data-list-page="${page - 1}"${page === 1 ? ' disabled' : ''}>‹ Précédente</button><span tabindex="-1">Page ${page} sur ${total}</span><button type="button" data-list-page="${page + 1}"${page === total ? ' disabled' : ''}>Suivante ›</button></nav>`;
  }

  function memorySortHTML() {
    return `<div class="fgroup" role="group" aria-label="Spécialité"><div class="fgroup-head"><span>Spécialité</span></div><div class="opt-grid">${[['pv','PV'],['tai','Taijutsu'],['juj','Jujutsu']].map(([k,v]) => `<button type="button" data-memory-sort="${k}" aria-pressed="${state.tri === k}">${v}</button>`).join('')}</div><span class="sort-hint">Du pourcentage le plus élevé au plus faible</span></div>`;
  }
  function memoryStats(r, compact = false) {
    return [['pv','PV'],['tai','Taijutsu'],['juj','Jujutsu']].map(([k,v]) => compact
      ? `<div class="stat" data-s="${k}"><div class="stat-top"><span class="lab"><span class="lab-short">${{pv: 'PV', tai: 'TAI', juj: 'JUJ'}[k]}</span><span class="lab-long">${v.toUpperCase()}</span></span>${bonusHTML(r.d.bonus[k]).replace('class="bonus-value"', 'class="bonus-value v"')}</div></div>`
      : `<div class="memory-stat" data-s="${k}"><span class="lab">${v}</span>${bonusHTML(r.d.bonus[k])}</div>`).join('');
  }
  function memoryCardHTML(r, index = 0) {
    return `<a class="card memory-card illustrated"${previewAttrs(r)} href="${ficheHref(r)}"><div class="card-surface">${cardArtHTML(r, index)}<div class="card-body"><div class="card-head"><div class="card-id"><div class="meta">${marks(r.rar)}<span class="rar">${esc(r.rar)}</span><span>Souvenir</span></div><div class="name" title="${esc(r.name)}">${esc(r.name)}</div></div></div><div class="stats memory-stats">${memoryStats(r, true)}</div></div></div></a>`;
  }
  function memoryTableHTML(list) {
    const th = (k,v) => `<th scope="col"${state.tri === k ? ` aria-sort="${state.ordre === 'asc' ? 'ascending':'descending'}"` : ''}><button type="button" data-sort="${k}">${v}${state.tri === k ? (state.ordre === 'asc' ? ' ↑':' ↓') : ' ↕'}</button></th>`;
    return `<div class="table-wrap"><div class="tpanel"><table class="ftable memory-table"><caption class="visually-hidden">Souvenirs, cliquez un en-tête pour trier</caption><thead><tr>${th('personnage','Souvenir')}${th('rarete','Rareté')}${th('pv','PV')}${th('tai','Taijutsu')}${th('juj','Jujutsu')}</tr></thead><tbody>${list.map(r => `<tr data-href="${ficheHref(r)}"><td><div class="tname">${tableIconHTML(r)}<a href="${ficheHref(r)}">${esc(r.name)}</a></div></td><td>${esc(r.rar)}</td>${['pv','tai','juj'].map(k => `<td class="tnum">${bonusHTML(r.d.bonus[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
  }
  function renderMemory(r) {
    const {prev,next} = neighbours(r);
    const nav = (x,label) => x ? `<a href="${ficheHref(x)}" data-nav>${label}</a>` : '';
    document.title = r.name + ' · Souvenir · JJKPP [RK]';
    view.innerHTML = `<nav class="memory-nav"><a class="btn-back" href="${esc(lastListHash)}" data-back>← Souvenirs</a><div class="pn">${nav(prev,'‹ Précédent')}${nav(next,'Suivant ›')}</div></nav><div class="fiche memory-fiche"><div class="fiche-side"><section class="idcard"><div class="idcard-body">${memoryArtHTML(r)}<div class="meta">${marks(r.rar)}<span>${esc(r.rar)} · Souvenir</span></div><h1 tabindex="-1">${esc(r.name)}</h1><dl class="info"><dt>Sortie</dt><dd>${esc(dateFr(r.d.date_de_sortie))}</dd></dl><div class="memory-stats">${memoryStats(r)}</div></div></section></div><section class="kit" aria-label="Effets du souvenir"><div class="kit-head"><h2>Effets du souvenir</h2></div>${r.d.effets.map(e => `<section class="skill"><div class="skill-meta"><div class="skill-type">${esc(e.nom)}</div></div><div class="skill-main"><div class="skill-top"><h3>${esc(e.nom)}</h3></div>${e.déblocage ? `<p class="sort-hint">${esc(e.déblocage)}</p>`:''}${e.recharge ? `<p class="sort-hint">Recharge : ${esc(e.recharge)} tours</p>`:''}<div class="lines">${parseLines(e.effet).map(lineHTML).join('')}</div></div></section>`).join('')}</section></div>`;
    view.dataset.fiche = r.id;
    window.scrollTo(0,0); view.querySelector('h1').focus({preventScroll:true});
  }

  function cardHTML(r, index = 0) {
    if (r.memory) return memoryCardHTML(r, index);
    const td = (r.tai || 0) >= (r.juj || 0);
    const stat = (short, long, v, max, strong, k) => `<div class="stat" data-s="${k}"><div class="stat-top"><span class="lab"><span class="lab-short">${short}</span><span class="lab-long">${long}</span></span><span class="v${strong ? '' : ' weak'}">${nf(v)}</span></div><div class="bar"><i${strong ? '' : ' class="weak"'} style="width:${pct(v, max)}"></i></div></div>`;
    return `<a class="card illustrated"${previewAttrs(r)} data-el="${esc(r.el)}" href="${ficheHref(r)}" aria-label="${esc(r.d['titre'] || r.name)} — ${esc(r.rar)}, ${esc(r.el)}">
<div class="card-surface">${cardArtHTML(r, index)}<div class="strip" aria-hidden="true"><span class="k">${r.k}</span><span class="el">${esc(r.el)}</span></div>
<div class="card-body">
<div class="card-head">
<div class="card-id"><div class="meta">${marks(r.rar)}<span class="rar">${esc(r.rar)}</span><span class="role">${esc(r.role || '—')}<span class="m-only"> · ${esc(r.spe || '—')}</span></span></div>
<div class="epi">(${esc(r.epi)})</div><div class="name">${esc(r.name)}</div></div>
${r.rn ? '<span class="stamp-rn" title="Rayon Noir"><span>黒</span><span>閃</span></span>' : ''}</div>
<div class="stats">${stat('PV', 'PV', r.pv, maxPV, true, 'pv')}${stat('TAI', 'TAIJUTSU', r.tai, maxST, td, 'tai')}${stat('JUJ', 'JUJUTSU', r.juj, maxST, !td, 'juj')}</div>
<div class="card-foot"><span>EO <span class="num">${nf(r.eoi)}</span> / <span class="num">${nf(r.eom)}</span></span><span>Jauge<span class="m-only"> sp.</span> <span class="num">${nf(r.js)}</span></span>${r.rn ? '<span class="end rn m-only">Rayon Noir</span>' : ''}<span class="end d-only">${esc(r.spe)}</span></div>
</div></div></a>`;
  }

  function tableHTML(list) {
    if (isMemory()) return memoryTableHTML(list);
    const th = (key, label, cls = '') => {
      if (!key) return `<th scope="col"${cls ? ` class="${cls}"` : ''}>${label}</th>`;
      const on = state.tri === key, arrow = on ? (state.ordre === 'asc' ? '↑' : '↓') : '↕';
      return `<th scope="col"${cls ? ` class="${cls}"` : ''}${on ? ` aria-sort="${state.ordre === 'asc' ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${key}">${label} <span class="arr" aria-hidden="true">${arrow}</span></button></th>`;
    };
    // infos secondaires regroupées dans une seule colonne à écarts fixes : les statistiques les recouvrent quand la place manque
    const sortBtn = (key, label) => {
      const on = state.tri === key, arrow = on ? (state.ordre === 'asc' ? '↑' : '↓') : '↕';
      return `<button type="button" data-sort="${key}">${label} <span class="arr" aria-hidden="true">${arrow}</span></button>`;
    };
    const num = (v, max, strong, k) => `<td class="tnum" data-s="${k}"><div class="v${strong ? '' : ' weak'}">${nf(v)}</div><div class="bar"><i${strong ? '' : ' class="weak"'} style="width:${pct(v, max)}"></i></div></td>`;
    const rows = list.map(r => {
      const td = (r.tai || 0) >= (r.juj || 0);
      return `<tr data-href="${ficheHref(r)}" data-el="${esc(r.el)}"><td><div class="tname">${tableIconHTML(r)}<div class="tname-id"><div class="tname-row"><a href="${ficheHref(r)}" title="(${esc(r.epi)})">${esc(r.name)}</a>${r.rn ? '<span class="stamp-rn row" role="img" aria-label="Rayon Noir" title="Rayon Noir"><span>黒</span><span>閃</span></span>' : ''}</div><div class="epi">(${esc(r.epi)})</div></div></div></td>
<td class="sec"><div class="fade"><span class="c-el"><span class="tdot" aria-hidden="true"></span>${esc(r.el)}</span><span class="c-rar">${esc(r.rar)}</span><span class="c-role">${esc(r.role || '—')}</span><span class="c-spe">${esc(r.spe || '—')}</span></div></td>
${num(r.pv, maxPV, true, 'pv')}${num(r.tai, maxST, td, 'tai')}${num(r.juj, maxST, !td, 'juj')}</tr>`;
    }).join('');
    return `<div class="table-wrap"><div class="tpanel"><table class="ftable"><caption class="visually-hidden">Fiches, cliquez un en-tête pour trier</caption>
<thead><tr>${th('personnage', 'Personnage')}<th scope="col" class="sec"${state.tri === 'rarete' ? ` aria-sort="${state.ordre === 'asc' ? 'ascending' : 'descending'}"` : ''}><div class="fade"><span class="c-el">Élément</span><span class="c-rar">${sortBtn('rarete', 'Rareté')}</span><span class="c-role">Rôle</span><span class="c-spe">Spécialité</span></div></th>${th('pv', 'PV')}${th('tai', '<span class="thl">Taijutsu</span><span class="ths">Tai</span>')}${th('juj', '<span class="thl">Jujutsu</span><span class="ths">Juj</span>')}</tr></thead>
<tbody>${rows}</tbody></table></div></div>`;
  }

  function emptyHTML() {
    const q = state.q.trim(), act = active();
    let msg = q ? `Recherche « ${q} »` : '';
    if (act.length) msg += (msg ? ' avec ' : '') + `${act.length} filtre${act.length > 1 ? 's' : ''} actif${act.length > 1 ? 's' : ''} (${act.map(a => a.v).join(', ')})`;
    msg += '. Essayez d’élargir :';
    const sugg = [];
    if (q) { const n = DATA.filter(r => matches(r, state, 'q')).length; if (n) sugg.push({ action: 'q', lab: `Effacer la recherche « ${q} »`, n }); }
    for (const { g, v } of act) {
      const st2 = Object.assign({}, state, { [g]: state[g].filter(x => x !== v) });
      const n = filtered(st2).length;
      if (n) sugg.push({ action: g + '|' + v, lab: `Retirer « ${g === 'élément' ? KANJI[v] + ' ' + v : v} »`, n });
    }
    return `<div class="empty"><div class="stamp-empty k" aria-hidden="true">無</div><h2>Aucune fiche ne correspond.</h2><p>${esc(msg)}</p>
<div class="sugg">${sugg.map(s => `<button type="button" data-remove="${esc(s.action)}"><span>${esc(s.lab)}</span><span class="num">${fiches(s.n)} →</span></button>`).join('')}</div>
<button type="button" class="btn-outline" data-reset>Tout réinitialiser · ${fiches(collection().length)}</button></div>`;
  }

  function chipsHTML() {
    const out = [];
    if (state.q.trim()) out.push(`<button type="button" class="chip" data-remove="q" aria-label="Retirer la recherche « ${esc(state.q.trim())} »">« ${esc(state.q.trim())} »<span class="x" aria-hidden="true">×</span></button>`);
    for (const { g, v } of active()) out.push(`<button type="button" class="chip"${g === 'élément' ? ` data-el="${esc(v)}"` : ''} data-remove="${esc(g + '|' + v)}" aria-label="Retirer le filtre ${esc(GROUP_LABEL[g])} : ${esc(v)}">${g === 'élément' ? `<span class="k">${KANJI[v]}</span>` : ''}${esc(v)}<span class="x" aria-hidden="true">×</span></button>`);
    return out.join('');
  }

  function groupHTML(g) {
    const head = `<div class="fgroup-head"><span>${GROUP_LABEL[g]}</span><span class="sel" data-sel="${g}"></span></div>`;
    if (g === 'élément') {
      return `<div class="fgroup" role="group" aria-label="${GROUP_LABEL[g]}">${head}<div class="el-grid">${ELEMENTS.map(e =>
        `<button type="button" data-el="${e}" data-g="${g}" data-v="${e}" aria-pressed="false"><span class="k">${KANJI[e]}</span><span class="lab">${e}</span></button>`).join('')}</div></div>`;
    }
    return `<div class="fgroup" role="group" aria-label="${GROUP_LABEL[g]}">${head}<div class="opt-grid">${options(g).map(v =>
      `<button type="button" data-g="${g}" data-v="${esc(v)}" aria-pressed="false">${g === 'rareté' ? marks(v) : ''}<span class="lab" data-t="${esc(v)}">${esc(v)}</span></button>`).join('')}</div></div>`;
  }

  function renderListSkeleton() {
    view.dataset.collection = state.collection;
    view.innerHTML = `<div class="list-layout">
<div class="m-tools">
  <div class="search-row"><input class="search" type="search" placeholder="Nom ou épithète…" aria-label="Rechercher un nom ou une épithète" autocomplete="off" spellcheck="false" data-search>
  <button type="button" class="btn-filters" data-open-filters aria-haspopup="dialog" aria-controls="filters">Filtres<span class="badge-n" hidden></span></button></div>
  <div class="el-quick" role="group" aria-label="Élément">${(isMemory() ? [] : ELEMENTS).map(e => `<button type="button" data-el="${e}" data-g="élément" data-v="${e}" aria-pressed="false"><span class="k">${KANJI[e]}</span><span class="lab">${e}</span></button>`).join('')}</div>
  <div class="count-row"><div class="count"><span class="n"></span><span class="of"></span></div><button type="button" class="link-reset" data-reset hidden>Tout réinitialiser</button></div>
  <div class="m-view-tools"><div class="collection-switch seg seg-pair" role="group" aria-label="Collection"><button type="button" data-collection="personnages" aria-pressed="${!isMemory()}"><span class="lab" data-t="Personnages">Personnages</span></button><button type="button" data-collection="souvenirs" aria-pressed="${isMemory()}"><span class="lab" data-t="Souvenirs">Souvenirs</span></button></div><div class="m-view seg seg-pair" role="group" aria-label="Vue"><button type="button" data-view="cartes" aria-pressed="true"><span class="lab" data-t="Cartes">Cartes</span></button><button type="button" data-view="tableau" aria-pressed="false"><span class="lab" data-t="Tableau">Tableau</span></button></div></div>
  <div class="chips"></div>
</div>
<div class="filters-wrap" id="filters-wrap">
  <div class="scrim" data-close-filters></div>
  <div class="filters" id="filters" aria-labelledby="filters-title">
    <div class="sheet-handle" aria-hidden="true"><span></span></div>
    <div class="sheet-head"><h2 id="filters-title">Filtres</h2><div class="actions"><button type="button" class="link-reset" data-reset>Tout réinitialiser</button><button type="button" class="btn-close" data-close-filters aria-label="Fermer les filtres">×</button></div></div>
    <div class="filters-body">
      <input class="search" type="search" placeholder="Nom ou épithète…" aria-label="Rechercher un nom ou une épithète" autocomplete="off" spellcheck="false" data-search>
      ${groups().map(groupHTML).join('')}${isMemory() ? memorySortHTML() : ''}
      <div class="reset-help"><button type="button" class="link-reset" data-reset>Tout réinitialiser</button></div>
    </div>
    <div class="sheet-foot"><button type="button" class="btn-see" data-close-filters></button></div>
  </div>
</div>
<div class="results">
  <div class="d-results-head"><div class="left"><div class="count"><span class="n"></span><span class="of"></span></div><div class="chips"></div></div>
  <div class="view"><div class="collection-switch seg seg-pair" role="group" aria-label="Collection"><button type="button" data-collection="personnages" aria-pressed="${!isMemory()}"><span class="lab" data-t="Personnages">Personnages</span></button><button type="button" data-collection="souvenirs" aria-pressed="${isMemory()}"><span class="lab" data-t="Souvenirs">Souvenirs</span></button></div><span class="vl">Vue</span><div class="seg seg-pair" role="group" aria-label="Vue"><button type="button" data-view="cartes" aria-pressed="true"><span class="lab" data-t="Cartes">Cartes</span></button><button type="button" data-view="tableau" aria-pressed="false"><span class="lab" data-t="Tableau">Tableau</span></button></div></div></div>
  <div class="results-body"></div>
</div></div>`;
    const foot = document.querySelector('body > .site-footer').cloneNode(true);
    foot.classList.add('in-results');
    view.querySelector('.results').appendChild(foot);
  }

  const resultPanels = new Map(); // Au plus quatre vues sans filtre, réutilisées avec leurs images.
  function updateList() {
    if (view.dataset.collection !== state.collection) {
      view.dataset.collection = state.collection;
      view.querySelector('.filters-body').innerHTML = `<input class="search" type="search" placeholder="Nom ou épithète…" aria-label="Rechercher un nom ou une épithète" autocomplete="off" spellcheck="false" data-search>${groups().map(groupHTML).join('')}${isMemory() ? memorySortHTML() : ''}<div class="reset-help"><button type="button" class="link-reset" data-reset>Tout réinitialiser</button></div>`;
      view.querySelector('.el-quick').innerHTML = (isMemory() ? [] : ELEMENTS).map(e => `<button type="button" data-el="${e}" data-g="élément" data-v="${e}" aria-pressed="false"><span class="k">${KANJI[e]}</span><span class="lab">${e}</span></button>`).join('');
    }
    const res = sorted(filtered()), n = res.length, act = active(), anything = act.length > 0 || !!state.q.trim() || !!state.tri;
    view.querySelectorAll('[data-search]').forEach(i => { if (i.value !== state.q) i.value = state.q; });
    view.querySelectorAll('.count .n').forEach(e => { e.textContent = n; });
    view.querySelectorAll('.count .of').forEach(e => { e.textContent = (isMemory() ? (n > 1 ? 'souvenirs' : 'souvenir') : (n > 1 ? 'fiches' : 'fiche')) + ' sur ' + collection().length; });
    view.querySelectorAll('.chips').forEach(e => { e.innerHTML = chipsHTML(); });
    view.querySelector('.count-row [data-reset]').hidden = !anything;
    view.querySelectorAll('.reset-help [data-reset], .sheet-head [data-reset]').forEach(b => { b.disabled = !anything; });
    const badge = view.querySelector('.btn-filters .badge-n');
    badge.hidden = !act.length; badge.textContent = act.length;
    view.querySelector('.btn-filters').setAttribute('aria-label', 'Filtres' + (act.length ? ` (${act.length} actif${act.length > 1 ? 's' : ''})` : ''));
    view.querySelectorAll('[data-g][data-v]').forEach(b => b.setAttribute('aria-pressed', String(state[b.dataset.g].includes(b.dataset.v))));
    view.querySelectorAll('[data-sel]').forEach(e => { const k = state[e.dataset.sel].length; e.textContent = k ? k + ' sélect.' : ''; });
    view.querySelector('.btn-see').textContent = 'Voir ' + fiches(n);
    syncListControls();
    view.querySelectorAll('[data-memory-sort]').forEach(b => b.setAttribute('aria-pressed', String(state.tri === b.dataset.memorySort)));
    const body = view.querySelector('.results-body');
    const paged = listPage(res);
    const pager = paged.total > 1 ? paginationHTML(paged.page, paged.total) : '';
    const panelKey = (DESKTOP.matches || !isMemory()) && !state.q.trim() && !act.length && !state.tri ? state.collection + '/' + state.vue : null;
    const cached = panelKey && resultPanels.get(panelKey);
    if (!cached || body.firstElementChild !== cached) stopCardPreview();
    if (cached) {
      if (body.firstElementChild !== cached) {
        body.textContent = '';
        body.appendChild(cached);
      }
    }
    else {
      const content = !n ? emptyHTML() : tableMode() ? tableHTML(paged.records) : `<div class="cards">${paged.records.map(cardHTML).join('')}</div>`;
      body.innerHTML = pager + content + pager;
      if (panelKey && n) resultPanels.set(panelKey, body.firstElementChild);
    }
    live.textContent = fiches(n) + ' sur ' + collection().length;
  }

  function renderList() {
    document.body.dataset.route = 'list';
    document.title = LIST_TITLE;
    if (!view.querySelector('.list-layout')) renderListSkeleton();
    lastListHash = listHash();
    updateList();
  }

  function openSheet() {
    if (DESKTOP.matches) return;
    lastFocus = document.activeElement;
    sheetOpen = true;
    const wrap = view.querySelector('#filters-wrap'), panel = view.querySelector('#filters');
    wrap.classList.add('open');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    document.body.style.overflow = 'hidden';
    panel.querySelector('.btn-close').focus();
  }
  function closeSheet() {
    if (!sheetOpen) return;
    sheetOpen = false;
    const wrap = view.querySelector('#filters-wrap'), panel = view.querySelector('#filters');
    if (wrap) wrap.classList.remove('open');
    if (panel) { panel.removeAttribute('role'); panel.removeAttribute('aria-modal'); }
    document.body.style.overflow = '';
    // retour du focus au déclencheur (ou au bouton Filtres si le clic ne l'avait pas donné, ex. Safari)
    const back = lastFocus && lastFocus !== document.body && document.contains(lastFocus) ? lastFocus : view.querySelector('.btn-filters');
    if (back) back.focus();
  }

  /* ---------------- Fiche ---------------- */

  const costIn = t => { const m = String(t || '').match(/coût en énergie occulte\s*:\s*(\d+)/); return m ? +m[1] : null; };
  const skillIconUrl = (skill, prefix = '') => skill[prefix + 'url_image'] || (skill[prefix + 'clé_image']
    ? 'https://cdn.jjkppdb.com/skill_icons/' + encodeURIComponent(skill[prefix + 'clé_image']) + '.png' : '');

  function skillIconHTML(src) {
    const image = src ? `<img data-skill-icon src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="48" height="48">` : '';
    return `<span class="skill-icon" aria-hidden="true">${image}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/></svg></span>`;
  }
  // Nom court de l'état qui modifie le kit : premier « … » du texte modifié, ou « Dans l'état X, » ; sinon null.
  function stateName(text) {
    const first = String(text || '').split('\n').find(l => l.trim()) || '';
    let m = /«\s*([^»]+?)\s*»/.exec(first);
    if (m && m[1].length <= 24) return m[1];
    m = /dans l['’]état\s+([A-ZÀ-Ý][\p{L}'’ -]{0,22}?)\s*[,(:]/u.exec(first);
    return m ? m[1] : null;
  }

  const KIT_VERSIONS = { v1: 'modifiee', v2: 'modifiee2', sp: 'sp' };

  function skillsOf(d) {
    const s = d['statistiques'] || {};
    const awakening = d['éveil_sp'] || {};
    const mk = (type, short, b, cost, unit, opts = {}) => {
      const t = p => ({ 1: b[p + 'effet'] || '', 10: b[p + 'effet_niv10'] || '' });
      const modCost = p => b[p + 'coût_énergie'] ?? costIn(b[p + 'effet'] || b[p + 'effet_niv10']);
      const sp = awakening[opts.key || opts.kind] || {};
      return {
        type, short, unit, kind: opts.kind || '', noLevels: !!opts.noLevels, name: b['nom'] || '', cost: cost ?? null,
        icons: { base: skillIconUrl(b), v1: skillIconUrl(b, 'modifié_'), v2: skillIconUrl(b, 'modifié2_'), sp: skillIconUrl(sp) },
        cooldown: b.recharge, tandemGain: b.gain_jauge_duo,
        names: { v1: b['modifié_nom'], v2: b['modifié2_nom'], sp: sp.nom },
        text: { base: t(''), v1: t('modifié_'), v2: t('modifié2_'), sp: { 1: sp.effet, 10: sp.effet_niv10 } },
        costs: { v1: opts.fixedCost ? cost : modCost('modifié_') ?? cost ?? null, v2: opts.fixedCost ? cost : modCost('modifié2_') ?? cost ?? null, sp: sp['coût_énergie'] ?? cost ?? null },
        unlock: sp.déblocage, spOnly: sp.exclusif,
      };
    };
    const an = d['attaque_normale'] || {}, ul = d['ultime'] || {}, co = d['ultime_coopérative'] || {};
    // L'attaque normale est affichée comme « Compétence 1 » ; les compétences suivantes sont décalées d'un rang.
    const out = [mk('Compétence 1', 'C1', an, null, 'EO', { kind: 'c1' })];
    (d['compétences'] || []).forEach((c, i) => { const n = (c['indice'] ?? i + 1) + 1; out.push(mk('Compétence ' + n, 'C' + n, c, c['coût_énergie'], 'EO', { kind: 'c' + Math.min(n, 3), key: 'c' + n })); });
    out.push(mk('Ultime', 'Ult.', ul, s['jauge_spéciale'], 'Jauge', { fixedCost: true, kind: 'ult' }));
    (d['compétences_tandem'] || []).forEach((skill, index) => {
      const number = index + 1;
      out.push(mk('Tandem ' + number, 'T' + number, skill, skill['coût_énergie'], 'EO', { kind: 'tandem' }));
    });
    const passives = (d['compétences_auto'] || []).map((c, i) => [c['indice'] ?? i + 1, c]);
    const autoIndices = new Set(passives.map(([n]) => n));
    for (const key of Object.keys(awakening)) {
      if (!/^auto\d+$/.test(key)) continue;
      const n = Number(key.slice(4));
      if (!autoIndices.has(n)) passives.push([n, {}]);
    }
    passives.forEach(([n, c]) => out.push(mk('Compétence auto ' + n, 'Auto ' + n, c, null, '', { noLevels: true, kind: 'auto', key: 'auto' + n })));
    if (co['effet']) out.push(mk('Ultime coopérative', 'Coop.', { effet: co['effet'] }, null, '', { noLevels: true, kind: 'coop' }));
    if (co['effet_renforcé']) out.push(mk('Ultime coopérative renforcée', 'Coop.+', { effet: co['effet_renforcé'] }, null, '', { noLevels: true, kind: 'coop' }));
    return out;
  }
  const hasVer = (sk, v) => !!(sk.text[v] && (sk.text[v][1] || sk.text[v][10]));
  const kitVersions = skills => Object.keys(KIT_VERSIONS).filter(v => skills.some(sk => hasVer(sk, v)));

  function parseLines(txt) {
    const out = []; let gap = false;
    String(txt || '').split('\n').forEach(raw => {
      const l = raw.trim();
      if (!l) { gap = true; return; }
      let ty = 'p', mk = '', t = l;
      if (l[0] === '▼') { ty = 'c'; mk = '▼'; t = l.slice(1).trim(); }
      else if (l[0] === '※') { ty = 'n'; mk = '※'; t = l.slice(1).trim(); }
      else if (l[0] === '·') { ty = 'b'; mk = '–'; t = l.slice(1).trim(); }
      t = t.replace(/\p{L}/u, c => c.toLocaleUpperCase('fr-FR'));
      out.push({ ty, mk, t, en: EN.test(l), sp: !out.length ? '' : gap ? 'gap' : 'near' });
      gap = false;
    });
    return out;
  }
  function lineHTML(ln) {
    const segs = ln.t.split(/(\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?\s?%|«[^»]+»)/g).filter(Boolean).map(s => (/^\d/.test(s) ? `<b class="pc">${esc(s)}</b>` : s[0] === '«' ? `<b class="st">${esc(s)}</b>` : esc(s))).join('');
    return `<div class="ln ${ln.ty} ${ln.sp}"><span class="mk" aria-hidden="true">${ln.mk}</span><span class="t"><span${ln.en ? ' class="en"' : ''}>${segs}</span>${ln.en ? '<span class="en-badge" title="Ligne restée en anglais">EN</span>' : ''}</span></div>`;
  }

  function dateFr(v) {
    const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(String(v || ''));
    if (!m || !MONTHS[+m[2] - 1]) return v || '—';
    return (+m[1] === 1 ? '1er' : String(+m[1])) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[3];
  }

  function kitHTML(r, skills, lvl, ver, labels, versions) {
    const phrase = v => labels[v].phrase || (labels[v].generic ? 'en version ' + labels[v].text.toLowerCase() : 'sous « ' + labels[v].text + ' »');
    const spVersion = ver === 'sp' || (ver === 'v1' && r.d.libellé_version_modifiée === labels.sp.text);
    let nEN = 0;
    const sections = skills.map(sk => {
      const useVer = ver !== 'base' && hasVer(sk, ver);
      const tv = sk.text[useVer ? ver : 'base'];
      const spLevelTenOnly = !sk.noLevels && useVer && spVersion && !tv[1] && !!tv[10];
      const text = sk.noLevels ? tv[1] || tv[10] : lvl === 10 || spLevelTenOnly ? tv[10] || tv[1] : tv[1];
      const missing = !sk.noLevels && lvl === 1 && !tv[1] && !!tv[10] && !spLevelTenOnly;
      const levelNote = spLevelTenOnly ? '<p class="sort-hint">Niveau 10</p>' : '';
      const lines = parseLines(text);
      nEN += lines.filter(l => l.en).length;
      const name = useVer ? sk.names[ver] || sk.name : sk.name;
      const unlock = useVer && ver === 'sp' && sk.unlock ? `<p class="sort-hint">Déblocage : ${esc(sk.unlock)}</p>` : '';
      const cost = useVer ? sk.costs[ver] : sk.cost;
      const own = versions.filter(v => hasVer(sk, v));
      let mod = '';
      if (own.length) {
        const badge = useVer ? `<span class="modbadge on">Version ${esc(labels[ver].text)}</span>` : `<span class="modbadge">Change ${esc(own.map(phrase).join(' / '))}</span>`;
        const was = useVer && cost !== sk.cost ? `<span class="was">Base : ${sk.cost != null ? nf(sk.cost) + ' EO' : 'sans coût'}</span>` : '';
        mod = `<div class="modrow">${badge}${was}</div>`;
      }
      const costBox = cost != null ? `<div class="cost"><span class="num">${nf(cost)}</span><span class="u">${esc(sk.unit)}</span></div>` : '';
      const tandem = sk.kind === 'tandem';
      const heading = tandem ? 'h4' : 'h3';
      const icon = sk.kind === 'auto' || sk.kind === 'coop' ? '' : skillIconHTML(sk.icons[useVer ? ver : 'base'] || sk.icons.base);
      const details = tandem ? `<div class="tandem-details">${sk.cooldown != null ? `<span>Recharge : ${nf(sk.cooldown)} tours</span>` : ''}${sk.tandemGain != null ? `<span>Jauge du duo : +${nf(sk.tandemGain)}</span>` : ''}</div>` : '';
      const typeLabel = name ? `<div class="skill-type">${esc(sk.type)}</div>` : '';
      const title = `<div>${typeLabel}<${heading}>${esc(name || sk.type)}</${heading}>${details}</div>`;
      sk.tocCost = cost != null ? nf(cost) + ' ' + sk.unit : '';
      sk.tocName = name || sk.type;
      return `<section class="skill" id="${sk.id}" data-kind="${sk.kind}" aria-label="${esc(sk.type)}${name ? ' : ' + esc(name) : ''}">
<div class="skill-meta">${typeLabel}${costBox}${mod}</div>
<div class="skill-main"><div class="skill-top"><div class="skill-heading">${icon}${title}</div>${costBox}</div>${mod}${unlock}${levelNote}
<div class="lines">${missing ? '<p class="missing">Donnée niv. 1 absente de la source ; aucune valeur inventée.</p>' : lines.length ? lines.map(lineHTML).join('') : '<p class="missing">Aucune description disponible.</p>'}</div></div></section>`;
    });
    const firstTandem = skills.findIndex(sk => sk.kind === 'tandem');
    if (firstTandem !== -1) {
      const count = skills.filter(sk => sk.kind === 'tandem').length;
      const tandemSections = sections.slice(firstTandem, firstTandem + count).join('');
      sections.splice(firstTandem, count, `<section aria-labelledby="tandem-title"><h3 id="tandem-title" class="tandem-title">Compétences tandem</h3>${tandemSections}</section>`);
    }
    const target = ver !== 'base' ? ver : versions[0];
    const nMod = target ? skills.filter(sk => hasVer(sk, target)).length : 0;
    const notes = [];
    if (target) notes.push(`<span>${nMod} compétence${nMod > 1 ? 's changent' : ' change'} ${esc(phrase(target))}</span>`);
    if (nEN) notes.push(`<span><span class="en-badge">EN</span>${nEN} ligne${nEN > 1 ? 's restées' : ' restée'} en anglais, soulignée${nEN > 1 ? 's' : ''} en pointillé</span>`);
    const verSeg = versions.length ? `<div class="grp"><span class="tlab">Version</span><div class="seg ver v${versions.length + 1}" role="group" aria-label="Version du kit">
<button type="button" data-ver="base" aria-pressed="${ver === 'base'}"><span class="lab" data-t="Base">Base</span></button>${versions.map(v => `<button type="button" class="fill" data-ver="${v}" aria-pressed="${ver === v}"><span class="lab" data-t="${esc(labels[v].text)}">${esc(labels[v].text)}</span></button>`).join('')}</div></div>` : '';
    return `<div class="kit-head"><h2 id="kit-title">Kit de compétences</h2>
<div class="kit-toggles${versions.length ? '' : ' one'}"><div class="grp"><span class="tlab">Niveau</span><div class="seg lvl" role="group" aria-label="Niveau du kit"><button type="button" data-lvl="1" aria-pressed="${lvl === 1}"><span class="lab" data-t="Niv. 1">Niv. 1</span></button><button type="button" data-lvl="10" aria-pressed="${lvl === 10}"><span class="lab" data-t="Niv. 10">Niv. 10</span></button></div></div>${verSeg}</div>
${notes.length ? `<div class="kit-notes">${notes.join('')}</div>` : ''}</div>${notes.length ? `<div class="kit-notes after">${notes.join('')}</div>` : ''}${sections.join('')}`;
  }

  function neighbours(r) {
    let list = visibleOrder();
    if (!list.includes(r)) list = DATA.filter(x => x.memory === r.memory);
    const i = list.indexOf(r);
    return { prev: list[i - 1] || null, next: list[i + 1] || null };
  }

  // Kit et sommaire d'une fiche pour un niveau (1/10) et une version (base, v1, v2) donnés par l'URL.
  function ficheKit(r, qs) {
    const p = new URLSearchParams(qs);
    const lvl = p.get('niv') === '10' ? 10 : 1;
    const allSkills = skillsOf(r.d);
    const versions = kitVersions(allSkills);
    const requestedVersion = p.get('version');
    const legacySP = requestedVersion === 'sp' && r.d.libellé_version_modifiée === 'Éveil SP';
    const ver = versions.find(v => KIT_VERSIONS[v] === requestedVersion || (legacySP && v === 'v1')) || 'base';
    allSkills.forEach((sk, i) => { sk.id = `sk-${i}`; });
    const skills = allSkills.filter(sk => ver === 'sp' || !sk.spOnly);
    const labels = { sp: { text: 'Éveil SP', phrase: 'avec l’éveil SP' } };
    for (const [v, fallback] of [['v1', 'Modifiée'], ['v2', 'Modifiée 2']]) {
      const custom = v === 'v1' && r.d['libellé_version_modifiée'];
      const sk = skills.find(x => hasVer(x, v));
      const nm = sk && stateName(sk.text[v][1] || sk.text[v][10]);
      labels[v] = custom ? { text: custom, phrase: `avec « ${custom} »` }
        : nm ? { text: nm, generic: false } : { text: fallback, generic: true };
    }
    const kit = kitHTML(r, skills, lvl, ver, labels, versions);
    const toc = `<h2>Sommaire du kit</h2>${skills.map(sk => `<button type="button" data-goto="${sk.id}" data-kind="${sk.kind}"><span class="sh">${esc(sk.short)}</span><span>${esc(sk.tocName)}</span><span class="tc">${esc(sk.tocCost)}</span></button>`).join('')}`;
    return { lvl, kit, toc };
  }

  function renderFiche(route) {
    document.body.dataset.route = 'fiche';
    closeSheet();
    const r = BY_ID.get(route.id);
    if (!r) {
      document.title = 'Fiche introuvable · JJKPP [RK]';
      view.dataset.fiche = '';
      view.innerHTML = `<div class="notfound"><h1 tabindex="-1">Fiche introuvable</h1><p class="mu">Aucune fiche ne porte l'identifiant « ${esc(route.id)} ».</p><a class="btn-outline" href="${esc(lastListHash)}">Toutes les fiches</a></div>`;
      view.querySelector('h1').focus({ preventScroll: true });
      return;
    }
    if (r.memory !== isMemory()) { state.collection = r.memory ? 'souvenirs' : 'personnages'; state.q = ''; GROUPS.forEach(g => {state[g] = [];}); lastListHash = listHash(); }
    if (r.memory) return renderMemory(r);
    const { lvl, kit, toc } = ficheKit(r, route.qs);
    const { prev, next } = neighbours(r);
    const nav = (x, dir) => x ? `<a href="${ficheHref(x)}${lvl === 10 ? '?niv=10' : ''}" data-nav aria-label="Fiche ${dir === 'prev' ? 'précédente' : 'suivante'} : ${esc(x.d['titre'] || x.name)}">${dir === 'prev' ? '‹<span class="who">' + esc(x.name) + '</span>' : '<span class="who">' + esc(x.name) + '</span>›'}</a>`
      : `<a aria-disabled="true" aria-label="Pas de fiche ${dir === 'prev' ? 'précédente' : 'suivante'}">${dir === 'prev' ? '‹' : '›'}</a>`;
    const td = (r.tai || 0) >= (r.juj || 0);
    const sstat = (lab, v, max, strong, k) => `<div data-s="${k}"><div class="lab">${lab}</div><div class="v${strong === false ? ' weak' : ''}">${nf(v)}</div>${max ? `<div class="bar"><i${strong === false ? ' class="weak"' : ''} style="width:${pct(v, max)}"></i></div>` : ''}</div>`;
    document.title = (r.d['titre'] || r.name) + ' · JJKPP [RK]';
    view.innerHTML = `<nav class="m-nav" aria-label="Navigation de fiche"><a class="btn-back" href="${esc(lastListHash)}" data-back><span class="arr" aria-hidden="true">←</span>Fiches</a><div class="pn">${nav(prev, 'prev').replace(/<span class="who">[^<]*<\/span>/, '')}${nav(next, 'next').replace(/<span class="who">[^<]*<\/span>/, '')}</div></nav>
<nav class="d-nav" aria-label="Navigation de fiche"><div class="crumbs"><a class="btn-back" href="${esc(lastListHash)}" data-back>← Toutes les fiches</a><span class="sep" aria-hidden="true">/</span><span class="cur">(${esc(r.epi)}) ${esc(r.name)}</span></div><div class="pn">${nav(prev, 'prev')}${nav(next, 'next')}</div></nav>
<div class="fiche" data-el="${esc(r.el)}">
<div class="fiche-side">
<section class="idcard" aria-label="Identité">
<div class="strip" aria-hidden="true"><span class="k">${r.k}</span><span class="el">${esc(r.el)}</span></div>
<div class="idcard-body">
<div class="idcard-title"><div class="idcard-head"><img class="icon" referrerpolicy="no-referrer" ${ficheIconAttrs(r)} alt="" decoding="async" width="96" height="96">
<div class="idcard-id"><div class="meta">${marks(r.rar, 'big')}<span class="rar">${esc(r.rar)}</span><span>${esc(r.cats.join(' · '))}</span></div>
<div class="epi">(${esc(r.epi)})</div></div>
${r.rn ? '<span class="stamp-rn" role="img" aria-label="Rayon Noir" title="Rayon Noir"><span>黒</span><span>閃</span></span>' : ''}</div>
<h1 tabindex="-1">${esc(r.name)}</h1></div>
<dl class="info"><dt>Rôle</dt><dd>${esc(r.role || '—')}</dd><dt>Spécialité</dt><dd>${esc(r.spe || '—')}</dd><dt>Affiliation</dt><dd>${esc(r.d['affiliation'] || '—')}</dd><dt>Sortie</dt><dd>${esc(dateFr(r.d['date_de_sortie']))}</dd></dl>
<div class="sgrid">${sstat('PV', r.pv, maxPV, true, 'pv')}${sstat('Taijutsu', r.tai, maxST, td, 'tai')}${sstat('Jujutsu', r.juj, maxST, !td, 'juj')}${sstat('EO init.', r.eoi, 0, undefined, 'eoi')}${sstat('EO max.', r.eom, 0, undefined, 'eom')}${sstat('Jauge sp.', r.js, 0, undefined, 'js')}${r.duoGauge != null ? sstat('Jauge du duo', r.duoGauge, 0, undefined, 'duo') : ''}</div>
</div></section>
<nav class="toc" aria-label="Sommaire du kit">${toc}</nav>
</div>
<section class="kit" id="kit" aria-labelledby="kit-title">${kit}</section>
</div>`;
    view.dataset.fiche = r.id;
    window.scrollTo(0, 0);
    view.querySelector('h1').focus({ preventScroll: true });
  }

  function selectKitSkill(button) {
    const section = document.getElementById(button.dataset.goto);
    if (!section) return;
    view.querySelector('.toc [aria-current="location"]')?.removeAttribute('aria-current');
    view.querySelector('.skill.is-current')?.classList.remove('is-current');
    button.setAttribute('aria-current', 'location');
    section.classList.add('is-current');
    return section;
  }

  // Bascule niv. / version : URL mise à jour sans nouvelle entrée d'historique ; seuls le kit et le sommaire sont redessinés.
  function setFicheParam(key, value, attr) {
    const route = parseRoute();
    const r = route.name === 'fiche' && BY_ID.get(route.id);
    if (!r) return;
    const p = new URLSearchParams(route.qs);
    if (value == null) p.delete(key); else p.set(key, value);
    const s = p.toString();
    history.replaceState(null, '', '#/fiche/' + encodeURIComponent(route.id) + (s ? '?' + s : ''));
    const { lvl, kit, toc } = ficheKit(r, s);
    // Les sélecteurs déjà affichés sont gardés tels quels : seul aria-pressed change, la pastille et les couleurs glissent sans saut.
    const keep = view.querySelector('#kit .kit-toggles');
    view.querySelector('#kit').innerHTML = kit;
    const fresh = view.querySelector('#kit .kit-toggles');
    if (keep && fresh && keep.querySelectorAll('button').length === fresh.querySelectorAll('button').length) {
      const pressed = [...fresh.querySelectorAll('button')].map(b => b.getAttribute('aria-pressed'));
      fresh.replaceWith(keep);
      keep.querySelectorAll('button').forEach((b, i) => { if (b.getAttribute('aria-pressed') !== pressed[i]) b.setAttribute('aria-pressed', pressed[i]); });
    }
    const summary = view.querySelector('.toc');
    const selected = summary.querySelector('[aria-current="location"]')?.dataset.goto;
    summary.innerHTML = toc;
    const selectedButton = selected && summary.querySelector(`[data-goto="${selected}"]`);
    if (selectedButton) selectKitSkill(selectedButton);
    view.querySelectorAll('[data-nav][href]').forEach(a => { a.setAttribute('href', a.getAttribute('href').split('?')[0] + (lvl === 10 ? '?niv=10' : '')); });
    const again = view.querySelector(`#kit [${attr.name}="${attr.value}"]`);
    if (again) again.focus({ preventScroll: true });
  }

  /* ---------------- Routage ---------------- */

  function showRouteStatus(route, target, failed = false) {
    const results = current === 'list' && route.name === 'list' && view.querySelector('.results-body');
    if (results) view.querySelectorAll('.count .n, .count .of, .chips').forEach(el => { el.textContent = ''; });
    const title = target === 'souvenirs' ? 'souvenirs' : 'fiches';
    (results || view).innerHTML = failed
      ? `<p class="noscript" role="alert">Impossible de charger les ${title}. <button type="button" class="link-reset" data-retry>Réessayer</button></p>`
      : `<p class="noscript" role="status">Chargement des ${title}…</p>`;
  }

  async function onRoute() {
    stopCardPreview();
    clearTimeout(searchTimer);
    const version = ++routeVersion;
    const r = parseRoute();
    const target = r.name === 'fiche'
      ? (r.id.startsWith('souvenir-') ? 'souvenirs' : 'personnages')
      : (new URLSearchParams(r.qs).get('collection') === 'souvenirs' ? 'souvenirs' : 'personnages');
    view.setAttribute('aria-busy', 'true');
    if (!collectionRequests.has(target)) showRouteStatus(r, target);
    try {
      await loadCollection(target);
    } catch (error) {
      if (version !== routeVersion) return;
      view.removeAttribute('aria-busy');
      showRouteStatus(r, target, true);
      return;
    }
    if (version !== routeVersion) return;
    view.removeAttribute('aria-busy');
    return transitionContent(() => {
      if (r.name === 'fiche') {
        if (current === 'list') { listScroll = window.scrollY; cameFromList = true; }
        current = 'fiche';
        renderFiche(r);
      } else {
        const back = current === 'fiche';
        current = 'list';
        cameFromList = false;
        readListParams(r.qs);
        renderList();
        if (back) requestAnimationFrame(() => window.scrollTo(0, listScroll));
      }
    }, () => version === routeVersion);
  }

  /* ---------------- Événements ---------------- */

  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const card = e.target.closest('[data-card-animation]');
    if (card && !card.contains(e.relatedTarget)) startCardPreview(card);
  });
  document.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse') return;
    const card = cardPreview?.card;
    if (card?.contains(e.target) && !card.contains(e.relatedTarget)) stopCardPreview();
  });
  document.addEventListener('pointercancel', stopCardPreview);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCardPreview(); });
  window.addEventListener('blur', stopCardPreview);
  watchMedia(REDUCED_MOTION, stopCardPreview);

  document.addEventListener('error', e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    if (img.dataset.skillIcon !== undefined) {
      img.remove();
    } else if (img.dataset.originalSrc) {
      const source = img.dataset.originalSrc;
      delete img.dataset.originalSrc;
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      if (img.getAttribute('src') !== source) img.src = source;
    }
  }, true);

  document.addEventListener('click', e => {
    if (e.target.closest('[data-retry]')) return onRoute();
    const t = e.target.closest('button[data-collection],[data-list-page],[data-memory-sort],[data-g],[data-remove],[data-reset],[data-open-filters],[data-close-filters],[data-view],[data-sort],[data-back],[data-nav],[data-lvl],[data-ver],[data-goto],tr[data-href]');
    if (!t) return;
    if (t.dataset.collection) {
      if (t.dataset.collection === state.collection) return;
      state.collection = t.dataset.collection; state.q = ''; state.tri = ''; state.ordre = 'desc'; GROUPS.forEach(g => { state[g] = []; });
      return commitList(true);
    }
    if (t.dataset.listPage) {
      if (t.disabled) return;
      commitList(false, Number(t.dataset.listPage));
      view.querySelector('.memory-pages span')?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      return;
    }
    if (t.dataset.memorySort) { state.tri = t.dataset.memorySort; state.ordre = 'desc'; return commitList(); }
    if (t.dataset.g) {
      const list = state[t.dataset.g], v = t.dataset.v;
      state[t.dataset.g] = list.includes(v) ? list.filter(x => x !== v) : list.concat(v);
      return commitList();
    }
    if (t.dataset.remove) {
      if (t.dataset.remove === 'q') state.q = '';
      else { const [g, v] = t.dataset.remove.split('|'); state[g] = state[g].filter(x => x !== v); }
      return commitList();
    }
    if (t.hasAttribute('data-reset')) { state.q = ''; state.tri = ''; state.ordre = 'desc'; GROUPS.forEach(g => { state[g] = []; }); return commitList(); }
    if (t.hasAttribute('data-open-filters')) return openSheet();
    if (t.hasAttribute('data-close-filters')) return closeSheet();
    if (t.dataset.view) { if (state.vue === t.dataset.view) return; state.vue = t.dataset.view; return commitList(true); }
    if (t.dataset.sort) {
      const k = t.dataset.sort;
      if (state.tri === k) state.ordre = state.ordre === 'desc' ? 'asc' : 'desc';
      else { state.tri = k; state.ordre = k === 'personnage' ? 'asc' : 'desc'; }
      return commitList();
    }
    if (t.hasAttribute('data-back') && cameFromList) { e.preventDefault(); return history.back(); }
    if (t.hasAttribute('data-nav')) { e.preventDefault(); return location.replace(t.getAttribute('href')); }
    if (t.dataset.lvl) return setFicheParam('niv', t.dataset.lvl === '10' ? '10' : null, { name: 'data-lvl', value: t.dataset.lvl });
    if (t.dataset.ver) return setFicheParam('version', KIT_VERSIONS[t.dataset.ver] || null, { name: 'data-ver', value: t.dataset.ver });
    if (t.dataset.goto) {
      selectKitSkill(t)?.scrollIntoView({ behavior: REDUCED_MOTION.matches ? 'instant' : 'smooth', block: 'start' });
      return;
    }
    if (t.matches('tr[data-href]') && !e.target.closest('a')) location.hash = t.dataset.href;
  });

  document.addEventListener('input', e => {
    if (!e.target.matches('[data-search]')) return;
    state.q = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(commitList, 120);
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && sheetOpen) { closeSheet(); return; }
    if (sheetOpen && e.key === 'Tab') {
      const panel = view.querySelector('#filters');
      const f = [...panel.querySelectorAll('button,input')].filter(x => x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });

  /* ---------------- Segments : pastille glissante ---------------- */

  // La pastille (::before du .seg) est placée sous le bouton pressé via des variables CSS ; un changement de bouton la fait glisser.
  function setBox(g, box) { ['--seg-x', '--seg-y', '--seg-w', '--seg-h'].forEach((v, i) => g.style.setProperty(v, box[i])); }
  function placeSeg(g) {
    if (g.classList.contains('seg-pair')) return;
    const on = g.querySelector(':scope>button[aria-pressed="true"]');
    if (!on || !on.offsetWidth) { g.classList.remove('seg-on'); return; }
    const initial = !g.classList.contains('seg-on');
    if (initial) g.classList.add('seg-still');
    g.classList.toggle('seg-fill', on.classList.contains('fill'));
    // CSS reprend naturellement à la position visible, même à mi-glissement.
    setBox(g, [on.offsetLeft + 'px', on.offsetTop + 'px', on.offsetWidth + 'px', on.offsetHeight + 'px']);
    g.classList.add('seg-on');
    if (initial) { void g.offsetWidth; g.classList.remove('seg-still'); }
  }
  const placeAllSegs = () => document.querySelectorAll('.seg:not(.seg-pair)').forEach(g => { g.classList.remove('seg-on'); placeSeg(g); });
  new MutationObserver(muts => {
    const seen = new Set();
    muts.forEach(m => {
      if (m.type === 'attributes') { const g = m.target.parentElement; if (g && g.classList.contains('seg') && !g.classList.contains('seg-pair')) seen.add(g); return; }
      m.addedNodes.forEach(n => { if (n.nodeType === 1 && !n.matches('.cards,.table-wrap,.results-leaving')) (n.matches('.seg:not(.seg-pair)') ? [n] : n.querySelectorAll('.seg:not(.seg-pair)')).forEach(g => { if (!g.classList.contains('seg-on')) seen.add(g); }); });
    });
    seen.forEach(g => placeSeg(g));
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });
  window.addEventListener('resize', placeAllSegs);
  if (document.fonts) document.fonts.ready.then(placeAllSegs);

  watchMedia(DESKTOP, () => {
    closeSheet();
    if (!DESKTOP.matches) {
      resultPanels.delete('souvenirs/cartes');
      resultPanels.delete('souvenirs/tableau');
    }
    if (current === 'list') updateList();
  });
  watchMedia(STILL_CARDS, stopContentAnimation);
  window.addEventListener('hashchange', onRoute);
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  placeAllSegs();

  const getJSON = url => fetch(url).then(res => { if (!res.ok) throw new Error(url + ' : HTTP ' + res.status); return res.json(); });
  function loadCollection(name) {
    if (collectionRequests.has(name)) return collectionRequests.get(name);
    if (!categoriesRequest) categoriesRequest = getJSON('data/categories.json').catch(error => { categoriesRequest = null; throw error; });
    const request = Promise.all([
      getJSON(name === 'souvenirs' ? 'data/souvenirs.json' : 'data/characters.json'), categoriesRequest,
    ]).then(([list, categories]) => {
      rawCollections[name] = list;
      prepare(rawCollections.personnages, categories['catégories'] || {}, rawCollections.souvenirs);
    }).catch(error => { collectionRequests.delete(name); throw error; });
    collectionRequests.set(name, request);
    return request;
  }
  onRoute();
})();
