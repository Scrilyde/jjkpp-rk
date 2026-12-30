import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../../assets/app.js', import.meta.url), 'utf8');
const characters = JSON.parse(fs.readFileSync(new URL('../../data/characters.json', import.meta.url)));
const memories = JSON.parse(fs.readFileSync(new URL('../../data/souvenirs.json', import.meta.url)));

function browser(fetch, stillCards = false, timers = { setTimeout, clearTimeout }, desktop = false) {
  const results = { innerHTML: '' };
  const view = { setAttribute() {}, removeAttribute() {}, innerHTML: '', dataset: { collection: 'personnages' }, querySelectorAll: () => [], querySelector: selector => selector === '.results-body' ? results : null };
  const location = { hash: '#/' };
  const listeners = {};
  const context = vm.createContext({
    listeners, results, HTMLImageElement: class {},
    fetch, URLSearchParams, ...timers,
    location, history: { replaceState(_state, _title, hash) { location.hash = hash; } },
    document: {
      title: 'Test', body: {}, fonts: null,
      getElementById: () => view, querySelectorAll: () => [], querySelector: () => null,
      documentElement: { getAttribute: () => 'dark' }, addEventListener(type, handler) { listeners[type] = handler; },
    },
    window: { matchMedia: query => ({ matches: desktop && query === '(min-width: 960px)' || stillCards && query.includes('prefers-reduced-motion'), addEventListener() {} }), addEventListener() {}, scrollTo() {} },
    MutationObserver: class { observe() {} },
    requestAnimationFrame: fn => fn(),
  });
  vm.runInContext(source.replace('  onRoute();\n})();', `
    globalThis.renders = [];
    renderList = () => renders.push(state.collection);
    updateList = () => renders.push(state.collection);
    renderFiche = route => renders.push(route.id);
    globalThis.api = { loadCollection, onRoute, records: () => DATA, visibleOrder, listPage, imageAttrs, cardHTML, tableHTML, renderMemory, ficheKit, ficheIconAttrs, transitionContent, state, commitList, bonusHTML };
  })();`), context);
  return context;
}
const response = url => Promise.resolve({ ok: true, json: async () => url.includes('categories') ? { catégories: {} } : url.includes('souvenirs') ? memories : characters });

test('les personnages affichent leur épithète anglaise dans le catalogue', async () => {
  const browserContext = browser(response);
  await browserContext.api.loadCollection('personnages');
  const records = browserContext.api.records();
  const gakuganji = records.find(record => record.id === 'RedSSRGakuganjiArt1');
  assert.equal(gakuganji.epi, 'Crafty Rock');
  assert.equal(gakuganji.d.titre, '(Crafty Rock) Yoshinobu Gakuganji');
  assert.match(browserContext.api.cardHTML(gakuganji), /\(Crafty Rock\)/);
  assert.equal(records.find(record => record.id === 'GreenSSRMiwaArt1').epi, 'Sprinting');
  const geto = records.find(record => record.id === 'RedSSRGetoArt1');
  assert.equal(geto.epi, 'The Worst Curse User');
  assert.equal(geto.d.titre, '(The Worst Curse User) Suguru Geto');
  assert.match(browserContext.api.cardHTML(geto), /<div class="epi">\(The Worst Curse User\)<\/div>/);
  assert.match(browserContext.api.tableHTML([geto]), /<div class="epi">\(The Worst Curse User\)<\/div>/);
  const teenNanami = records.find(record => record.epi === 'Promising New Student');
  assert.equal(teenNanami.d.titre, '(Promising New Student) Kento Nanami (Teen)');
});

test('les cartes et le tableau affichent les titres originaux des souvenirs', async () => {
  const context = browser(url => url.includes('souvenirs')
    ? Promise.resolve({ ok: true, json: async () => [{ ...memories[0], nom: 'Réunion de famille' }] })
    : response(url));
  context.location.hash = '#/?collection=souvenirs';
  await context.api.onRoute();
  const records = context.api.visibleOrder();
  assert.equal(records[0].name, 'Family Gathering');
  for (const html of [context.api.cardHTML(records[0]), context.api.tableHTML(records)]) {
    assert.match(html, />Family Gathering</);
    assert.doesNotMatch(html, /Réunion de famille/);
  }
});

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

