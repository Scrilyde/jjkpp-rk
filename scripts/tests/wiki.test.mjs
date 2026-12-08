import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadWiki } from '../lib/wiki.mjs';
import { matchFiches } from '../lib/fiches.mjs';

test('la synchro découvre et rapproche la fiche Geto issue du modèle d’éveil SP', async () => {
  const characters = JSON.parse(fs.readFileSync(new URL('../../data/characters.json', import.meta.url)));
  const geto = characters.find(character => character.clé_image === 'RedSSRGetoArt1');
  const title = '(The Worst Curse User) Suguru Geto';
  const source = '{{Character Page (SP Awaken Character)|Card Name=Suguru Geto|Card Art=RedSSRGetoArt1|HP=39,932}}';
  const client = {
    api(params) {
      if (params.list === 'embeddedin') {
        const embeddedin = params.eititle === 'Template:Character Page (SP Awaken Character)' ? [{ title }] : [];
        return { query: { embeddedin } };
      }
      const pages = params.titles.split('|').map(requested => requested === title
        ? { title, revisions: [{ slots: { main: { content: source } } }] }
        : { title: requested, missing: true });
      return { query: { pages } };
    },
  };

  const wiki = await loadWiki(client, [geto.page_wiki]);
  assert.equal(wiki.wikiParams[title]?.HP, '39,932');
  const result = matchFiches(characters, wiki).find(match => match.fiche === geto);
  assert.equal(result.title, title);
  assert.equal(result.exists, true);
  assert.equal(result.conflict, null);
});
