# The world is unfolding

The main story thread of The Folded Frontier (issue #85). It ties the bosses, partners, ruins and landmarks to one
mystery without gating any sandbox play: every piece is optional, can be found in any order, and nothing waits on it.
The pieces live in `src/lore.js` (`LORE`) and are read in the backpack's **Journal** tab.

## The mystery

The Frontier was folded out of one great sheet, the **First Page**, by the **Folders**, paper-craft makers who lived
here long ago. Every hill is a crease they pressed, the Ink Lake is where the drawing ink pooled, and the paper
creatures climbed out of the folds.

The folds are held in place two ways:

- **Three anchors** pin the sheet down. They are the landmarks you can see from far off: the **Folded Tree** (the first
  fold, in the Paper Meadow), the **Clocktower** (keeps the folds in time and the seasons turning, in the Sandpaper
  Dunes) and the **Paper Dragon** (the Folders' guardian holding down the far edge, in the Origami Snowfield).
- **Four keepers** hold the worst seams: the King Slime glues the surface, the Great Crane keeps the pine fold tight,
  the Inkwell Leviathan calms the ink, and the Charred Folio remembers every fold ever made.

**The folds are failing.** Ink rises under the Ink Moon, the clock has stopped with its top torn off, the dragon
unfolded itself and lies dead in the snow, and the tree drops its leaves out of season. The keepers held on so hard
for so long that the strain turned them wild, which is why they are bosses now.

**Why:** the First Page itself never took a crease. It remembers being flat and wants to rest, so it pulls, gently and
patiently, on every seam at once from under the ink shrine. That is **The Unfolded**.

The Folders are not dead. At the end, a Folder presses themself into the paper and holds it from the inside. **Wren**,
the last of them, left letters in the old rooms for whoever came next.

## The storybook intro

A new world opens on a narrated storybook (`INTRO` in `src/guide.js`, read aloud from `assets/voice/intro-<page>.mp3`).
It tells the setup only: the First Page, the Folders, the three anchors, the four keepers, the folds coming loose and
Wren's letters. It never says why the folds fail; that stays for The Unfolded. If a page's text changes, re-record its
narration file too.

## How The Unfolded fits

The Unfolded is the answer to the mystery, not a villain: the First Page wants to lie flat. Beating it does not refold
the world. The First Page lets go of every seam at once, and instead of falling apart the world starts folding
itself. That is the **World Awakening** (#32): creases where one place folds into another, Foilite (the First Page's
silver lining) along the new folds deep down, and monsters that grow bolder. The epilogue page, Wren's last note,
says the world doesn't need Folders anymore; it needs someone to walk it.

## The keepers' failing seams

A keeper losing its hold should show in the world before the fight, and mend after it (`src/keepers.js`). Each keeper has its
own.

- **The Weeping Meadow:** the King's gel wells up in a stretch of Paper Meadow outside the town and creeps further each dawn.
  Wading through it is slow and hops are short, and it draws slimes. It can be scraped up, which is a start on the gel a Gel
  Crown needs, but it wells back overnight.
- **Beating the King** stops it at once, but the healing waits until the player comes back to see it: the gel lets go from
  where they stand and flowers come up in its place. The healed meadow has fewer foes by day.
- **The Great Crane:** gusts off the snowfield press the pines flat, more of them each dawn, and throw sharp feathers. Beating it
  lets them stand up again, and bare spots get new pines.
- **The Inkwell Leviathan:** pillars of ink stand up out of the Ink Lake. They lift a swimmer and spit ink. Beating it calms the lake.
- **The Charred Folio:** creases in the Burnt Underworld tear open and breathe fire on a cycle, with a warning glow first. Beating it
  closes them, and Emberblooms grow where they were.
- Partners and townsfolk speak about each before and after. All of it heals only when the player is there to see it.

## Two endings: fought or asked

The Folio's scorched line says the First Page "must never be flattened, only asked", and Ember carries that one word out of
the fire. The fight can end either way (`src/asking.js`):

- **Fought:** bring its life to zero, as with any boss.
- **Asked:** once Ember has remembered the word, The Unfolded goes still now and then during the fight and listens for a few
  seconds. Interact near it asks. It answers with a question, and the player can only reply if they have found the page that
  knows. Each reply moves the fight on one phase, so this path still meets every attack. The third lays it to rest.

| Question | Pages that answer it |
|---|---|
| Did the Folders know that I felt it? | Wren's fourth letter |
| What did all that holding do to the four keepers? | All four keeper pages |
| If I let go, what happens to them? | The fourth mural, or Wren's last letter |

Without the page, the player has no answer and the fight goes on; the ink shrine's altar says what is still missing. At the end
Wren, pressed into the page's last crease, speaks for the only time, and Lumi answers if Lumi is in the party. Both endings
give the same loot and the same World Awakening. What changes is the telling: the Journal's last pages, the awakening scene,
partner and townsfolk lines, and the Only Asked achievement. The ending is saved as `lore.end` (`'asked'`, or unset).

Lumi joins at the first dusk rather than after the Guide moves in, so the light in Wren's window is with the player from the
first night to the last scene.

## Wren's cellar

Wren lived in the starting cabin, and sewed its floor shut when she left. Lumi, who was her lamp, hands over the Seam Ripper on the
first night, so the first paper trick is at home: tear the seam in the floor and find the small room under it (`BIO.cellar`).

## The arcs

Four partners and three townsfolk each want something, disagree about it and are changed by what the player answers
(`src/arcs.js`, `ARCS`). A partner's arc starts after their personal quest: they say what they want, you take them there, you fall out
and they stay behind. They wait where you left them, off your party, until you come back and answer. Neither answer is wrong, each
leaves a different lasting effect, and a day later they say what came of it.

| Who | Wants | The argument |
|---|---|---|
| Lumi | To be in Wren's window in case she comes back | Was the light for Wren, or for whoever is out in the dark? |
| Snip | Revenge on the King Slime's family | The one they find is as small as Snip was in the jar |
| Smudge | To answer the Ink Lake, which knows its old name | Nobody asks what the dog wants |
| Ember | To become the Folio again and hold everything in place | Holding is what broke the keepers; the word was *ask* |
| Farmer | To make Ink Moon ink grow something: it drowned their first field | The Nurse does not want it planted in town |
| Cartographer | Somewhere the finished map is wrong | The Merchant wants them to stay |
| Curator | Wren's letters behind glass | The Guide says letters are for reading; the Curator used to rob ruins |

## Where the pieces are

| Pieces | Where | Code |
|---|---|---|
| 3 landmarks | Walk up to the Folded Tree, the Clocktower or the Paper Dragon. They stand on the surface and show on the world map once explored. | `MARKS`, `planMarks()`, `updateLore()` |
| 5 letters (Wren) | Opening a chest in a ruin (brick back wall) or a buried treasure chest, in order, one per chest (`lore.ch`). Chests opened before the story existed still give one. | `loreChest(i)` from the chest code in `gameplay.js` |
| 4 murals | Painted on the back walls of ruins and the ink shrine (`T.MURAL`); worlds with too few rooms get the rest on deep cave walls. Right-click (or tap) one to read it. | `placeMurals()`, `readMural()` |
| 5 keepers | Defeating each boss, including The Unfolded. | `updateLore()` reads `quests` |
| 5 dungeon pages | Beating a dungeon's boss: what the Folders used the place for, and what became of whoever was left in it. | `d_<quest>` in `LORE`, `updateLore()` |
| 4 partners | Each partner remembers something about the Folders a little after joining you, and says it. | `updateLore()` reads `player.partners` |
| 1 epilogue | After the World Awakening. | `isAwake()` |

The landmarks are placed from the world seed (`BIO.marks`), and murals are painted into existing ruins once
(`BIO.murals`), so worlds from before the story thread get both the first time they are loaded. Pieces already
earned there (bosses beaten, partners met, an awakened world) fill in quietly on load.

## Adding a piece

Add a `LORE` entry (`k`, `kind`, `t` title, `x` text, `h` hint while locked). Keys are saved in `lore.f`, so keep them
stable. A new letter is `kind:'letter'` and is handed out after the others; a new mural needs a picture in
`C.murals` (`atlas.js`) and a `m<n>` entry; a boss or partner piece uses the boss's quest key or the partner's key.