test('les tableaux affichent les vignettes et se replient sur un aperçu local si le chargement échoue', async () => {
  const context = browser(response);
  for (const collection of ['personnages', 'souvenirs']) {
    context.location.hash = `#/?collection=${collection}&vue=tableau`;
    await context.api.onRoute();
    const records = context.api.visibleOrder();
    const html = context.api.tableHTML(records);
    const images = Array.from(html.matchAll(/<img class="icon" referrerpolicy="no-referrer" src="([^"]+)" data-original-src="([^"]+)"/g));
    assert.equal(images.length, records.length, collection);
    assert.ok(records.length > 0, collection);
    for (const [index, [, source, fallback]] of images.entries()) {
      const record = records[index];
      const expected = record.memory ? record.icon : `https://cdn.jjkppdb.com/character_icons/${record.d['icône_jjkppdb']}`;
      assert.equal(source, expected.replaceAll('&', '&amp;'), record.id);
      assert.ok(fs.existsSync(new URL(`../../${fallback}`, import.meta.url)), record.id);

      const image = new context.HTMLImageElement();
      image.dataset = { originalSrc: fallback };
      image.getAttribute = () => source;
      image.removeAttribute = () => {};
      context.listeners.error({ target: image });
      assert.equal(image.src, fallback, record.id);
      assert.equal(image.dataset.originalSrc, undefined, record.id);
    }
  }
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

test('les souvenirs mobiles affichent au plus 24 résultats par page sans perdre de fiches', async () => {
  const b = browser(response);
  const base = '#/?collection=souvenirs';
  b.location.hash = `${base}&page=2`;
  await b.api.onRoute();
  const ordered = b.api.visibleOrder();
  const getPage = () => b.api.listPage(ordered);
  assert.equal(getPage().page, 2);
  assert.equal(getPage().records[0], ordered[24]);
  const shown = [];
  for (let page = 1; page <= getPage().total; page++) {
    b.api.commitList(false, page);
    const batch = getPage().records;
    assert.ok(batch.length <= 24);
    shown.push(...batch);
  }
  assert.deepEqual(shown, Array.from(ordered));
  b.api.state.q = 'famille';
  b.api.commitList();
  assert.equal(b.api.state.page, 1);
  assert.ok(!b.location.hash.includes('page='));

  const desktop = browser(response, false, undefined, true);
  desktop.location.hash = base;
  await desktop.api.onRoute();
  assert.equal(desktop.api.listPage(desktop.api.visibleOrder()).records.length, memories.length);
});

test('une requête échouée peut être relancée', async () => {
  let fail = true;
  const b = browser(url => fail && url.includes('characters') ? Promise.reject(new Error('offline')) : response(url));
  await assert.rejects(b.api.loadCollection('personnages'));
  fail = false;
  await b.api.loadCollection('personnages');
  assert.equal(b.api.records().length, characters.length);
});

test('le chargement et la relance des souvenirs conservent les commandes de la liste', async () => {
  let fail;
  const b = browser(url => url.includes('souvenirs') && !fail
    ? new Promise((resolve, reject) => { fail = reject; }) : response(url));
  await b.api.onRoute();
  const view = b.document.getElementById('view');
  view.innerHTML = '<div>Commandes de la liste</div>';
  b.api.state.collection = 'souvenirs';
  const pending = b.api.commitList();
  assert.match(b.results.innerHTML, /Chargement des souvenirs/);
  fail(new Error('offline'));
  await pending;
  assert.match(b.results.innerHTML, /Impossible de charger les souvenirs.*data-retry/);
  assert.equal(view.innerHTML, '<div>Commandes de la liste</div>');
  await b.listeners.click({ target: { closest: selector => selector === '[data-retry]' } });
  assert.deepEqual(Array.from(b.renders), ['personnages', 'souvenirs']);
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
  assert.ok(card.includes('src="assets/images/stills/YellowSSRYujiMegumiArt1.webp"'));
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
  for (const value of ['22,09 %', '12,17 %', '88,62 %']) assert.ok(kit.includes(value));
  for (const value of ['40 %', '20 %', '150 %', '420 %']) assert.ok(maxKit.includes(value));
  assert.doesNotMatch(maxKit, /22,09 %|88,62 %/);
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
      assert.match(effect, /augmente de 10 % l’intensité de l’effet « Augmentation des dégâts Jaune subis \(Technique des dix ombres\) »/i);
      assert.doesNotMatch(effect, /ajoute 10 points/i);
    }
  }
});

