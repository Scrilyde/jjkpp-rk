import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../../assets/app.js', import.meta.url), 'utf8');
const characters = JSON.parse(fs.readFileSync(new URL('../../data/characters.json', import.meta.url)));
const memories = JSON.parse(fs.readFileSync(new URL('../../data/souvenirs.json', import.meta.url)));

function browser(fetch, stillCards = false, timers = { setTimeout, clearTimeout }) {
  const view = { setAttribute() {}, removeAttribute() {}, innerHTML: '', dataset: { collection: 'personnages' }, querySelectorAll: () => [] };
  const location = { hash: '#/' };
  const listeners = {};
  const context = vm.createContext({
    listeners, HTMLImageElement: class {},
    fetch, URLSearchParams, ...timers,
    location, history: { replaceState(_state, _title, hash) { location.hash = hash; } },
    document: {
      title: 'Test', body: {}, fonts: null,
      getElementById: () => view, querySelectorAll: () => [], querySelector: () => null,
      documentElement: { getAttribute: () => 'dark' }, addEventListener(type, handler) { listeners[type] = handler; },
    },
    window: { matchMedia: query => ({ matches: stillCards && query.includes('prefers-reduced-motion'), addEventListener() {} }), addEventListener() {} },
    MutationObserver: class { observe() {} },
    requestAnimationFrame: fn => fn(),
  });
  vm.runInContext(source.replace('  onRoute();\n})();', `
    globalThis.renders = [];
    renderList = () => renders.push(state.collection);
    updateList = () => renders.push(state.collection);
    renderFiche = route => renders.push(route.id);
    globalThis.api = { loadCollection, onRoute, records: () => DATA, visibleOrder, imageAttrs, cardHTML, ficheKit, ficheIconAttrs, transitionContent, state, commitList, bonusHTML };
  })();`), context);
  return context;
}
const response = url => Promise.resolve({ ok: true, json: async () => url.includes('categories') ? { catégories: {} } : url.includes('souvenirs') ? memories : characters });

test('les portraits des fiches utilisent JJKPPDB sans remplacer les icônes d’origine', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  const files = new Set();
  for (const record of b.api.records()) {
    const file = record.d['icône_jjkppdb'];
    assert.match(file, /^[\w-]+\.(?:png|jpe?g)$/i, record.id);
    assert.ok(!files.has(file), record.id);
    files.add(file);
    assert.equal(b.api.ficheIconAttrs(record),
      `src="https://cdn.jjkppdb.com/character_icons/${file}" data-original-src="${record.icon.replaceAll('&', '&amp;')}"`);
  }
  const icon = 'assets/images/YellowSSRYujiMegumiIcon1.png';
  assert.equal(b.api.ficheIconAttrs({ d: {}, icon }), `src="${icon}"`);
});

test('la première liste charge uniquement les personnages et partage les requêtes suivantes', async () => {
  const calls = [];
  const b = browser(url => { calls.push(url); return response(url); });
  await b.api.onRoute();
  assert.deepEqual(calls.sort(), ['data/categories.json', 'data/characters.json']);
  await Promise.all([b.api.loadCollection('souvenirs'), b.api.loadCollection('souvenirs')]);
  assert.equal(calls.filter(url => url.includes('souvenirs')).length, 1);
  assert.equal(b.api.records().length, characters.length + memories.length);
  assert.equal(new Set(b.api.records().map(r => r.id)).size, characters.length + memories.length);
});

test('un lien direct vers un souvenir évite de télécharger les personnages', async () => {
  const calls = [];
  const b = browser(url => { calls.push(url); return response(url); });
  b.location.hash = '#/fiche/' + encodeURIComponent(memories[0].id);
  await b.api.onRoute();
  assert.ok(!calls.includes('data/characters.json'));
  assert.equal(b.renders[0], memories[0].id);
});

