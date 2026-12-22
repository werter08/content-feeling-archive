// Genres in the reader's language, and one key for the different spellings of the same genre.
import { getLang } from './i18n.js';

// First Russian spelling | other spellings : English name
const TABLE = `
драма:drama
комедия:comedy
боевик|экшен|экшн:action
триллер:thriller
ужасы|хоррор:horror
детектив:mystery|detective
криминал:crime
фантастика|научная фантастика:sci-fi|science fiction
фэнтези:fantasy
темное фэнтези:dark fantasy
боевое фэнтези:action fantasy
городское фэнтези:urban fantasy
любовное фэнтези|романтическое фэнтези|ромэнтези:romantasy
приключения:adventure
романтика|любовный роман|мелодрама:romance
мюзикл:musical
музыка:music
биография:biography
история:history
исторический роман:historical novel
документальный:documentary
спорт:sport
военный:war
вестерн:western
нуар:noir
аниме:anime
анимация|мультфильм:animation
семейный:family
сатира:satire
политическая сатира:political satire
сказка:fairy tale
притча:parable
аллегория:allegory
повесть:novella
рассказ:short story
роман:novel
классика|классическая литература|классическая проза:classics
русская литература:Russian literature
художественная литература:fiction
современная проза:contemporary fiction
психологический роман:psychological novel
философская проза:philosophical fiction
философия:philosophy
психология:psychology
социология:sociology
антропология:anthropology
политика:politics
экономика:economics
бизнес:business
саморазвитие:self-help
карьера:careers
общение:communication
руководство:how-to
управление проектами:project management
научно-популярное|научпоп:popular science
нон-фикшн:non-fiction
мемуары:memoir
поэзия:poetry
янг-адалт|янг-эдалт|литература ya|ya|молодежная литература|молодые взрослые|молодая литература:young adult
антиутопия:dystopia
постапокалипсис:post-apocalyptic
киберпанк:cyberpunk
мистика:supernatural
магическая академия:magic academy
военная академия:military academy
драконы:dragons
семейная сага:family saga
зарубежный:foreign
рпг|rpg:RPG
открытый мир:open world
метроидвания:metroidvania
симулятор:simulation
инди:indie
головоломка:puzzle
платформер:platformer
стратегия:strategy
шутер:shooter
гонки:racing
выживание:survival`;

/** "драмы" and "драма", "боевик" and "боевики" become one form. */
const stem = (g) => g.toLowerCase().replace(/ё/g, 'е').split(' ').map((w) => (w.length > 4 ? w.replace(/(ые|ие|ый|ий|ое|ая|ы|и|а|я|ь|й|s)$/, '') : w)).join(' ');

const KEY = new Map(), NAME = new Map();
for (const line of TABLE.trim().split('\n')) {
  const [ru, en] = line.split(':').map((s) => s.split('|'));
  const key = stem(ru[0]);
  for (const g of [...ru, ...en]) KEY.set(stem(g), key);
  NAME.set(key, en[0]);
}

export const genreKey = (g) => { const s = stem(g); return KEY.get(s) || s; };

/** English name for an English reader; otherwise, and for unknown genres, as written. */
export const genreName = (g) => (getLang() === 'en' && /[а-яё]/i.test(g) && NAME.get(genreKey(g))) || g;