test('le kit du duo affiche ses bonus, son ultime et sa consommation de jauge', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  const duo = b.api.records().find(record => record.id === 'YellowSSRYujiMegumiArt1');
  for (const query of ['', 'niv=10']) {
    const kit = b.api.ficheKit(duo, query).kit.replace(/<[^>]+>/g, '');
    assert.match(kit, /50\s% les dégâts de BREAK du duo/);
    assert.match(kit, /dernier coup de taijutsu/);
    assert.match(kit, /Vide la jauge du duo/);
    assert.match(kit, /20\s% le taijutsu et le jujutsu du duo.*jusqu’à 50\s% à 6 tours/s);
    assert.match(kit, /256\s%.*30\s% le taux de CRIT.*384\s%.*40\s% le taux de CRIT/s);
    assert.doesNotMatch(kit, /110 points de jauge d['’]ultime/);
  }
});

test('les fiches de Naoya et Kusakabe conservent leurs cibles et effets distincts', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  const naoya = b.api.records().find(record => record.id === 'BlueSSRNaoyaArt1');
  const kusakabe = b.api.records().find(record => record.id === 'RedSSRKusakabeArt1');
  for (const query of ['', 'niv=10']) {
    const naoyaKit = b.api.ficheKit(naoya, query).kit.replace(/<[^>]+>/g, '');
    assert.match(naoyaKit, /dégâts de BREAK/);
    assert.match(naoyaKit, /Charges de « Sorcellerie de projection » : \+3 \(jusqu’à 24\)/);
    assert.doesNotMatch(naoyaKit, /ou aux ennemis ciblés/);
    const kusakabeKit = b.api.ficheKit(kusakabe, query).kit.replace(/<[^>]+>/g, '');
    assert.match(kusakabeKit, /Provoque tous les ennemis pendant 1 tour/);
    assert.match(kusakabeKit, /résistance aux CRIT \(Kusakabe\).*\(non cumulable\)/);
    assert.match(kusakabeKit, /192\s%.*30\s% le taijutsu.*320\s%.*40\s% le taijutsu/s);
    assert.doesNotMatch(kusakabeKit, /ou aux ennemis ciblés/);
  }
});

