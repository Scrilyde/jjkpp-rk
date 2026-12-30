import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhrases } from '../lib/phrases-fr.mjs';
import { createTranslator } from '../lib/traduction.mjs';
import { spreadTarget, unstack, pageTitle, nameBook, findExisting, translateSheet } from '../import-perso.mjs';

const phrases = createPhrases(en => ({ 'curse manipulation': 'Manipulation de fléaux' })[en.toLowerCase()] ?? null);

test('les lignes courantes du wiki sont traduites, nombres compris', () => {
  assert.equal(phrases("Increases all enemies' \"幻\" (Red) Damage Received by 20% (3 Turns/Cannot be Stacked)"), 'Augmente de 20 % les dégâts de type « 幻 » (Rouge) subis par tous les ennemis (3 tours / non cumulable)');
  assert.equal(phrases('Decreases own Damage Received by 3.5% (1 Turn)'), 'Réduit de 3,5 % ses dégâts subis (1 tour)');
});

test('une ligne incomprise, même en partie, reste en anglais', () => {
  assert.equal(phrases('Increases own Jujutsu Stat by 10% (while the moon is very bright, 3 frogs dance)'), null);
  assert.equal(phrases('Summons a mysterious frog'), null);
});

test('la cible annoncée en titre est reprise sur chaque ligne du bloc', () => {
  const out = spreadTarget('To all allies (Self-Excluded):\nIncreases Jujutsu Stat by 50% (3 Turns)\n\nIncreases own Jujutsu Stat by 5%').split('\n');
  assert.equal(phrases(out[1]), 'Augmente de 50 % le jujutsu de tous les alliés autres que soi-même (3 tours)');
  assert.equal(phrases(out[3]), 'Augmente de 5 % son jujutsu');
});

test('un effet infligé en plusieurs cumuls est écrit autant de fois', () => {
  assert.equal(unstack('Increases own Jujutsu Stat by 5%\n(3 Turns/Inflicts 2 Stacks of this effect)'), 'Increases own Jujutsu Stat by 5% (3 Turns)\nIncreases own Jujutsu Stat by 5% (3 Turns)');
});

test('lien ou titre de page ; les autres sites sont refusés', () => {
  assert.equal(pageTitle('https://jjk-phantom-parade.fandom.com/wiki/(The_Worst_Curse_User)_Suguru_Geto'), '(The Worst Curse User) Suguru Geto');
  assert.equal(pageTitle('(A)_B'), '(A) B');
  assert.throws(() => pageTitle('https://example.com/wiki/X'), /non pris en charge/);
});

test('les noms dérivés se déduisent du nom connu', () => {
  const names = nameBook({ noms: { 'Nue (Pursuit)': 'Nue-fr (poursuite)', Auto: 'Passif' } });
  assert.equal(names('Nue'), 'Nue-fr'); assert.equal(names('Nue (3)'), 'Nue-fr (3)'); assert.equal(names('"Nue" II'), 'Nue-fr II'); assert.equal(names('Inconnu'), null);
});

test('un personnage renommé sur le wiki est reconnu', () => {
  const old = { page_wiki: '(X) Ancien', 'épithète': 'X', 'élément': 'Rouge', 'rareté': 'SSR', date_de_sortie: '24-04-2026', 'clé_image': 'A' };
  assert.equal(findExisting([old], { ...old, page_wiki: '(X) Nouveau', 'clé_image': 'B' }), old);
  assert.equal(findExisting([old], { ...old, page_wiki: '(Y) Autre', 'épithète': 'Y', 'clé_image': 'B' }), null);
});

test('fiche complète : lignes à leur place, anglais signalé', () => {
  const translator = createTranslator({}, { phrases });
  const { fiche, left, names } = translateSheet('(X) Test', { 'Card Name': 'Test', 'Skill 1': 'Curse Manipulation', 'Skill 1 Effect 10': "Increases own Jujutsu Stat by 5%\n\nSummons a mysterious frog", 'SP Ult Effect': 'Increases own Jujutsu Stat by 5%', 'Limited-Yes': 'Limited' }, { translator, names: en => (en === 'Curse Manipulation' ? 'Manipulation de fléaux' : null) });
  assert.equal(fiche['nom'], 'Test'); assert.equal(fiche['épithète'], 'X'); assert.equal(fiche['limité'], true); assert.equal(fiche['sp'], true);
  assert.equal(fiche['éveil_sp'].ult['effet_niv10'], 'Augmente de 5 % son jujutsu');
  const skill = [fiche['attaque_normale'], ...fiche['compétences']].find(s => s['nom'] === 'Manipulation de fléaux');
  assert.equal(skill?.['effet_niv10'], 'Augmente de 5 % son jujutsu\n\nSummons a mysterious frog');
  assert.deepEqual(left.map(l => l.en), ['Summons a mysterious frog']); assert.deepEqual(names, []);
});