test('une requête échouée peut être relancée', async () => {
  let fail = true;
  const b = browser(url => fail && url.includes('characters') ? Promise.reject(new Error('offline')) : response(url));
  await assert.rejects(b.api.loadCollection('personnages'));
  fail = false;
  await b.api.loadCollection('personnages');
  assert.equal(b.api.records().length, characters.length);
});

test('une ancienne navigation ne remplace pas la collection demandée ensuite', async () => {
  let release;
  const b = browser(url => url.includes('characters') ? new Promise(resolve => { release = () => resolve(response(url)); }) : response(url));
  const first = b.api.onRoute();
  b.location.hash = '#/?collection=souvenirs';
  await b.api.onRoute();
  release();
  await first;
  assert.deepEqual(Array.from(b.renders), ['souvenirs']);
});


test('le souvenir Dazzled utilise l’animation corrigée sans modifier les autres illustrations', async () => {
  const b = browser(response);
  await b.api.loadCollection('souvenirs');
  const record = b.api.records().find(r => r.id === 'souvenir-Dazzled By The Distant Day');
  assert.equal(record.art, 'assets/images/dazzled-by-the-distant-day.webp');
  assert.ok(fs.existsSync(new URL('../../' + record.art, import.meta.url)));
  assert.ok(b.api.imageAttrs(record.art, 640).includes('src="assets/images/dazzled-by-the-distant-day.webp"'));
  for (const r of b.api.records().filter(r => r !== record)) {
    assert.equal(r.art, r.d.url_image || r.d.url_icône);
  }
});


test('les illustrations offrent des variantes adaptées et les icônes restent petites', () => {
  const b = browser(response);
  const source = memories[0].url_icône;
  const attrs = b.api.imageAttrs(source, 640, '400px');
  assert.ok(attrs.includes('w=320'));
  assert.ok(attrs.includes('w=960'));
  assert.ok(attrs.includes('q=65'));
  assert.ok(attrs.includes('sizes="400px"'));
  assert.ok(attrs.includes(encodeURIComponent(source)));
  const icon = b.api.imageAttrs(characters.find(record => record.clé_image === 'BlueSSRNaoyaArt1').url_icône, 80);
  assert.ok(icon.includes('w=40'));
  assert.ok(icon.includes('w=80'));
  assert.ok(!icon.includes('w=640'));
});

test('la carte du duo charge un aperçu fixe du wiki et réserve le GIF au survol', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  const records = b.api.visibleOrder();
  const duo = records.find(record => record.id === 'YellowSSRYujiMegumiArt1');
  assert.match(duo.art, /^https:\/\/static\.wikia\.nocookie\.net\/jjk-phantom-parade\/images\/[\w/]+\/YellowSSRYujiMegumiArt1\.gif\//);
  const card = b.api.cardHTML(duo, 0);
  assert.ok(card.includes(`data-card-animation="${duo.art}"`));
  assert.ok(card.includes(`src="/.netlify/images?url=${encodeURIComponent(duo.art)}&amp;w=480&amp;fm=jpg`));
  assert.ok(card.includes('loading="eager" fetchpriority="high"'));
});

test('les statistiques du duo reprennent les valeurs JJKPPDB', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  const duo = b.api.records().find(record => record.id === 'YellowSSRYujiMegumiArt1');
  assert.equal(duo.d.source_statistiques, 'JJKPPDB');
  assert.deepEqual([duo.pv, duo.tai, duo.juj, duo.eoi, duo.eom, duo.js, duo.duoGauge], [40469, 13548, 12993, 50, 100, 1558, 6]);
});