test('Dominion of Space ouvre la nouvelle fiche Gojo avec ses visuels et ses niveaux', async () => {
  const b = browser(response);
  b.location.hash = '#/fiche/RedSSRGojoArt2';
  await b.api.onRoute();
  const gojo = b.api.records().find(record => record.id === b.renders[0]);
  assert.equal(gojo.epi, 'Dominion of Space');
  assert.equal(gojo.el, 'Rouge');
  const card = b.api.cardHTML(gojo, 0);
  assert.ok(card.includes(b.location.hash));
  assert.match(gojo.art, /^https:\/\/static\.wikia\.nocookie\.net\/jjk-phantom-parade\/images\/[\w/]+\/RedSSRGojoArt2\.gif\//);
  assert.ok(card.includes(`data-card-animation="${gojo.art}"`));
  assert.ok(card.includes('src="assets/images/stills/RedSSRGojoArt2.webp"'));
  assert.match(b.api.ficheIconAttrs(gojo), /^src="https:\/\/cdn\.jjkppdb\.com\/character_icons\/RedSSRGojoIcon2\.png"/);
  assert.match(b.api.ficheKit(gojo, '').kit, /443\s%/);
  const { kit: base } = b.api.ficheKit(gojo, 'niv=10');
  assert.match(base, /750\s%/);
  assert.match(base, /L’ennemi ciblé subit .*dégâts de BREAK supplémentaires/);
  assert.match(base, /ne peut être ni renforcé ni affaibli/);
  assert.match(base, /ressource non précisée dans le texte source/);
  assert.match(base, /1 750\s%.*125\s%/s);
  assert.match(base, /Retrait stratégique \(Éveil SP\)/);
  assert.match(base, /À partir de l’éveil 1, quand Gojo quitte le champ de bataille/);
  assert.doesNotMatch(base, /220 points/);
  const { kit: awakened } = b.api.ficheKit(gojo, 'niv=10&version=modifiee');
  assert.match(awakened, /data-t="Éveil SP"/);
  assert.match(awakened, /RedSSRGojoUlt2SP\.png/);
  assert.match(awakened, /À partir de l’éveil 2.*220 points/);
  const { kit: defaultAwakened } = b.api.ficheKit(gojo, 'version=sp');
  assert.match(defaultAwakened, /data-lvl="1" aria-pressed="true"/);
  assert.match(defaultAwakened, /class="sort-hint">Niveau 10<\/p>/);
  assert.match(defaultAwakened, /1 750\s%.*125\s%.*220 points/s);
});

test('la carte du Geto rouge anime son illustration au survol et sa fiche affiche son ultime SP', async () => {
  const b = browser(response);
  b.location.hash = '#/fiche/RedSSRGetoArt1';
  await b.api.onRoute();
  const geto = b.api.records().find(record => record.id === b.renders[0]);
  assert.equal(geto.name, 'Suguru Geto');
  assert.equal(geto.el, 'Rouge');
  assert.match(geto.search, /the worst curse user/);
  assert.match(b.api.cardHTML(geto, 0), /data-card-animation="[^"]*RedSSRGetoArt1\.gif/);
  assert.ok(b.api.cardHTML(geto, 0).includes('src="assets/images/stills/RedSSRGetoArt1.webp"'));
  const baseKit = b.api.ficheKit(geto, 'niv=10').kit;
  for (const icon of ['RedSSRGetoNormalAttack1', 'RedSSRGetoS1', 'RedSSRGetoS2', 'RedSSRGetoUlt1']) {
    assert.ok(baseKit.includes(`src="https://cdn.jjkppdb.com/skill_icons/${icon}.png"`), icon);
  }
  assert.doesNotMatch(baseKit, /220 points/);
  for (const query of ['', 'niv=10', 'version=modifiee', 'niv=10&version=modifiee']) {
    const { kit: renderedKit } = b.api.ficheKit(geto, query);
    const levelTen = query.includes('niv=10');
    const awakened = query.includes('version=modifiee');
    assert.equal((renderedKit.match(/à 60 points d’énergie occulte/g) || []).length, 3);
    assert.match(renderedKit, /à 80 points d’énergie occulte/);
    assert.match(renderedKit, /résistance aux CRIT/);
    assert.match(renderedKit, /data-t="Éveil SP"/);
    assert.doesNotMatch(renderedKit, /data-t="[^"]*Tamamo-no-Mae/);
    const kitText = renderedKit.replace(/<[^>]+>/g, '');
    for (const [levelOne, levelTenValue] of [[/29,1\s%/, /16\s%/], [/31,2\s%/, /75\s%/], [/47,6\s% du taijutsu et 120\s% du jujutsu/, /120\s% du taijutsu et 120\s% du jujutsu/]]) {
      assert.match(kitText, levelTen ? levelTenValue : levelOne, query);
      assert.doesNotMatch(kitText, levelTen ? levelOne : levelTenValue, query);
    }
    assert.match(renderedKit, levelTen || awakened ? /600\s%.*780\s%/s : /232,2\s%/, query);
    if (awakened) {
      assert.match(renderedKit, /class="sort-hint">Niveau 10<\/p>/);
      assert.match(renderedKit, /220 points/);
    } else {
      assert.doesNotMatch(renderedKit, /class="sort-hint">Niveau 10<\/p>|220 points/);
    }
    assert.doesNotMatch(renderedKit, /en-badge|110 points/);
  }
  const { kit } = b.api.ficheKit(geto, 'niv=10&version=modifiee');
  assert.match(kit, /src="https:\/\/cdn\.jjkppdb\.com\/skill_icons\/RedSSRGetoUlt1SP\.png"/);
  assert.match(kit, /éveil SP/i);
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

test('les 26 fiches éligibles et elles seules proposent un éveil SP', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  const records = b.api.records();
  assert.equal(records.length, 115);
  assert.equal(records.filter(record => record.d.sp).length, 26);
  for (const record of records) {
    const { kit } = b.api.ficheKit(record, 'version=sp&niv=10');
    if (record.d.sp) {
      assert.match(kit, /data-ver="(?:sp|v1)" aria-pressed="true"><span class="lab" data-t="Éveil SP"/, record.id);
      assert.match(kit, /class="modbadge on">Version Éveil SP/, record.id);
    } else {
      assert.doesNotMatch(kit, /data-t="Éveil SP"/, record.id);
    }
  }
});

