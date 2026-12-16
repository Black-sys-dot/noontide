/**
 * All in-world text for NOONTIDE's ARG layer. Original writing in an 1890s field-journal voice, except two brief
 * public-domain lines of Cassilda's Song (R. W. Chambers, The King in Yellow, 1895).
 * Block types (rendered by ui/paper.js):
 *   hand (journal handwriting) | type (typewritten/printed) | stage (italic stage direction) | speech {who,x} | cipher | glyphs {x|bits}
 *   sign | margin (marginal scrawl) | small | rule (divider) | sundial (inline diagram)
 */
import { encodeBits } from './glyphs.js';

export const FINAL_PHRASE = 'SHADOW STANDS ALONE';
export const GLYPH_F2_TEXT = 'SECOND WORD IS STANDS';
export const GLYPH_F2_BITS = '10011 00101 00011 01111 01110 00100 | 10111 01111 10010 00100 | 01001 10011 | 10011 10100 00001 01110 00100 10011';
export const CIPHER_F1 = 'WKH ILUVW ZRUG LV VKDGRZ. WKH VXQ WDNHV LW DW QRRQ.';
export const CIPHER_F3 = 'GVWEQ KCEQ WG NYCBR. FOM VG OH GUS SLR.';
export const CIPHER_P8 = 'ELR YBNR VD XJU LBRF LRQ GES JVGI EGRZ. XUP PRZMLV GSEG OL USG L PRZMLV.';
export const KEY_F3 = 'NOON';
export const KEY_P8 = 'LENGTHEN';
export const NUMBERS_LINE = 'THE SHADOWS LENGTHEN';
export const Y4_GRID = '2417 / 1092';
export const SONG_1 = ['Along the shore the cloud waves break,', 'The twin suns sink behind the lake,', 'The shadows lengthen', 'In Carcosa.'];
export const SONG_2 = 'Strange is the night where black stars rise';

// ------------------------------------------------------------------ Rules of the Light (camp board)
export const RULES = [
  { n: 1, x: 'In the hours of the high sun, keep to the shade.' },
  { n: 2, x: 'Birds are your clock. When they stop, you have until the wheat moves.' },
  { n: 3, x: 'The Lady asks once. Answer once. Never run.' },
  { n: 4, x: 'The saints walk where you are lit.' },
  { n: 5, x: 'A lens will show you what the eye is spared.' },
  { n: 6, x: 'Do not look away from the sun. Do not look at it either.' },
  { n: 7, x: 'If your shadow is gone, do not turn around.' },
  { n: 8, x: 'Bells that ring at noon ring for you.' },
  { n: 9, x: '...the Surveyor who walks behind...', torn: true },
  { n: 10, x: 'If you have seen the Yellow Sign, say nothing, and watch the sky.', photoOnly: true },
];

// ------------------------------------------------------------------ Noonwife riddles (GDD 7.1)
export const RIDDLES = [
  { id: 'riddle_1', n: 1, text: 'I walk before you at dawn and behind you at dusk. At noon I hide beneath your feet. What am I?', answer: 'shadow', options: ['shadow', 'echo', 'shepherd'] },
  { id: 'riddle_2', n: 2, text: 'I rise without wings and set without sleep. I make the hour, but never keep it.', answer: 'sun', options: ['sun', 'moon', 'bell'] },
  { id: 'riddle_3', n: 3, text: 'Cut me and I do not bleed. Bind me and I stand. I bow to the wind and to you at the harvest.', answer: 'wheat', options: ['wheat', 'water', 'wool'] },
  { id: 'riddle_4', n: 4, text: 'I have a face and two hands and nobody to hold. I tell the Lady when to come.', answer: 'clock', options: ['clock', 'mirror', 'mask'] },
  { id: 'riddle_5', n: 5, text: 'I am the lightest hour of the day and the heaviest to bear. What am I?', answer: 'noon', options: ['noon', 'dawn', 'dusk'] },
];
export const ANSWER_GLYPH_WORD = (a) => String(a).toUpperCase();
export const TOLL_ENTRY = { id: 'toll', title: 'She is not a monster', blocks: [{ t: 'hand', x: 'She is not a monster. She is a toll.' }, { t: 'hand', x: 'One pays it in answers, as one pays a ferryman in coin. It is the running that she cannot bear. I have thought on this all evening and cannot say why it comforts me.' }] };