test('les deux compétences tandem ont leur section, leurs niveaux et leur entrée au sommaire', async () => {
  const browserContext = browser(response);
  await browserContext.api.loadCollection('personnages');
  const records = browserContext.api.records();
  const duo = records.find(record => record.id === 'YellowSSRYujiMegumiArt1');
  const other = records.find(record => !record.d.compétences_tandem?.length);
  const { kit, toc } = browserContext.api.ficheKit(duo, '');
  const { kit: maxKit } = browserContext.api.ficheKit(duo, 'niv=10');
  assert.match(kit, /id="tandem-title"[^>]*>Compétences tandem/);
  assert.deepEqual(Array.from(kit.matchAll(/id="(sk-\d+)" data-kind="tandem"[^>]*aria-label="([^"]+)"/g), match => match.slice(1)), [
    ['sk-4', 'Tandem 1 : Fuite des lapins'], ['sk-5', 'Tandem 2 : Éléphant maximal'],
  ]);
  assert.match(toc, /data-goto="sk-4" data-kind="tandem".*data-goto="sk-5" data-kind="tandem"/);
  for (const recharge of [4, 3]) assert.ok(kit.includes(`Recharge : ${recharge} tours`));
  assert.equal((kit.match(/Jauge du duo : \+2/g) || []).length, 2);
  for (const value of ['22,09 %', '12,17 %', '88,62 %']) assert.ok(kit.includes(value));
  for (const value of ['40 %', '20 %', '150 %', '420 %']) assert.ok(maxKit.includes(value));
  assert.doesNotMatch(maxKit, /22,09 %|88,62 %/);
  for (const number of [1, 2]) {
    assert.ok(kit.includes(`src="https://cdn.jjkppdb.com/skill_icons/YellowSSRYujiMegumiTandem${number}.png"`));
  }
  assert.doesNotMatch(browserContext.api.ficheKit(other, '').kit, /tandem-title/);
});

test('les deux compétences du duo augmentent l’intensité de l’effet des dix ombres de 10 %', () => {
  const duo = characters.find(character => character.clé_image === 'YellowSSRYujiMegumiArt1');
  assert.equal(duo.compétences.length, 2);
  for (const skill of duo.compétences) {
    for (const effect of [skill.effet, skill.effet_niv10]) {
      assert.match(effect, /augmente de 10 % l’intensité de l’effet « Augmentation des dégâts Jaune subis \(Technique des dix ombres\) »/i);
      assert.doesNotMatch(effect, /ajoute 10 points/i);
    }
  }
});

test('Domination de l’espace ouvre la nouvelle fiche Gojo avec ses visuels et ses niveaux', async () => {
  const b = browser(response);
  b.location.hash = '#/fiche/RedSSRGojoArt2';
  await b.api.onRoute();
  const gojo = b.api.records().find(record => record.id === b.renders[0]);
  assert.equal(gojo.epi, 'Domination de l’espace');
  assert.equal(gojo.el, 'Rouge');
  const card = b.api.cardHTML(gojo, 0);
  assert.ok(card.includes(b.location.hash));
  assert.match(gojo.art, /^https:\/\/static\.wikia\.nocookie\.net\/jjk-phantom-parade\/images\/[\w/]+\/RedSSRGojoArt2\.gif\//);
  assert.ok(card.includes(`data-card-animation="${gojo.art}"`));
  assert.ok(card.includes(`src="/.netlify/images?url=${encodeURIComponent(gojo.art)}&amp;w=480&amp;fm=jpg`));
  assert.ok(fs.existsSync(new URL('../../' + gojo.icon, import.meta.url)));
  assert.match(b.api.ficheKit(gojo, '').kit, /443 %/);
  assert.match(b.api.ficheKit(gojo, 'niv=10').kit, /750 %/);
});

test('la fiche du Geto rouge affiche son illustration animée et son ultime SP', async () => {
  const b = browser(response);
  b.location.hash = '#/fiche/RedSSRGetoArt1';
  await b.api.onRoute();
  const geto = b.api.records().find(record => record.id === b.renders[0]);
  assert.equal(geto.name, 'Suguru Geto');
  assert.equal(geto.el, 'Rouge');
  assert.match(b.api.cardHTML(geto, 0), /data-card-animation="[^"]*RedSSRGetoArt1\.gif/);
  assert.match(b.api.cardHTML(geto, 0), /src="\/\.netlify\/images\?[^"]*fm=jpg/);
  const baseKit = b.api.ficheKit(geto, 'niv=10').kit;
  for (const icon of ['RedSSRGetoNormalAttack1', 'RedSSRGetoS1', 'RedSSRGetoS2', 'RedSSRGetoUlt1']) {
    assert.ok(baseKit.includes(`src="https://cdn.jjkppdb.com/skill_icons/${icon}.png"`), icon);
  }
  assert.doesNotMatch(baseKit, /220 points/);
  const { kit } = b.api.ficheKit(geto, 'niv=10&version=modifiee');
  assert.match(kit, /src="https:\/\/cdn\.jjkppdb\.com\/skill_icons\/RedSSRGetoUlt1SP\.png"/);
  assert.match(kit, /Éveil SP/);
  assert.match(kit, /780 %/);
  assert.match(kit, /220 points/);
});