test('les compétences SP distinguent le niveau, le coût et les conditions de déblocage', async () => {
  const b = browser(response);
  await b.api.loadCollection('personnages');
  const byId = id => b.api.records().find(record => record.id === id);
  const gojo = byId('YellowSSRGojoArt2');
  const base = b.api.ficheKit(gojo, 'niv=10');
  assert.doesNotMatch(base.toc, /Cours extrascolaire/);
  const firstLevel = b.api.ficheKit(gojo, 'version=sp');
  assert.match(firstLevel.kit, /data-lvl="1" aria-pressed="true"/);
  assert.match(firstLevel.kit, /class="sort-hint">Niveau 10<\/p>/);
  assert.match(firstLevel.kit, /Leur fait récupérer 5 d’énergie occulte/);
  const maxLevel = b.api.ficheKit(gojo, 'version=sp&niv=10');
  assert.match(maxLevel.kit, /Déblocage : Éveil 1/);
  assert.match(maxLevel.kit, /Déblocage : Éveil 3/);
  assert.match(maxLevel.kit, /Leur fait récupérer 5 d’énergie occulte/);
  assert.match(maxLevel.toc, /Cours extrascolaire/);
  const hanami = b.api.ficheKit(byId('RedHanamiSSRArt1'), 'version=sp&niv=10');
  assert.match(hanami.toc, /Racines perforantes<\/span><span class="tc">20 EO/);
  assert.match(hanami.kit, /3,75 %<\/b> les dégâts de type rouge/);
  const miwa = b.api.ficheKit(byId('GreenSSRMiwaArt1'), 'version=sp&niv=10');
  assert.match(miwa.kit, /data-ver="v1" aria-pressed="false"/);
  assert.match(miwa.kit, /data-ver="sp" aria-pressed="true"/);
});

test('le niveau 1 documenté reste prioritaire pour une compétence SP', () => {
  const b = browser(response);
  const record = { d: {
    attaque_normale: { effet_niv10: 'Attaque de base niveau dix' },
    éveil_sp: {
      ult: { effet: 'Ultime SP niveau un', effet_niv10: 'Ultime SP niveau dix' },
      auto1: { effet_niv10: 'Passif SP sans niveau', exclusif: true },
    },
  } };
  const { kit } = b.api.ficheKit(record, 'version=sp');
  assert.match(kit, /Ultime SP niveau un/);
  assert.match(kit, /Passif SP sans niveau/);
  assert.match(kit, /Donnée niv\. 1 absente de la source/);
  assert.doesNotMatch(kit, /Ultime SP niveau dix|Attaque de base niveau dix|class="sort-hint">Niveau 10<\/p>/);
  assert.match(b.api.ficheKit(record, 'version=sp&niv=10').kit, /Ultime SP niveau dix/);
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
});

test('chaque carte charge un fichier WebP statique local et réserve l’animation au survol', async () => {
  const b = browser(response);
  await Promise.all([b.api.loadCollection('personnages'), b.api.loadCollection('souvenirs')]);
  const records = b.api.records();
  assert.equal(records.length, characters.length + memories.length);
  const paths = new Set();
  for (const record of records) {
    const card = b.api.cardHTML(record, 5);
    const art = record.art.replaceAll('&', '&amp;');
    assert.ok(card.includes(`data-card-animation="${art}"`), record.id);
    const sources = Array.from(card.matchAll(/\ssrc="([^"]+)"/g), match => match[1]);
    assert.equal(sources.length, 1, record.id);
    const [path] = sources;
    assert.match(path, /^assets\/images\/stills\/[a-z0-9_-]+\.webp$/i, record.id);
    assert.ok(!paths.has(path.toLowerCase()), record.id);
    paths.add(path.toLowerCase());
    const bytes = fs.readFileSync(new URL(`../../${path}`, import.meta.url));
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', record.id);
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', record.id);
    for (let offset = 12; offset < bytes.length; ) {
      const chunk = bytes.toString('ascii', offset, offset + 4);
      const size = bytes.readUInt32LE(offset + 4);
      assert.notEqual(chunk, 'ANIM', record.id);
      assert.notEqual(chunk, 'ANMF', record.id);
      if (chunk === 'VP8X') assert.equal(bytes[offset + 8] & 2, 0, record.id);
      offset += 8 + size + (size % 2);
    }
  }
});

test('les fiches des souvenirs réservent le GIF et le WebP animé au survol de l’illustration', async () => {
  const b = browser(response);
  await b.api.loadCollection('souvenirs');
  const records = b.api.records();
  const memory = records.find(record => record.art.includes('.gif'));
  const corrected = records.find(record => record.id === 'souvenir-Dazzled By The Distant Day');
  const view = b.document.getElementById('view');
  view.querySelector = () => ({ focus() {} });
  for (const record of [memory, corrected]) {
    b.api.renderMemory(record);
    assert.ok(view.innerHTML.includes(`class="memory-art-preview" data-card-animation="${record.art.replaceAll('&', '&amp;')}"`));
    const [, path] = /\ssrc="([^"]+)"/.exec(b.api.cardHTML(record, 0));
    assert.deepEqual(Array.from(view.innerHTML.matchAll(/\ssrc="([^"]+)"/g), match => match[1]), [path]);
    assert.ok(view.innerHTML.includes(`data-original-src="${record.icon.replaceAll('&', '&amp;')}"`));
  }
});