// ------------------------------------------------------------------ Expedition journals
export const DOCS = {
  j1: {
    id: 'j1', kind: 'journal', title: 'Camp Zero Logbook', sub: 'Meridian Society Expedition, summer 1894', place: 'Camp Zero',
    blocks: [
      { t: 'hand', x: 'Camp Zero. Day the first. The Society has sent six of us to measure a country that does not wish to be measured, and has sent us in the one season when it is least inclined to be civil.' },
      { t: 'hand', x: 'Fixed the camp at the foot of a long swell of wheat. The Chief says we shall hold the datum here. A board nailed to the cart carries the Rules, in the Chief\'s hand and in the hand of whoever came before. Half are torn. I copy what is left in the back of this book and advise whoever reads it to read them twice.' },
      { t: 'rule' },
      { t: 'hand', x: 'On the high sun. We lose no men to it. That is the odd thing. It does not burn us. It only grows heavier, hour on hour, until a man cannot stand upright under it, and then the wheat begins to move against the wind.' },
      { t: 'hand', x: 'The Lady of Noon (so Hallam calls her, who had it from the herders) asks her one question, and she asks it only once. Three of us have answered her and walked home. These are the answers she has taken: SHADOW. SUN. I do not know what she took that was not an answer.' },
      { t: 'hand', x: 'Of the standing stones. There are three Gnomons, and one besides which is not on the Society\'s chart. I have seen the first, to the north-east of camp, and it casts a shadow as true as any dial I ever set. Each carries a band of rings upon its foot, with rays and dots about them in fives. The Chief calls it the sun-script. Read it from the top, clockwise, as you would a clock; a ray is a one, a dot is a nought; and the single ray at the last station is the first letter of the alphabet. The rest is arithmetic.' },
      { t: 'hand', x: 'The band says an hour, and then a distance. The Chief has written beneath it, in pencil: the Gnomons tell hours, hours tell places.' },
      { t: 'margin', x: 'If the shadow points where the band says, dig where it points. Not before. Not after. - E.H.' },
    ],
  },
  j2: {
    id: 'j2', kind: 'journal', title: 'Ride Notes, Windbreak Barrow', sub: 'Assistant Surveyor Pell', place: 'Windbreak Barrow',
    blocks: [
      { t: 'hand', x: 'Windbreak Barrow. A mound with a doorway in it, and a good place to sit out the afternoon. The stone inside is cool as a cellar. I have eaten my bread here three days running and nothing has troubled me but the heat.' },
      { t: 'hand', x: 'Notes on glare. The smoked glasses are a blessing and a curse. With them on, one sees what moves in the haze, low and quick, in threes. They are the Glarekin, Hallam says, and one may only see them in the flare of the lens or through the glass. Without the glasses they are a shimmer at the edge of the eye and nothing more. I have stopped arguing with it.' },
      { t: 'hand', x: 'But the glasses darken the Lady. Do not wear them when she comes. I do not say how I know. She accepted WHEAT, and said nothing, and went.' },
      { t: 'margin', x: 'The saints walk where you are lit. Keep to the shade and zig-zag. - Pell' },
    ],
  },
  j3: {
    id: 'j3', kind: 'journal', title: 'Tent Ring Journal', sub: 'Whitebirch Wood', place: 'Surveyors\' Tent Ring',
    blocks: [
      { t: 'hand', x: 'The wood is pale as paper and the trees look back. I do not mean that as fancy. There are black knots in the bark that sit a little too high and a little too near together, and one gets used to them in the way one gets used to a clock.' },
      { t: 'hand', x: 'Our footsteps come back to us from the trees, a beat late. Hallam says it is only the birches. I stopped walking yesterday, in the middle of the glade, and the footsteps did not stop with me. I stood for some while. Then they did.' },
      { t: 'hand', x: 'BELLS I CAN\'T FIND. I hear them at noon, from every direction and no direction, twelve strokes and then a long breath. We have quartered the wood. There is no chapel. I wrote it on the back of my hand so that I should not forget I had heard it.' },
      { t: 'hand', x: 'The Lady accepted CLOCK, from Vail. He answered quickly, and I think he enjoyed it. I did not like that he enjoyed it.' },
      { t: 'margin', x: 'Have you seen the Yellow Sign?', yellow: true },
      { t: 'hand', x: '(Not my hand. I found it there this morning.)' },
    ],
  },
  j4: {
    id: 'j4', kind: 'journal', title: 'The Skull Cave', sub: 'Chalk Giants\' Ridge', place: 'Giant Skull',
    blocks: [
      { t: 'hand', x: 'We are camped in the eye-socket of something that was once alive. I write that plainly because I have tried it every other way and it comes out worse. The cave is cold, and dry, and the chalk walls hold the day\'s light for an hour after the sun has left them.' },
      { t: 'hand', x: 'The Ridge carries a figure cut into the slope: a giant with rays about its head, a hundred and sixty yards from crown to heel. In its middle, where the face should have a pupil, the turf has been cut away and a ring of pale stone laid down. The Chief calls it the Eye. He walked there alone on the fourth day and came back with his hat in his hand.' },
      { t: 'hand', x: 'He said: the Eye opens for the one without a shadow, and it wants three words. He said it as a man says a lesson. Then he sat down on the cave floor and said nothing else that evening.' },
      { t: 'hand', x: 'The Lady accepted NOON, in the Ridge grass, from Pell. It was the only answer that did not seem to cost him anything.' },
      { t: 'hand', x: 'The three words are written on the Gnomons, if one knows how to ask. I have the first. The Chief will not tell me whether I should want the rest.' },
    ],
  },
};

