import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { corrector } from '../lib/deepl.mjs';
import { buildMemory, parseMemoryList } from '../lib/souvenirs.mjs';
import { createTranslator } from '../lib/traduction.mjs';

const content = '{{Memory Page (Adjustment)|Memory Name=Pride|Rarity=SSR|Card Art=PrideArt|Release Date=1-2-2026|Stat 1=13.30%<br>(Level 55)|Stat 2=0%|Stat 3=39.90%|Effect 1=Old effect|CD 1=5|Effect 1 Lvl2=Stronger|CD 1.2=6|Effect 2=Passive|CD 2=/|Post-Adjust Effect 1=New effect|Post-CD 1=4|Post-Adjust Effect 2=Unchanged}}';
const translator = { translate: text => ({ text: 'FR: ' + text }) };

test('la liste déduplique les liens et conserve les noms de fichiers exacts', () => {
  assert.deepEqual(parseMemoryList('[[File:Pride.png|100px|link=Pride]] [[File:Other.jpg|link=Other_Memory|thumb]] [[File:Pride.png|link=Pride]] [[File:Ignore.png|thumb]]'), [
    { title: 'Pride', icon: 'Pride.png' }, { title: 'Other Memory', icon: 'Other.jpg' },
  ]);
});

test('bonus, effets ajustés, recharge et déblocages suivent le schéma du site', () => {
  const m = buildMemory({ title: 'Pride', content, icon: 'Pride.png', images: { PrideArt: 'art.gif', 'Pride.png': 'icon.png' } }, translator);
  assert.equal(m.bonus.pv, '13.30%\n(Level 55)');
  assert.equal(m.date_de_sortie, '01-02-2026');
  assert.equal(m.effets.length, 4);
  assert.equal(m.effets[1].déblocage, 'Débloqué à LB3');
  assert.equal(m.effets[2].recharge, null);
  assert.equal(m.effets[3].recharge, '4');
  assert.equal(m.effets[3].effet, 'FR: New effect');
  assert.equal(m.url_image, 'art.gif');
});

test('le titre original remplace le nom traduit sans affecter les effets ni les URL', () => {
  const previous = { id: 'stable-id', nom: 'Fierté', url_image: 'old.gif', url_icône: 'old.png', effets: [
    { nom: 'Effet actif', effet_en: 'Old effect', effet: 'Traduction manuelle' },
    { nom: 'Effet actif renforcé', déblocage: 'Débloqué après 3 dépassements de limite' },
  ] };
  const m = buildMemory({ title: 'Renamed Pride', content, previous }, translator);
  assert.equal(m.id, 'stable-id');
  assert.equal(m.titre, 'Pride');
  assert.equal(m.nom, 'Pride');
  assert.equal(m.effets[0].effet, 'Traduction manuelle');
  assert.equal(m.effets[1].effet, 'FR: Stronger');
  assert.equal(m.effets[1].déblocage, 'Débloqué après 3 dépassements de limite');
  assert.equal(m.url_image, 'old.gif');
  assert.equal(m.url_icône, 'old.png');
});

test('le titre anglais du catalogue prime sur le nom de la page wiki', () => {
  const memory = buildMemory({ title: 'Renamed Pride', content, previous: { titre: 'Proud Heart', nom: 'Fierté' } }, translator);
  assert.equal(memory.titre, 'Proud Heart');
  assert.equal(memory.nom, 'Proud Heart');
  assert.equal(memory.page_wiki, 'Renamed Pride');
});

test('les fiches incomplètes ou hors SSR interrompent la synchronisation', () => {
  for (const text of ['', content.replace('Rarity=SSR', 'Rarity=SR'), content.replace('Stat 2=0%', 'Stat 2=???')]) {
    assert.throws(() => buildMemory({ title: 'Pride', content: text }, translator), /incomplète/);
  }
});

test('les valeurs N/A et les pourcentages pleine chasse du wiki sont acceptés', () => {
  const m = buildMemory({ title: 'Pride', content: content.replace('Stat 2=0%', 'Stat 2=N/A').replace('Stat 3=39.90%', 'Stat 3=39.90％') }, translator);
  assert.equal(m.bonus.tai, 'N/A');
  assert.equal(m.bonus.juj, '39.90%');
});

test('sans composition, seules les traductions de la ligne exacte remplacent le texte source', () => {
  const en = 'Increases own Taijutsu by 33.5% (2 Turns)';
  const key = 'Increases own Taijutsu by {0}% ({1} Turns)';
  const glossaire = { fragments: {
    vocabulaire: { STAT: ['Taijutsu'] },
    valeurs: { STAT: { taijutsu: 'taijutsu' } },
    cadres: { 'Increases own {STAT#1} by {0}% ({1} Turns)': {
      fiches: 2, valeurs_vues: { 'STAT#1': ['taijutsu'] }, fr: 'Augmente son {STAT#1} de {0} % ({1} tours)',
    } },
  } };
  assert.equal(createTranslator(glossaire).translate(en).lines[0].source, 'composée');
  const strict = createTranslator(glossaire, { composeFragments: false });
  assert.equal(strict.text(en), en);
  assert.deepEqual([...strict.pending.values()], [key]);
  const cached = createTranslator(glossaire, { composeFragments: false, deepl: { [key]: 'Augmente son taijutsu de {0}% ({1} tours)' } });
  assert.equal(cached.text(en), 'Augmente son taijutsu de 33,5 % (2 tours)');
});

test('le glossaire préserve les cibles et les conventions CRIT et BREAK', () => {
  const glossaire = JSON.parse(readFileSync(new URL('../../data/glossaire.json', import.meta.url), 'utf8'));
  const tr = createTranslator(glossaire, { composeFragments: false });
  assert.equal(tr.text("Increases the selected enemy's Break Damage Received by 27.9% (2 Turns)"),
    "Augmente de 27,9 % les dégâts de BREAK subis par l'ennemi ciblé (2 tours)");
  const correct = corrector(glossaire.corrections_deepl);
  assert.equal(correct('Si un coup critique est réalisé, augmente les chances de coup critique et les dégâts de rupture.'),
    'Si un CRIT est réalisé, augmente les taux de CRIT et les dégâts de BREAK.');
});

test('la synchronisation reprend les lignes anglaises sans écraser le français déjà relu', () => {
  const en = 'Old effect\nStill in English';
  const previous = { effets: [{ nom: 'Effet actif', effet_en: en, effet: 'Traduction relue\nStill in English' }] };
  const tr = createTranslator({});
  const input = { title: 'Pride', content: content.replace('Old effect', 'Old effect<br>Still in English'), previous };
  assert.equal(buildMemory(input, tr).effets[0].effet, previous.effets[0].effet);
  assert.ok(tr.pending.has('still in english'));
  assert.ok(!tr.pending.has('old effect'));
  const translated = createTranslator({ lignes_manuelles: { 'Still in English': 'Nouvelle traduction' } });
  assert.equal(buildMemory(input, translated).effets[0].effet, 'Traduction relue\nNouvelle traduction');
});
