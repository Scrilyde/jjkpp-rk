#!/usr/bin/env node
// Récupère la fiche d'un personnage sur le JJK - Phantom Parade Wiki (Fandom, CC BY-SA 3.0), la traduit en français
// et l'ajoute à data/characters.json (textes anglais dans data/english.json).
//
//   node scripts/import-perso.mjs <lien du wiki> [<lien> …]   ajoute le ou les personnages au site
//   node scripts/import-perso.mjs --nouveaux                  ajoute tous les personnages du wiki absents du site
//   --essai       affiche la fiche traduite sans rien écrire
//   --remplacer   refait aussi les textes et statistiques d'une fiche déjà présente (sinon elle n'est jamais modifiée)
//
// Traduction : lignes manuelles du glossaire > règles (lib/phrases-fr.mjs) > glossaire du site > DeepL si DEEPL_API_KEY est défini (.env) > anglais.
// Les lignes et noms restés en anglais sont listés à la fin : les corriger dans data/glossaire.json
// (« lignes_manuelles », « noms_manuels »), puis relancer avec --remplacer.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, fetchWikitext, resolveTitles, fetchImageUrls, templateParams, parseCharacterLists, listCharacterPages, cleanWikitext, isBlank, CHARACTER_TEMPLATES, LIST_PAGES, WIKI } from './lib/wiki.mjs';
import { wikiKit, parseStat, parseCost, normalizeDate, blackFlash, titleFromUrl, STATS } from './lib/fiches.mjs';
import { createTranslator } from './lib/traduction.mjs';
import { createPhrases } from './lib/phrases-fr.mjs';
import { loadDotEnv, readCache, writeCache, translateKeys } from './lib/deepl.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATES = [...CHARACTER_TEMPLATES, 'Character Page (Second Adjustment)'];
const TEXTS = ['effet', 'effet_niv10', 'modifié_effet', 'modifié_effet_niv10', 'effet_renforcé'];