test('les fiches des sept souvenirs conservent le titre anglais et les effets en français', async () => {
  const b = browser(response);
  await b.api.loadCollection('souvenirs');
  const view = b.document.getElementById('view');
  view.querySelector = () => ({ focus() {} });
  const names = {
    'Family Gathering': 'Réunion de famille',
    'Cooling Down While Gazing Up at the Sky': 'Se rafraîchir en levant les yeux vers le ciel',
    'Illusory Alliance Battle - Shibuya Incident': 'Bataille d’alliances illusoires – Incident de Shibuya',
    'Intertwining Illusions': 'Illusions entremêlées',
    'Hungry Trio': 'Le trio affamé',
    'Twilight Sprint': 'Sprint au crépuscule',
    'Those Who Swim Through the Vortex of Chaos': 'Ceux qui nagent dans le tourbillon du chaos',
  };
  for (const [original, french] of Object.entries(names)) {
    const record = b.api.records().find(record => record.id === `souvenir-${original}`);
    assert.equal(record.d.nom, original);
    assert.equal(record.name, original);
    b.api.renderMemory(record);
    assert.ok(view.innerHTML.includes(`<h1 tabindex="-1">${original}</h1>`), original);
    assert.ok(!view.innerHTML.includes(french), original);
    assert.equal(b.document.title, `${original} · Souvenir · JJKPP [RK]`);
    assert.doesNotMatch(view.innerHTML, /en-badge|\b(?:LB[13]|Level 80)\b|\bCD:/, original);
    if (record.d.effets.some(effect => /Critical Hit/i.test(effect.effet_en))) assert.match(view.innerHTML, /\bCRIT\b/, original);
    const numbersPerLine = text => text.replaceAll('première année', '1re année').split('\n')
      .map(line => (line.match(/\d+(?:[.,]\d+)?/g) || []).map(value => Number(value.replace(',', '.'))));
    for (const effect of record.d.effets) {
      assert.deepEqual(numbersPerLine(effect.effet), numbersPerLine(effect.effet_en), `${original} : ${effect.nom}`);
    }
  }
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
  const still = { className: 'card-art', after: image => images.push(image) };
  const card = {
    isConnected: true,
    dataset: { cardAnimation: 'animation.gif' },
    closest: () => card,
    contains: node => node === card || node === child,
    querySelector: () => still,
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
  assert.equal(image.className, 'card-art');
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
  still.className = 'memory-art';
  b.listeners.pointerover(mouse);
  flush();
  assert.equal(images[0].className, 'memory-art');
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

test('Guardian of Smiles affiche la fiche de Yuta et son portrait dans le catalogue', async () => {
  const b = browser(response);
  b.location.hash = '#/fiche/GreenYutaSSRArt1';
  await b.api.onRoute();
  const yuta = b.api.records().find(record => record.id === b.renders[0]);
  assert.equal(yuta.epi, 'Guardian of Smiles');
  assert.equal(yuta.el, 'Vert');
  const card = b.api.cardHTML(yuta, 0);
  assert.ok(card.includes(b.location.hash));
  assert.ok(card.includes('src="assets/images/stills/GreenYutaSSRArt1.webp"'));
  assert.ok(card.includes('data-card-animation="assets/images/GreenSSRYutaArt1.webp"'));
  assert.ok(fs.existsSync(new URL('../../assets/images/stills/GreenYutaSSRArt1.webp', import.meta.url)));
  const { kit } = b.api.ficheKit(yuta, '');
  for (const suffix of ['NormalAttack1', 'S11', 'S21', 'Ult1']) {
    const path = `assets/images/skills/GreenSSRYuta${suffix}.png`;
    assert.ok(kit.includes(`src="${path}"`));
    assert.ok(fs.existsSync(new URL(`../../${path}`, import.meta.url)));
  }
  assert.match(kit, /462,1\s%/);
  assert.match(b.api.ficheKit(yuta, 'niv=10').kit, /800\s%/);
});