// ------------------------------------------------------------------ Cache fragments
export const FRAGMENTS = {
  f1: { id: 'f1', kind: 'fragment', title: 'Fragment I', sub: 'Cache of the First Gnomon', place: 'Monolith A',
    blocks: [{ t: 'hand', x: 'Dear Caesar, three paces behind the sun.' }, { t: 'cipher', x: CIPHER_F1 }, { t: 'small', x: 'Pinned to a pocket-watch case, the hands stopped at ten.' }] },
  f2: { id: 'f2', kind: 'fragment', title: 'Fragment II', sub: 'Cache of the Gnomon of Whispers', place: 'Monolith B',
    blocks: [{ t: 'hand', x: 'Say it in rings. I cannot say it in any other way here.' }, { t: 'glyphs', bits: GLYPH_F2_BITS }, { t: 'small', x: 'Scratched into a tin lid with a nail.' }] },
  f3: { id: 'f3', kind: 'fragment', title: 'Fragment III', sub: 'Cache of the Gnomon of Noon', place: 'Monolith C',
    blocks: [{ t: 'hand', x: 'The hour is the key to the third.' }, { t: 'cipher', x: CIPHER_F3 }, { t: 'small', x: 'In a tin box, on top of a folded sheet that was not put there by the Chief.' }] },
  note_c: { id: 'note_c', kind: 'note', title: 'A Note, Unsigned', sub: 'Left in the cache of the third Gnomon', place: 'Monolith C',
    blocks: [
      { t: 'hand', x: 'You are early, or I am late, and I cannot now say which.' },
      { t: 'hand', x: 'You will want to read the page I have left with this. I ask you not to. I ask it as one who read it.' },
      { t: 'hand', x: 'If you must, read it in the shade, with a friend in the room. You have no friend in the room. I am sorry. That was my own mistake also.' },
      { t: 'hand', x: '- L.V.' },
    ] },
  wax: { id: 'wax', kind: 'item', title: 'Wax Cylinder', sub: 'Field recording, Gnomon of Whispers', place: 'Monolith B',
    blocks: [{ t: 'hand', x: 'A phonograph cylinder, cased in tin and sealed with candle-wax. A label in pencil: "the bells, as heard at noon."' }, { t: 'small', x: 'Play it from the Journal. It runs for some while.' }],
    transcript: ['...one... two... three...', '...nine... ten... eleven... twelve...', '...(a long pause; someone breathes)...', '...thirteen.'] },
  plate_eye: { id: 'plate_eye', kind: 'plate', title: 'Plate: "Eye on the Hill"', sub: 'Glass negative, the First Gnomon cache', place: 'Monolith A',
    blocks: [{ t: 'hand', x: 'A glass plate, wrapped in oilcloth. Developed, it shows the great figure on the Ridge with its pupil cut out, and a small standing shape at its centre. The shape is looking at the camera.' }] },
};