/* ---------------- Noms ---------------- */
const SUFFIX = { pursuit: 'poursuite', 'follow-up': 'attaque de suivi', 'follow up': 'attaque de suivi', auto: 'passif', counter: 'contre', special: 'spécial', awaken: 'éveil' };
// Noms déjà traduits sur le site (glossaire, puis fiches dont l'anglais est connu) ; « Nom (Pursuit) » et « Nom II » se déduisent de « Nom ».
export function nameBook(glossaire, fiches = [], english = {}, deepl = {}) {
  const book = new Map();
  const add = (en, fr) => { const k = en && en.trim().toLowerCase().replace(/[“”"]/g, ''); if (k && fr && !book.has(k)) book.set(k, fr); };
  for (const table of [glossaire['noms_manuels'], glossaire['noms']]) for (const [en, fr] of Object.entries(table || {})) add(en, fr);
  for (const f of fiches) for (const [where, en] of Object.entries(english[f['clé_image']] || {})) {
    if (where.endsWith('nom')) add(en, where.split('.').reduce((o, k) => o?.[k], f));
  }
  // « Curse Manipulation (Pursuit) » = « Manipulation de fléaux (poursuite) » donne aussi « Curse Manipulation »
  for (const [en, fr] of [...book]) { const a = /^(.+?) \(([^()]+)\)$/.exec(en), b = /^(.+?) \(([^()]+)\)$/.exec(fr); if (a && b && SUFFIX[a[2]] === b[2]) add(a[1], b[1]); }
  for (const [en, fr] of Object.entries(deepl)) add(en, fr);
  return function find(en) {
    const k = String(en || '').trim().toLowerCase().replace(/[“”"]/g, '');
    if (book.has(k)) return book.get(k);
    const m = /^(.+?) \(([^()]+)\)$/.exec(k), base = m && find(m[1]);
    if (base) return SUFFIX[m[2]] ? `${base} (${SUFFIX[m[2]]})` : /^\d+$/.test(m[2]) ? `${base} (${m[2]})` : null;
    const roman = /^(.+) (ii|iii|iv)$/.exec(k), first = roman && find(roman[1]);
    return first ? `${first} ${roman[2].toUpperCase()}` : null;
  };
}

/* ---------------- Kit ---------------- */
// « Augmente … ↵ (3 Turns/Inflicts 2 Stacks of this effect) » : le site écrit une ligne par cumul.
export function unstack(text) {
  return String(text || '').replace(/^(.+?)\n?\s*\(([^()\n]*?)\/?Inflicts (\d+) Stacks? of this effect\)$/gim, (_, line, rest, n) => Array(Number(n)).fill(`${line.trim()}${rest ? ` (${rest})` : ''}`).join('\n'));
}

// « To all allies: ↵ Increases Jujutsu Stat by 50% » : la cible annoncée en titre est remise sur chaque ligne du bloc,
// sinon l'effet serait attribué au personnage lui-même.
export function spreadTarget(text) {
  let who = null;
  return String(text || '').split('\n').map(line => {
    const l = line.trim(), head = /^(?:then, )?to (.+?)\s*:$/i.exec(l);
    if (!l) { who = null; return line; }
    if (head) { who = head[1]; return line; }
    const their = l.replace(/^((?:Increase|Decrease|Reduce)s?) their /i, '$1 the selected enemy\'s ');
    if (!who || their !== l || /\b(?:own|self)\b|'s? |’s? | to (?:the|all|an?|self)\b/i.test(l)) return their;
    const stat = /^((?:Increase|Decrease|Reduce|Fill|Recover)s?) (?:the )?(.+)$/i.exec(l); if (stat) return `${stat[1]} ${who}'s ${stat[2]}`;
    const given = /^((?:Grant|Inflict|Appl(?:y|ie)|Remove|Nullifie)s? .+?)( \([^()]*\))?$/i.exec(l); return given ? `${given[1]} to ${who}${given[2] || ''}` : line;
  }).join('\n');
}

// Kit anglais complété par ce que wikiKit laisse de côté : éveil SP et numéros de compétences sans nom.
export function fullKit(w) {
  const { kit, notes } = wikiKit(w);
  const value = k => (isBlank(w[k]) ? null : cleanWikitext(w[k]));
  const sp = {};
  const add = (key, effect, cost) => {
    const text = value(`${effect} 10`) ?? value(effect);
    if (!text) return;
    sp[key] = { 'effet_niv10': text };
    const c = cost && parseCost(w[cost]).value;
    if (c != null) sp[key]['coût_énergie'] = c;
  };
  add('c1', 'SP Normal Attack Effect'); add('c2', 'SP Skill 1 Effect', 'SP Energy Cost S1'); add('c3', 'SP Skill 2 Effect', 'SP Energy Cost S2'); add('ult', 'SP Ult Effect');
  let index = 0;
  for (let i = 1; i <= 6; i++) {
    const named = !isBlank(w[`Auto Skill ${i} Name`]) || !isBlank(w[`SP Auto Skill ${i} Name`]), effect = value(`SP Auto Skill ${i} Effect`);
    if (!named) { if (effect) notes.push(`SP Auto Skill ${i} sans nom sur le wiki : ignorée`); continue; }
    if (isBlank(w[`Auto Skill ${i} Name`])) kit['compétences_auto'].splice(index, 0, { 'indice': 0, 'nom': value(`SP Auto Skill ${i} Name`), 'clé_image': null, 'effet': '' });
    const skill = kit['compétences_auto'][index++];
    if (!effect) continue;
    sp[`auto${index}`] = { 'effet': effect, ...(skill['effet'] ? {} : { 'exclusif': true }) };
    if (!skill['effet']) skill['effet'] = effect;
    skill['clé_image'] ??= value(`SP Auto Skill ${i} Img`);
  }
  kit['compétences_auto'].forEach((s, i) => { s['indice'] = i + 1; });
  const blocks = [kit['attaque_normale'], ...kit['compétences'], kit['ultime'], ...kit['compétences_auto'], kit['ultime_coopérative'], ...Object.values(sp)];
  for (const b of blocks) for (const f of TEXTS) if (b[f]) b[f] = unstack(b[f]);
  // Niveau 10 absent du wiki : le texte du niveau 1 vaut mieux qu'une case vide.
  for (const b of [kit['attaque_normale'], ...kit['compétences'], kit['ultime']]) if (!b['effet_niv10'] && b['effet']) { b['effet_niv10'] = b['effet']; notes.push(`« ${b['nom']} » : pas de texte de niveau 10 sur le wiki, niveau 1 recopié`); }
  return { kit, sp, notes };
}

/* ---------------- Traduction ---------------- */
export function translateSheet(title, w, { translator, names, unit = null }) {
  const { kit, sp, notes } = fullKit(w);
  const english = {}, lines = {}, left = [], untranslated = new Set(), count = {};
  const text = (en, where) => {
    const { lines: details } = translator.translate(spreadTarget(en));
    const source = String(en || '').split('\n'), out = source.map(l => (l.trim() ? null : ''));
    for (const d of details) {
      out[d.n - 1] = d.source === 'anglais' ? source[d.n - 1] : d.fr;
      if (d.source === 'anglais') d.en = source[d.n - 1]; count[d.source] = (count[d.source] || 0) + 1; if (d.source === 'anglais') left.push({ where, en: d.en }); else lines[d.fr.trim()] ??= d.en.trim(); }
    if (en) english[where] = en;
    return en ? out.join('\n') : en;
  };
  const name = (en, where, fallback) => {
    if (!en) { notes.push(`${fallback} : pas de nom sur le wiki`); return fallback; }
    english[where] = en;
    const fr = names(en);
    if (!fr) { untranslated.add(en); translator.nameInfo(en); }
    return fr ?? en;
  };
  const block = (b, where, fallback) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, k === 'nom' ? name(v, `${where}.nom`, fallback) : TEXTS.includes(k) ? text(v, `${where}.${k}`) : v]));
  const value = (table, key) => {
    const en = cleanWikitext(w[key]); if (isBlank(en)) { notes.push(`${key} : vide sur le wiki`); return ''; }
    const fr = translator.value(table, en); if (fr == null) notes.push(`${key} = « ${en} » : valeur inconnue du glossaire, laissée en anglais`);
    return fr ?? en;
  };

  const m = /^\((.+?)\) (.+)$/.exec(title);
  const stats = {};
  for (const [k, wk] of STATS) { stats[k] = parseStat(w[wk]); if (stats[k] == null) notes.push(`${wk} : valeur absente ou illisible sur le wiki`); }
  stats['rayon_noir'] = translator.value('rayon_noir', blackFlash(w)) ?? 'N/D';
  const date = normalizeDate(w['Release Date']);
  if (!date) notes.push(`Release Date : « ${w['Release Date'] ?? ''} » illisible`);

  const fiche = {
    'titre': title, 'nom': cleanWikitext(w['Card Name']) || m?.[2] || title, 'épithète': m?.[1] ?? '',
    'rareté': cleanWikitext(w['Rarity']), 'élément': value('élément', 'Type'), 'rôle': value('rôle', 'Role'), 'spécialité': value('spécialité', 'Focus'), 'affiliation': value('affiliation', 'Affiliation'),
    'date_de_sortie': date ?? '', 'visible': true, 'limité': !isBlank(w['Limited-Yes']), 'sp': Object.keys(sp).length > 0, 'dans_le_pool': false,
    'statistiques': stats,
    'attaque_normale': block(kit['attaque_normale'], 'attaque_normale', 'Attaque normale'),
    'compétences': kit['compétences'].map((c, i) => block(c, `compétences.${i}`, `Compétence ${c['indice']}`)),
    'ultime': block(kit['ultime'], 'ultime', 'Ultime'),
    'compétences_auto': kit['compétences_auto'].map((c, i) => block(c, `compétences_auto.${i}`, `Compétence auto ${i + 1}`)),
    'ultime_coopérative': block(kit['ultime_coopérative'], 'ultime_coopérative'),
    ...(Object.keys(sp).length ? { 'éveil_sp': Object.fromEntries(Object.entries(sp).map(([k, b]) => [k, block(b, `éveil_sp.${k}`)])) } : {}),
    'étiquettes': [], 'clé_image': cleanWikitext(w['Card Art']), 'clé_icône': unit, 'url_image': '', 'url_icône': '', 'icône_jjkppdb': unit ? `${unit}.png` : '', 'page_wiki': title,
  };
  return { fiche, english, lines, left, names: [...untranslated], notes, count };
}

// Fiche du site correspondant à une page : même page, même illustration, ou renommée (même épithète, élément, rareté et date).
export function findExisting(fiches, fiche) {
  return fiches.find(f => f['page_wiki'] === fiche['page_wiki'] || titleFromUrl(f['url_wiki']) === fiche['page_wiki'])
    || fiches.find(f => fiche['clé_image'] && f['clé_image'] === fiche['clé_image'])
    || fiches.find(f => f['épithète'] === fiche['épithète'] && f['élément'] === fiche['élément'] && f['rareté'] === fiche['rareté'] && normalizeDate(f['date_de_sortie']) === fiche['date_de_sortie']) || null;
}

// Lien ou titre donné par l'utilisateur → titre de page ; seuls les liens de ce wiki sont acceptés.
export function pageTitle(arg) {
  if (!/^https?:\/\//i.test(arg)) return arg.replace(/_/g, ' ').trim();
  if (new URL(arg).host !== new URL(WIKI).host) throw new Error(`lien non pris en charge : ${arg} (seul ${WIKI} est lu)`);
  const title = titleFromUrl(arg); if (!title) throw new Error(`lien sans nom de page : ${arg}`);
  return title;
}

/* ---------------- Programme ---------------- */
const show = (r, before) => {
  const f = r.fiche, out = [];
  out.push('', `━━ ${f['titre']} ━━`, `${f['rareté']} · ${f['élément']} · ${f['rôle']} · ${f['spécialité']} · ${f['affiliation'].replace(/\n/g, ', ')} · sortie ${f['date_de_sortie']}${f['limité'] ? ' · limité' : ''}`,
    `PV ${f['statistiques'].pv} · taijutsu ${f['statistiques'].atq} · jujutsu ${f['statistiques'].jujutsu}`);
  const put = (label, b) => { if (!b) return; out.push('', `▸ ${label}${b['nom'] ? ` : ${b['nom']}` : ''}${b['coût_énergie'] != null ? ` (${b['coût_énergie']} EO)` : ''}`); for (const l of (b['effet_niv10'] || b['effet_renforcé'] || b['effet'] || '').split('\n')) out.push('  ' + l); };
  put('Attaque normale', f['attaque_normale']); f['compétences'].forEach(c => put(`Compétence ${c['indice']}`, c)); put('Ultime', f['ultime']); f['compétences_auto'].forEach(c => put('Auto', c)); put('Ultime coopérative', f['ultime_coopérative']);
  for (const [k, b] of Object.entries(f['éveil_sp'] || {})) put(`Éveil SP (${k})`, b);
  if (before) out.push('', `Déjà sur le site : « ${before['titre']} »`);
  return out.join('\n');
};

async function main(args) {
  const flag = n => args.includes(n), cacheAt = args.indexOf('--cache');
  const cacheDir = cacheAt >= 0 ? args[cacheAt + 1] : null;
  const wanted = args.filter((a, i) => !a.startsWith('--') && (cacheAt < 0 || i !== cacheAt + 1));
  if (!wanted.length && !flag('--nouveaux')) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 14).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); return; }
  const file = n => path.join(ROOT, 'data', n), read = n => JSON.parse(fs.readFileSync(file(n), 'utf8'));
  const fiches = read('characters.json'), glossaire = read('glossaire.json'), english = fs.existsSync(file('english.json')) ? read('english.json') : null;
  loadDotEnv(path.join(ROOT, '.env'));
  const cache = readCache(file('traductions-deepl.json'));
  const client = createClient({ cacheDir, log: console.log });

  console.log('Lecture du wiki…');
  const resolved = await resolveTitles(client, [...wanted.map(pageTitle), ...LIST_PAGES]);
  const titles = flag('--nouveaux') ? await listCharacterPages(client) : [];
  for (const t of wanted.map(pageTitle)) { if (resolved[t]?.exists) titles.push(resolved[t].title); else { console.error(`✗ page introuvable sur le wiki : ${t}`); process.exitCode = 1; } }
  const pages = await fetchWikitext(client, [...new Set(titles)]), lists = await fetchWikitext(client, LIST_PAGES);
  const units = new Map(parseCharacterLists(Object.fromEntries(Object.entries(lists).map(([t, p]) => [t, p.content]))).map(e => [e.title, e.unit]));

  const sheets = () => {
    const names = nameBook(glossaire, fiches, english?.fiches, cache.noms);
    const translator = createTranslator(glossaire, { deepl: cache.lignes, deeplNames: cache.noms, phrases: createPhrases(names) });
    const out = [];
    for (const [title, page] of Object.entries(pages)) {
      const w = templateParams(page.content, TEMPLATES);
      if (!w) { if (!flag('--nouveaux')) { console.error(`✗ « ${title} » n'est pas une fiche de personnage`); process.exitCode = 1; } continue; }
      const r = translateSheet(title, w, { translator, names, unit: units.get(title) || null });
      r.before = findExisting(fiches, r.fiche);
      if (flag('--nouveaux') && r.before) continue;
      out.push(r);
    }
    return { out, translator };
  };
  let { out, translator } = sheets();

  // DeepL, seulement pour ce que le glossaire et les règles n'ont pas su traduire
  const key = process.env.DEEPL_API_KEY, open = out.some(r => r.left.length || r.names.length);
  if (key && open) {
    const patterns = [...new Set(out.flatMap(r => r.left.map(l => l.en)))], only = [...translator.pending].filter(([, k]) => patterns.length && k).map(([, k]) => k);
    const opts = { apiKey: key, terms: translator.terms(), corrections: glossaire['corrections_deepl'], log: console.log };
    const l = await translateKeys(only, opts), n = await translateKeys([...new Set(out.flatMap(r => r.names))], opts);
    if (l.error || n.error) console.log(`! ${l.error || n.error}`);
    Object.assign(cache.lignes, l.translations); Object.assign(cache.noms, n.translations);
    if (!flag('--essai')) writeCache(file('traductions-deepl.json'), cache);
    ({ out } = sheets());
  }

  // Illustration (GIF ou image) et icône : liens du wiki, chargés par le navigateur
  const EXT = ['gif', 'png', 'jpg', 'jpeg', 'webp'], wantedImages = out.flatMap(r => [r.fiche['clé_image'], r.fiche['clé_icône']]).filter(Boolean).flatMap(n => EXT.map(e => `${n}.${e}`));
  const urls = wantedImages.length ? await fetchImageUrls(client, wantedImages) : {}, link = n => urls[EXT.map(e => `${n}.${e}`).find(f => urls[f])] || '';
  let added = 0, replaced = 0;
  // du plus ancien au plus récent : le dernier inséré se retrouve en tête du fichier
  const day = f => f['date_de_sortie'].split('-').reverse().join('');
  out.sort((x, y) => day(x.fiche).localeCompare(day(y.fiche)));
  for (const r of out) {
    const f = r.fiche; f['url_image'] = link(f['clé_image']); f['url_icône'] = link(f['clé_icône']);
    if (!f['clé_image'] || !f['url_image']) r.notes.push('illustration introuvable sur le wiki');
    if (!f['url_icône']) r.notes.push('icône introuvable sur le wiki');
    if (flag('--essai') || !r.before) console.log(show(r, r.before));
    const total = Object.values(r.count).reduce((a, b) => a + b, 0);
    console.log(`\n${f['titre']} : ${total - r.left.length} lignes traduites sur ${total}`);
    if (r.left.length) console.log('  Restées en anglais :\n' + [...new Set(r.left.map(l => l.en))].map(l => `    - ${l}`).join('\n'));
    if (r.names.length) console.log('  Noms sans traduction :\n' + r.names.map(l => `    - ${l}`).join('\n'));
    if (r.notes.length) console.log('  À vérifier :\n' + [...new Set(r.notes)].map(l => `    - ${l}`).join('\n'));
    if (flag('--essai')) continue;
    if (r.before && !flag('--remplacer')) { console.log(`  → déjà sur le site (« ${r.before['titre']} »), rien changé. --remplacer pour refaire ses textes, --essai pour voir la traduction.`); continue; }
    if (r.before) {
      // identité, liens, notes personnelles et champs absents du wiki (taux de CRIT, analyse…) : conservés
      for (const [k, v] of Object.entries(f['statistiques'])) if (v == null) delete f['statistiques'][k];
      // éveil SP autrefois rangé dans les champs « modifié_ » : remplacé par « éveil_sp », sinon il s'afficherait deux fois
      if (f['éveil_sp'] && r.before['libellé_version_modifiée'] === 'Éveil SP') {
        delete r.before['libellé_version_modifiée'];
        for (const b of [r.before['attaque_normale'], ...(r.before['compétences'] || []), r.before['ultime']]) for (const k of Object.keys(b || {})) if (k.startsWith('modifié_')) delete b[k];
      }
      for (const k of ['statistiques', 'attaque_normale', 'ultime', 'ultime_coopérative', 'éveil_sp']) if (f[k]) r.before[k] = { ...r.before[k], ...f[k] };
      r.before['compétences'] = f['compétences'].map((c, i) => ({ ...r.before['compétences']?.[i], ...c }));
      r.before['compétences_auto'] = f['compétences_auto']; if (f['sp']) r.before['sp'] = true;
      replaced++;
    } else { fiches.unshift(f); added++; }
    if (english) { english.fiches[(r.before || f)['clé_image']] = r.english; for (const [fr, en] of Object.entries(r.lines)) english.lignes[fr] ??= en; }
  }
  if (!out.length && !process.exitCode) console.log('Aucun nouveau personnage : le site a déjà tous ceux du wiki.');
  if (added + replaced) {
    fs.writeFileSync(file('characters.json'), JSON.stringify(fiches, null, 2) + '\n');
    if (english) fs.writeFileSync(file('english.json'), JSON.stringify(english, null, 1) + '\n');
    console.log(`\n✓ ${added} fiche(s) ajoutée(s), ${replaced} refaite(s) dans data/characters.json.`);
  } else if (flag('--essai')) console.log('\nEssai : rien n\'a été écrit.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(error => { console.error(`Échec : ${error.message}`); process.exitCode = 1; });
