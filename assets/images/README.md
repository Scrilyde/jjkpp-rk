`dazzled-by-the-distant-day.webp` est une version animée réencodée de
[DazzledByDistantDay.gif](https://static.wikia.nocookie.net/jjk-phantom-parade/images/5/5b/DazzledByDistantDay.gif/revision/latest?cb=20261030124313),
issue du [wiki communautaire Jujutsu Kaisen Phantom Parade](https://jjk-phantom-parade.fandom.com/wiki/Dazzled_By_The_Distant_Day).
L’attribution et la licence du site restent applicables :
[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/deed.fr).

Les trames du GIF ont été recomposées avant l’encodage WebP (qualité 80),
en conservant les dimensions, les délais et la boucle de l’animation.


`dazzled-by-the-distant-day-480.webp` est la variante de 480 pixels de large
(qualité 65), destinée aux cartes et aux petits écrans. Les trames ont été
recomposées avant redimensionnement ; la durée et la boucle sont conservées.
La variante de 847 pixels reste disponible pour les écrans plus denses.

Le catalogue affiche les GIF du wiki pour [Yuji Itadori & Megumi Fushiguro](https://jjk-phantom-parade.fandom.com/wiki/%28Harmonization_of_Fierce_Onslaught%29_Yuji_Itadori_%26_Megumi_Fushiguro)
et [Satoru Gojo](https://jjk-phantom-parade.fandom.com/wiki/%28Dominion_of_Space%29_Satoru_Gojo).
Les cartes chargent un aperçu fixe au repos et n’affichent le GIF d’origine qu’au survol.
Les aperçus de `stills/` sont des WebP à une seule trame, issus des illustrations du wiki et hébergés avec le site. Ils ne dépendent pas d’une conversion à l’affichage.
Après une synchronisation du catalogue, `node scripts/generate-still-art.mjs` génère les aperçus manquants avec ImageMagick (`convert`). L’option `--force` régénère aussi les aperçus existants.

L’ancienne illustration `YellowSSRYujiMegumiArt1.webp` provient de la fiche
[Yuji Itadori & Megumi Fushiguro](https://phantom-parade-database.vercel.app/characters/yuji-itadori-megumi-fushiguro-1-1?lang=en&region=jp)
de Phantom Parade Database. La vidéo de cette même fiche a été convertie en WebP animé
(`YellowSSRYujiMegumiArt1-animated.webp`). L’icône `YellowSSRYujiMegumiIcon1.png` a été fournie avec la demande.

Les icônes affichées pour les compétences et leurs variantes, y compris les compétences
tandem du duo, sont servies par le CDN de JJKPPDB d’après leur clé d’image.

Les portraits des personnages, sur les fiches et dans le tableau, proviennent du [catalogue de JJKPPDB](https://www.jjkppdb.com/characters).
Le champ `icône_jjkppdb` indique leur nom de fichier sur le CDN ; `url_icône`
reste la source des vignettes des souvenirs et le secours des portraits sur les fiches.
Dans les deux tableaux, un aperçu local de `stills/` s’affiche si la vignette ne charge pas.

Pour « Domination de l’espace » Satoru Gojo, l’ancienne illustration `RedSSRGojoArt2.webp`
provient du [site officiel du 3ᵉ anniversaire](https://jujutsuphanpara.jp/3rdanniversary/)
et l’icône `RedSSRGojoIcon2.png` du [CDN de JJKPPDB](https://cdn.jjkppdb.com/character_icons/RedSSRGojoIcon2.png).
La [vidéo fournie sur Streamable](https://streamable.com/k4wqeb) a été convertie en
WebP animé en boucle (`RedSSRGojoArt2-animated.webp`).
Les compétences et statistiques sont documentées par [GameWith](https://gamewith.jp/jujutsuphanpara/587802)
et [Game8](https://game8.jp/jujutsuphanpara/843039). Le plafond d’énergie occulte et
les multiplicateurs de l’ultime au niveau 10 restent à confirmer.