// ------------------------------------------------------------------ The play (12 pages)
const TITLE = 'THE KING IN YELLOW';
export const PLAY = {
  p1: { id: 'p1', page: 1, act: 1, kind: 'play', title: 'Act I, Scene i', sub: TITLE, place: 'Camp Zero',
    blocks: [
      { t: 'type', x: 'ACT I. Scene i. A terrace above a lake. Evening.' },
      { t: 'stage', x: '[Two women. CASSILDA seated; CAMILLA standing.]' },
      { t: 'speech', who: 'CAMILLA', x: 'You have not touched your supper, Cassilda.' },
      { t: 'speech', who: 'CASSILDA', x: 'I am listening to the water. It makes a sound like a page being turned.' },
      { t: 'speech', who: 'CAMILLA', x: 'There is no wind.' },
      { t: 'speech', who: 'CASSILDA', x: 'No. That is how I know it is only the water.' },
      { t: 'stage', x: '[They laugh, and the laughter goes out across the lake and does not come back.]' },
      { t: 'small', x: 'Loose page, torn from a bound script. Someone has numbered it 1 in pencil, and underlined the number.' },
    ] },
  p2: { id: 'p2', page: 2, act: 1, kind: 'play', title: 'Act I, Scene i (continued)', sub: TITLE, place: 'Windbreak Barrow',
    blocks: [
      { t: 'speech', who: 'CAMILLA', x: 'They say a stranger is come to the city for the masque.' },
      { t: 'speech', who: 'CASSILDA', x: 'Strangers are always come for the masque. That is what a masque is for.' },
      { t: 'speech', who: 'CAMILLA', x: 'This one is wearing his face already. Everyone else will have to put theirs on.' },
      { t: 'stage', x: '[A bell sounds, once, far off.]' },
      { t: 'speech', who: 'CASSILDA', x: 'Then we had better find ours.' },
      { t: 'small', x: 'Page 2. Water-stained, and smelling faintly of lamp oil.' },
    ] },
  p3: { id: 'p3', page: 3, act: 1, kind: 'play', title: 'Act I, Scene ii', sub: TITLE, place: 'Cache of the First Gnomon', clue: 'y1',
    blocks: [
      { t: 'type', x: 'ACT I. Scene ii. A courtyard. Stage right is east. Stage front is south. Measure in tens.' },
      { t: 'type', x: 'And in hundreds, and in ones: the first three are the long way, the last three the short.' },
      { t: 'stage', x: '[CASSILDA enters, carrying an unlit lamp.]' },
      { t: 'speech', who: 'CASSILDA', x: 'Three and three, they told me. Three and three, and the rest is only the telling.' },
      { t: 'stage', x: '[Pause.]' },
      { t: 'stage', x: '[Distant bells.]' },
      { t: 'speech', who: 'CAMILLA', x: '(within) Are you ready?' },
      { t: 'stage', x: '[She lights it.]' },
      { t: 'speech', who: 'CASSILDA', x: 'I am the only light in this house, and I have not been asked whether I wish to be.' },
      { t: 'stage', x: '[Both suns set together.]' },
      { t: 'stage', x: '[CAMILLA turns toward the audience.]' },
      { t: 'small', x: 'Page 3, in a different ink at the foot: "count what is in the brackets, and nothing else."' },
    ] },
  p4: { id: 'p4', page: 4, act: 1, kind: 'play', title: 'Act I, Scene iii', sub: TITLE, place: 'Tent Ring',
    blocks: [
      { t: 'type', x: 'ACT I. Scene iii. The masque. A hall hung with pale cloth.' },
      { t: 'speech', who: 'STRANGER', x: 'You have all been so kind as to dress. I came as I am, and it seems to have been the more difficult costume.' },
      { t: 'speech', who: 'CAMILLA', x: 'Whose face is that?' },
      { t: 'speech', who: 'STRANGER', x: 'It is the one that is left when the others are taken off.' },
      { t: 'margin', x: 'Have you seen the Yellow Sign?', yellow: true },
      { t: 'small', x: 'The margin is in a fine hand that is not the hand of the rest of the page.' },
    ] },
  p5: { id: 'p5', page: 5, act: 1, kind: 'play', title: 'Act I, Scene iv', sub: TITLE, place: 'Giant Skull',
    blocks: [
      { t: 'type', x: 'ACT I. Scene iv. The terrace again. Night, but too bright.' },
      { t: 'stage', x: '[CASSILDA sings, to no one.]' },
      ...SONG_1.map((x, i) => ({ t: 'type', x: i === 3 ? '        ' + x : x, verse: true })),
      { t: 'speech', who: 'CAMILLA', x: 'You have sung it wrong.' },
      { t: 'speech', who: 'CASSILDA', x: 'No. It is only that I know the next verse and you do not.' },
      { t: 'small', x: 'Page 5. A thumbprint in chalk dust.' },
    ] },
  p6: { id: 'p6', page: 6, act: 1, kind: 'play', title: 'Act I, Scene v', sub: TITLE, place: 'The Last Survey Table',
    blocks: [
      { t: 'type', x: 'ACT I. Scene v. The hall, emptied.' },
      { t: 'stage', x: '[The STRANGER removes the mask he has been carrying all evening. He holds it up. The audience cannot see what is behind it. CASSILDA can.]' },
      { t: 'speech', who: 'CASSILDA', x: 'Oh. It is only that.' },
      { t: 'stage', x: '[CURTAIN. End of the First Act.]' },
      { t: 'margin', x: 'Act II is in the other camps. Do not go looking. Let it be found, and see who finds it first. - L.V.' },
    ] },
  p7: { id: 'p7', page: 7, act: 2, kind: 'play', title: 'Act II, Scene i', sub: TITLE, place: 'Cache of the Gnomon of Noon', sign: 'page_p7', warn: 'DO NOT READ',
    blocks: [
      { t: 'type', x: 'ACT II. Scene i. The same hall. It is noon, and has always been noon.' },
      { t: 'sign' },
      { t: 'stage', x: '[The court assembles. They are dressed in the colour of old paper in sunlight. They do not enter; they were already there.]' },
      { t: 'speech', who: 'CASSILDA', x: 'We were told the King would come at dusk.' },
      { t: 'speech', who: 'HERALD', x: 'It is not dusk that the King attends. It is the hour with no shadow in it.' },
      { t: 'speech', who: 'CAMILLA', x: 'Then he is here.' },
      { t: 'stage', x: '[Nobody on the stage looks up. Everyone in the audience does.]' },
      { t: 'small', x: 'You have read it, now. I am sorry. Look about you, at the edges.' },
    ] },
  p8: { id: 'p8', page: 8, act: 2, kind: 'play', title: 'Act II, Scene ii', sub: TITLE, place: 'The Hollow Birch',
    blocks: [
      { t: 'type', x: 'ACT II. Scene ii. A road that goes only one way.' },
      { t: 'speech', who: 'CAMILLA', x: 'Which of us is the audience?' },
      { t: 'speech', who: 'CASSILDA', x: 'Whoever is still reading.' },
      { t: 'stage', x: '[CAMILLA exits. She does not return. She is still exiting.]' },
      { t: 'small', x: 'Turn the page over. There is writing on the back.' },
    ],
    back: [{ t: 'margin', x: 'in a small tidy hand, in pencil, in a code made for one who has listened:' }, { t: 'cipher', x: CIPHER_P8 }, { t: 'small', x: 'Listen at noon. The key is in the song.' }] },
  p9: { id: 'p9', page: 9, act: 2, kind: 'play', title: 'Act II, Scene iii', sub: TITLE, place: 'Monolith Y, after the performance', sign: 'page_p9',
    blocks: [
      { t: 'type', x: 'ACT II. Scene iii. The lake. Two suns.' },
      { t: 'sign' },
      { t: 'stage', x: '[The suns sink behind the lake. The audience applauds. It is not clear that it is the same audience.]' },
      { t: 'speech', who: 'CASSILDA', x: 'I was told the song had a second verse.' },
      { t: 'speech', who: 'HERALD', x: SONG_2 + '.' },
      { t: 'speech', who: 'CASSILDA', x: 'Yes. That is the one.' },
      { t: 'small', x: 'Page 9. The ink is warm.' },
    ] },
  p10: { id: 'p10', page: 10, act: 2, kind: 'play', m2: true, title: 'Act II, Scene iv', sub: TITLE, place: 'Drowned Chapel altar (M2)',
    blocks: [{ t: 'type', x: 'ACT II. Scene iv. A chapel under water. The bells ring thirteen.' }, { t: 'speech', who: 'HERALD', x: 'Count them with me. Do not stop at twelve.' }] },
  p11: { id: 'p11', page: 11, act: 2, kind: 'play', m2: true, title: 'Act II, Scene v', sub: TITLE, place: 'The Other Surveyor\'s last camp (M2)',
    blocks: [{ t: 'type', x: 'ACT II. Scene v. A camp. A fire that is warm. A man who is not there.' }, { t: 'speech', who: 'THE SURVEYOR', x: 'I have left you the lamp. It is the only light that is mine to give.' }] },
  p12: { id: 'p12', page: 12, act: 2, kind: 'play', m2: true, title: 'Act II, Scene vi', sub: TITLE, place: 'The end of the play (M3)',
    blocks: [{ t: 'type', x: 'ACT II. Scene vi. The last page.' }, { t: 'stage', x: '[Whoever is reading this steps forward. The play has been waiting for exactly one performer.]' }] },
};