test('les compétences auto et coopératives partagent le même en-tête sans icône', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  for (const record of b.api.records()) {
    const { kit } = b.api.ficheKit(record, '');
    const skills = record.d;
    const expected = 2 + skills.compétences.length + (skills['compétences_tandem']?.length || 0);
    assert.equal((kit.match(/<img data-skill-icon /g) || []).length, expected, record.name);
    assert.equal((kit.match(/<img data-skill-icon src="https:\/\/cdn\.jjkppdb\.com\/skill_icons\//g) || []).length, expected, record.name);
    for (const [section] of kit.matchAll(/<section class="skill"[^>]*data-kind="(?:auto|coop)"[^>]*>[\s\S]*?<\/section>/g)) {
      assert.doesNotMatch(section, /class="skill-icon"/, record.name);
      assert.match(section, /class="skill-top"><div class="skill-heading"><div>(?:<div class="skill-type">[^<]+<\/div>)?<h3>[^<]+<\/h3>/, record.name);
    }
  }
  const naoya = b.api.records().find(record => record.id === 'BlueSSRNaoyaArt1');
  for (const number of [1, 2]) {
    assert.ok(b.api.ficheKit(naoya, '').kit.includes(`src="https://cdn.jjkppdb.com/skill_icons/BlueSSRNaoyaS${number}.png"`));
  }
});

test('les variantes modifiées affichent leur propre icône', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  const mahito = b.api.records().find(record => record.id === 'RedSSRMahitoArt1');
  for (const [version, icon] of [['', 'RedSSRMahitoS21'], ['version=modifiee', 'CRedSSRMahitoS21'], ['version=modifiee2', 'CRedSSRMahitoS21C']]) {
    const { kit } = b.api.ficheKit(mahito, version);
    assert.ok(kit.includes(`src="https://cdn.jjkppdb.com/skill_icons/${icon}.png"`), version);
  }
});

test('une icône de compétence qui échoue est retirée pour laisser le symbole de secours', () => {
  const b = browser(response);
  const image = new b.HTMLImageElement();
  image.dataset = { skillIcon: '' };
  let removed = false;
  image.remove = () => { removed = true; };
  b.listeners.error({ target: image });
  assert.ok(removed);
});

test('la première illustration est prioritaire et les cartes éloignées restent différées', async () => {
  const b = browser(response);
  await b.api.loadCollection('souvenirs');
  const records = b.api.records();
  assert.ok(b.api.cardHTML(records[0], 0).includes('loading="eager" fetchpriority="high"'));
  assert.ok(b.api.cardHTML(records[5], 5).includes('loading="lazy"'));
  const corrected = records.find(r => r.id === 'souvenir-Dazzled By The Distant Day');
  assert.ok(b.api.cardHTML(corrected, 1).includes('dazzled-by-the-distant-day-480.webp 480w'));
});

test('le mode léger charge des aperçus fixes pour les deux catalogues sans modifier les fiches', async () => {
  const b = browser(response, true);
  await Promise.all([b.api.loadCollection('personnages'), b.api.loadCollection('souvenirs')]);
  const records = b.api.records();
  const character = records.find(record => !record.memory && record.art.includes('.gif'));
  const memory = records.find(record => record.memory && record.art.includes('.gif'));
  for (const record of [character, memory]) {
    const card = b.api.cardHTML(record, 5);
    assert.match(card, /fm=jpg/);
    assert.match(card, /loading="lazy"/);
    assert.match(card, /sizes="auto, /);
    assert.ok(card.includes(encodeURIComponent(record.art)));
    assert.ok(card.includes(`data-original-src="${record.icon.replaceAll('&', '&amp;')}"`));
    assert.equal(b.api.imageAttrs(record.art, 640), `src="${record.art.replaceAll('&', '&amp;')}"`);
  }
  const corrected = records.find(record => record.id === 'souvenir-Dazzled By The Distant Day');
  assert.match(b.api.cardHTML(corrected, 0), /url=%2Fassets%2Fimages%2Fdazzled-by-the-distant-day.webp.*fm=jpg/);
});

test('le GIF ne charge qu’au survol souris et est retiré en quittant la carte', async () => {
  const pending = new Set();
  const timers = {
    setTimeout(callback) { pending.add(callback); return callback; },
    clearTimeout(callback) { pending.delete(callback); },
  };
  const flush = () => { for (const callback of pending) { pending.delete(callback); callback(); } };
  const b = browser(response, false, timers);
  const images = [];
  b.document.createElement = () => {
    const handlers = {};
    return {
      handlers,
      addEventListener(type, handler) { handlers[type] = handler; },
      remove() { images.splice(images.indexOf(this), 1); },
      removeAttribute(name) { delete this[name]; },
    };
  };
  const child = {};
  const card = {
    isConnected: true,
    dataset: { cardAnimation: 'animation.gif' },
    closest: () => card,
    contains: node => node === card || node === child,
    querySelector: () => ({ after: image => images.push(image) }),
  };
  const mouse = { pointerType: 'mouse', target: card, relatedTarget: null };
  const reduced = browser(response, true, timers);
  reduced.listeners.pointerover(mouse);
  b.listeners.pointerover({ ...mouse, pointerType: 'touch' });
  assert.equal(pending.size, 0);
  b.listeners.pointerover(mouse);
  assert.equal(pending.size, 1);
  b.listeners.pointerout(mouse);
  flush();
  assert.equal(images.length, 0);
  b.listeners.pointerover(mouse);
  flush();
  const [image] = images;
  assert.equal(image.src, 'animation.gif');
  assert.equal(image.hidden, true);
  image.handlers.load();
  assert.equal(image.hidden, false);
  b.listeners.pointerout({ ...mouse, relatedTarget: child });
  assert.equal(images.length, 1);
  b.listeners.pointerout(mouse);
  assert.equal(images.length, 0);
  assert.equal(image.src, undefined);
  b.listeners.pointerover(mouse);
  flush();
  images[0].handlers.error();
  assert.equal(images.length, 0);
  b.listeners.pointerover(mouse);
  flush();
  await b.api.onRoute();
  assert.equal(images.length, 0);
});

test('le secours retire les variantes défaillantes avant de charger l’original', () => {
  const b = browser(response);
  const image = new b.HTMLImageElement();
  image.dataset = { originalSrc: 'original.gif' };
  const removed = [];
  image.removeAttribute = name => removed.push(name);
  image.getAttribute = () => 'optimized.webp';
  b.listeners.error({ target: image });
  assert.equal(image.src, 'original.gif');
  assert.deepEqual(removed, ['srcset', 'sizes']);
  assert.equal(image.dataset.originalSrc, undefined);
});


test('tous les GIF du catalogue sont servis intacts dans chaque taille d’affichage', () => {
  const b = browser(response);
  let checked = 0;
  for (const record of [...characters, ...memories]) {
    for (const field of ['url_image', 'url_icône']) {
      const source = record[field];
      if (!/\.gif(?:[/?#]|$)/i.test(source || '')) continue;
      for (const [width, sizes] of [[640, '400px'], [80, ''], [192, '']]) {
        const attrs = b.api.imageAttrs(source, width, sizes);
        assert.ok(!attrs.includes('/.netlify/images'), record.nom);
        assert.ok(!attrs.includes('srcset='), record.nom);
        assert.ok(!attrs.includes('data-original-src='), record.nom);
        const escaped = source.replaceAll('&', '&amp;');
        assert.equal(attrs, `src="${escaped}"`, record.nom);
      }
      checked++;
    }
  }
  assert.ok(checked > 0);
});

test('les nouveaux formats animés sont également exclus de la conversion automatique', () => {
  const b = browser(response);
  for (const filename of ['Future.GIF/revision/latest?cb=1', 'Future.gif?version=2', 'Future.webp', 'Future.apng', 'Future.avif#art']) {
    const source = 'https://static.wikia.nocookie.net/jjk-phantom-parade/images/a/ab/' + filename;
    assert.equal(b.api.imageAttrs(source, 640, '400px'), `src="${source}"`);
  }
});


test('un rendu périmé est ignoré et le dernier état est appliqué sans délai', () => {
  const b = browser(response), renders = [];
  b.api.transitionContent(() => renders.push('périmé'), () => false);
  b.api.transitionContent(() => renders.push('récent'));
  assert.deepEqual(renders, ['récent']);
});

test('la réduction des animations applique le contenu immédiatement', () => {
  const b = browser(response, true), renders = [];
  b.document.getElementById('view').animate = () => { throw new Error('aucune transition attendue'); };
  b.api.transitionContent(() => renders.push('contenu'));
  assert.deepEqual(renders, ['contenu']);
});


test('un changement de vue pendant le chargement conserve la dernière demande', async () => {
  let release;
  const b = browser(url => url.includes('souvenirs')
    ? new Promise(resolve => { release = () => resolve(response(url)); }) : response(url));
  b.api.state.collection = 'souvenirs';
  b.location.hash = '#/?collection=souvenirs';
  const collection = b.api.onRoute();
  b.api.state.vue = 'tableau';
  const view = b.api.commitList(true);
  release();
  await Promise.all([collection, view]);
  assert.equal(b.api.state.collection, 'souvenirs');
  assert.equal(b.api.state.vue, 'tableau');
  assert.ok(b.location.hash.includes('vue=tableau'));
  assert.deepEqual(Array.from(b.renders), ['souvenirs']);
});


test('revenir à la collection chargée annule le changement encore en attente', async () => {
  let release;
  const b = browser(url => url.includes('souvenirs')
    ? new Promise(resolve => { release = () => resolve(response(url)); }) : response(url));
  await b.api.onRoute();
  b.api.state.collection = 'souvenirs';
  const pending = b.api.commitList(true);
  b.api.state.collection = 'personnages';
  b.api.commitList(true);
  assert.equal(b.renders.at(-1), 'personnages');
  const count = b.renders.length;
  release();
  await pending;
  assert.equal(b.api.state.collection, 'personnages');
  assert.equal(b.renders.length, count);
  assert.ok(!b.location.hash.includes('souvenirs'));
});


test('les niveaux des bonus de souvenirs restent séparés des pourcentages', () => {
  const b = browser(response);
  for (const level of ['Level 55', 'Lv 55', 'Lv. 55', 'Lvl 55', 'Lvl. 55', 'Niv 55', 'Niv. 55']) {
    for (const separator of [' ', '\n']) {
      assert.equal(b.api.bonusHTML(`21.97%${separator}(${level})`),
        '<span class="bonus-value">21,97%<small class="bonus-level">(Niv. 55)</small></span>');
    }
  }
  const sky = memories.find(r => r.titre === 'The Sky Is Connected');
  for (const value of Object.values(sky.bonus)) {
    assert.match(b.api.bonusHTML(value), /%<small class="bonus-level">\(Niv\. 55\)<\/small>/);
  }
});