// ------------------------------------------------------------------ Other Surveyor
export const OS_NOTES = {
  os_1: { id: 'os_1', title: 'Pinned to a tent-pole', sub: 'The tea is still warm', x: ['You walk like a man who does not look up.', 'I mean it kindly. It is a good way to stay alive in this country, and a bad way to find out why.', '- L.V.'] },
  os_2: { id: 'os_2', title: 'Left under a stone', sub: 'In pencil, in a measuring hand', x: ['You took the long way round the barrow. So did I, the first time.', 'The kettle is yours if you want it. I find I cannot taste what is in it any longer.'] },
  os_3: { id: 'os_3', title: 'Chalked on a board', sub: 'Beside the cold ring of a fire', x: ['I SAW YOUR TRACKS AT THE TENT RING.', 'They stopped in the middle of the glade and did not go on. Then they went on, a little too exactly.', 'You are doing it right. Do not be pleased about it.'] },
  os_4: { id: 'os_4', title: 'On the back of a map', sub: 'Folded into a boot', x: ['The shadows are more honest than the sun. Follow the one, not the other.', 'I marked three places for you on your chart. You will find them there when you next look. Please do not rub them out; I shall only draw them again.'] },
  os_5: { id: 'os_5', title: 'Pegged to the grass', sub: 'Near the Eye', x: ['You have come a long way for a man with no shadow.', 'I was not so careful. I read what I was told not to, and it cost me my morning.', 'When you get below, take nothing but the radio. You will want to leave it. Take it.'] },
  os_destroyed: { id: 'os_destroyed', title: 'Scratched into a cairn', sub: 'Over the place where a fire was', x: ['YOU PUT OUT MY FIRE.', 'I do not say it in anger. I only say that I noticed. I have rebuilt it; it is not as good.'] },
};
export const OS_HAT_NOTE = 'A grey felt hat, set squarely on a cairn as a man sets it on a peg. There are initials inside the band: L.V. The felt is damp, as if worn this morning.';
export const OS_MARKERS_TEXT = 'A small sun, in a hand that is not yours.';
export const TEA = 'A tin cup on a tripod over embers. The tea is still warm.';
export const EDITED_CHUNKS = [
  { id: 'ec_1', x: -120, z: 470, text: 'LOOK UP', minLevel: 0, where: 'a patch of the steppe where the wheat is white' },
  { id: 'ec_2', x: -345, z: -295, text: 'THE BIRCH IS HOLLOW', minLevel: 2, where: 'a square of the wood floor where the shadows fall the wrong way' },
  { id: 'ec_3', x: 505, z: -300, text: 'HAVE YOU SEEN', sign: true, minLevel: 3, where: 'a pale patch on the Ridge, ten paces square' },
  { id: 'ec_4', x: 300, z: 330, text: 'YOU WALK LIKE A MAN WHO DOES NOT LOOK UP', minLevel: 1, where: 'a yellow patch of wheat that leans against the wind' },
];

// ------------------------------------------------------------------ Eye / finale
export const EYE = {
  closed: 'A ring of pale stone, set in the turf where a giant\'s pupil should be. Three dials, each with a glyph for every letter. It is waiting for something said aloud.',
  wrongPhrase: 'The dials turn. Nothing opens. The stone is only stone.',
  wrongTime: 'The words are right. The Eye does not open. Your shadow lies at your feet, and the Eye wants none.',
  armed: 'The dials are set. The Eye is waiting for the sun to stand still.',
  open: 'The ring of stone sinks. A chalk stair goes down into the hill.',
  tableNote: ['You have been here before.', 'Haven\'t you?'],
  tableDoc: { id: 'survey_table', kind: 'note', title: 'The Last Survey Table', sub: 'Chalk chamber under the Eye', place: 'Under the Eye',
    blocks: [
      { t: 'hand', x: 'Charts, pinned flat with brass. The markers on them are in your handwriting. You can tell by the sevens.' },
      { t: 'surveytable' },
      { t: 'hand', x: 'Each chart is dated. They are all dated tomorrow.' },
      { t: 'hand', x: 'You have been here before.' },
      { t: 'hand', x: 'Haven\'t you?' },
      { t: 'small', x: 'Beside the charts, a small radio set. When you lift it, it is already tuned.' },
    ] },
  radioFound: 'A brass-cased radio. The dial has a mark on it at noon, and a second mark, for a different noon, that someone has scratched out.',
};

// ------------------------------------------------------------------ Misc strings
export const LOADING_LINES = ['Surveying the horizon...', 'Fixing the datum...', 'The sun is not your friend.', 'Keep to the shade.', 'Answer once.', 'Birds are your clock.'];
export const LOADING_LINES_Y = ['Have you seen the Yellow Sign?', 'The shadows lengthen.', 'Strange is the night where black stars rise.'];
export const CAMP_SIGNS = ['TO THE ONE WHO FOLLOWS: DO NOT LOOK BEHIND YOU AT NOON.', 'THIS CAMP WAS LEFT IN HASTE, ON PURPOSE.', 'I HAVE TIDIED UP AFTER YOU.'];
export const HELP_TEXT = 'the Office has no such command';
export const SAVE_NOTES = {
  default: 'do not open this file at noon',
  sign: 'have you seen the Yellow Sign?',
  seven: (day) => `you saw it on day ${day}`,
};
export const CONSOLE = {
  banner: ['SURVEY OFFICE - FILE 0001', 'Meridian Society. Bureau of Measures.'],
  hintBase: 'A shadow is only a clock that has not been told what time it is.',
  hints: [
    'The Gnomons tell hours. Hours tell places.',
    'Three words stand between you and the Eye. Each cache keeps one.',
    'Your shadow is gone at noon. That is the only time the Eye can see you.',
    'There are four Gnomons, and the Office lists three.',
    'Have you seen the Yellow Sign?',
    'THE SHADOWS LENGTHEN. You were told the key to the song. Use it on what was written on the back.',
  ],
};
export const PHOTO_CAPTIONS = { eye_hill: 'Eye on the hill', edited: 'A message the eye is spared', rule10: 'The burned rule', figure: 'A robed figure at the edge of the frame', generic: 'Plate exposed' };
export const ALL_DOCS = { ...DOCS, ...FRAGMENTS, ...PLAY, survey_table: EYE.tableDoc };
export { encodeBits };
