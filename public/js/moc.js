// Made-up people for the "Люди" page. They live in this file only: no accounts, nothing in the database.
// Remove them: delete this file and every line with "moc" in firebase.js, people.js and app.js.
import { getCatalog, kindOf, scoreFields } from './catalogs.js';
import { buildCard } from './share.js';

// key: catalog, title, English title, year, genre, maker, extra (seasons / platform / series), poster, English poster
const WORKS = {
  inter: ["films","Интерстеллар","Interstellar",2014,"фантастика, драма","Кристофер Нолан","","https://upload.wikimedia.org/wikipedia/ru/c/c3/Interstellar_2014.jpg",""],
  para: ["films","Паразиты","Parasite",2019,"триллер, драма","Пон Джун-хо","","https://upload.wikimedia.org/wikipedia/ru/7/77/%D0%A4%D0%B8%D0%BB%D1%8C%D0%BC_%D0%9F%D0%B0%D1%80%D0%B0%D0%B7%D0%B8%D1%82%D1%8B_%28Gisaengchung%29.png",""],
  whip: ["films","Одержимость","Whiplash",2014,"драма, музыка","Дэмьен Шазелл","","https://upload.wikimedia.org/wikipedia/ru/0/01/Whiplash_poster.jpg",""],
  grand: ["films","Отель «Гранд Будапешт»","The Grand Budapest Hotel",2014,"комедия, драма","Уэс Андерсон","","https://upload.wikimedia.org/wikipedia/ru/f/f5/The_Grand_Budapest_Hotel.jpg",""],
  blade: ["films","Бегущий по лезвию 2049","Blade Runner 2049",2017,"фантастика, нуар","Дени Вильнёв","","https://upload.wikimedia.org/wikipedia/ru/9/9b/%D0%91%D0%B5%D0%B3%D1%83%D1%89%D0%B8%D0%B9_%D0%BF%D0%BE_%D0%BB%D0%B5%D0%B7%D0%B2%D0%B8%D1%8E_2049.jpg",""],
  pulp: ["films","Криминальное чтиво","Pulp Fiction",1994,"криминал, комедия","Квентин Тарантино","","https://upload.wikimedia.org/wikipedia/ru/9/93/Pulp_Fiction.jpg",""],
  spirit: ["films","Унесённые призраками","Spirited Away",2001,"аниме, фэнтези","Хаяо Миядзаки","","https://upload.wikimedia.org/wikipedia/ru/6/61/Spirited_away.jpg",""],
  dune: ["films","Дюна","Dune",2021,"фантастика, приключения","Дени Вильнёв","","https://upload.wikimedia.org/wikipedia/ru/f/f1/%D0%94%D1%8E%D0%BD%D0%B0_%D0%BE%D1%84%D0%B8%D1%86%D0%B8%D0%B0%D0%BB%D1%8C%D0%BD%D1%8B%D0%B9_%D0%BF%D0%BE%D1%81%D1%82%D0%B5%D1%80.jpg",""],
  joker: ["films","Джокер","Joker",2019,"драма, триллер","Тодд Филлипс","","https://upload.wikimedia.org/wikipedia/ru/6/6f/%D0%94%D0%B6%D0%BE%D0%BA%D0%B5%D1%80_%28%D1%84%D0%B8%D0%BB%D1%8C%D0%BC_%D0%A2%D0%BE%D0%B4%D0%B4%D0%B0_%D0%A4%D0%B8%D0%BB%D0%BB%D0%B8%D0%BF%D1%81%D0%B0%29.jpg",""],
  lala: ["films","Ла-Ла Ленд","La La Land",2016,"мюзикл, мелодрама","Дэмьен Шазелл","","https://upload.wikimedia.org/wikipedia/ru/8/84/%D0%9B%D0%B0-%D0%9B%D0%B0_%D0%9B%D0%B5%D0%BD%D0%B4_%28%D0%BF%D0%BE%D1%81%D1%82%D0%B5%D1%80_%D1%84%D0%B8%D0%BB%D1%8C%D0%BC%D0%B0%29.jpg",""],
  madmax: ["films","Безумный Макс: Дорога ярости","Mad Max: Fury Road",2015,"боевик, фантастика","Джордж Миллер","","https://upload.wikimedia.org/wikipedia/en/6/6e/Mad_Max_Fury_Road.jpg",""],
  oppen: ["films","Оппенгеймер","Oppenheimer",2023,"драма, биография","Кристофер Нолан","","https://upload.wikimedia.org/wikipedia/en/4/4a/Oppenheimer_%28film%29.jpg",""],
  bad: ["series","Во все тяжкие","Breaking Bad",2008,"драма, криминал","Винс Гиллиган",5,"https://static.tvmaze.com/uploads/images/original_untouched/501/1253519.jpg",""],
  dark: ["series","Тьма","Dark",2017,"фантастика, детектив","Баран бо Одар",3,"https://static.tvmaze.com/uploads/images/original_untouched/504/1262352.jpg",""],
  cher: ["series","Чернобыль","Chernobyl",2019,"драма, история","Крэйг Мейзин",1,"https://static.tvmaze.com/uploads/images/original_untouched/193/482599.jpg","https://static.tvmaze.com/uploads/images/original_untouched/193/482599.jpg"],
  succ: ["series","Наследники","Succession",2018,"драма, сатира","Джесси Армстронг",4,"https://upload.wikimedia.org/wikipedia/ru/b/b2/Succession_title.jpg","https://static.tvmaze.com/uploads/images/original_untouched/453/1134275.jpg"],
  office: ["series","Офис","The Office",2005,"комедия","Грег Дэниелс",9,"https://static.tvmaze.com/uploads/images/original_untouched/481/1204342.jpg",""],
  arcane: ["series","Аркейн","Arcane",2021,"анимация, фэнтези","Кристиан Линке",2,"https://static.tvmaze.com/uploads/images/original_untouched/536/1340287.jpg",""],
  strange: ["series","Очень странные дела","Stranger Things",2016,"фантастика, ужасы","Братья Даффер",5,"https://static.tvmaze.com/uploads/images/original_untouched/595/1489169.jpg","https://static.tvmaze.com/uploads/images/original_untouched/595/1489169.jpg"],
  sher: ["series","Шерлок","Sherlock",2010,"детектив, драма","Марк Гэтисс, Стивен Моффат",4,"https://static.tvmaze.com/uploads/images/original_untouched/171/428042.jpg","https://static.tvmaze.com/uploads/images/original_untouched/171/428042.jpg"],
  got: ["series","Игра престолов","Game of Thrones",2011,"фэнтези, драма","Дэвид Бениофф, Д. Б. Уайсс",8,"https://static.tvmaze.com/uploads/images/original_untouched/498/1245274.jpg",""],
  fleabag: ["series","Дрянь","Fleabag",2016,"комедия, драма","Фиби Уоллер-Бридж",2,"https://static.tvmaze.com/uploads/images/original_untouched/192/482341.jpg",""],
  sever: ["series","Разделение","Severance",2022,"фантастика, триллер","Дэн Эриксон",2,"https://static.tvmaze.com/uploads/images/original_untouched/548/1371406.jpg",""],
  witcher: ["games","Ведьмак 3: Дикая Охота","The Witcher 3: Wild Hunt",2015,"RPG, открытый мир","CD Projekt RED","PC","https://upload.wikimedia.org/wikipedia/commons/0/0b/The_Witcher_3_-_Standard_Edition_Unboxing_%28Official_Trailer%29_cover.jpg",""],
  rdr: ["games","Red Dead Redemption 2","Red Dead Redemption 2",2018,"приключения, открытый мир","Rockstar Games","PS4","https://upload.wikimedia.org/wikipedia/ru/0/03/Red_Dead_Redemption_2_coverart.jpg",""],
  elden: ["games","Elden Ring","Elden Ring",2022,"RPG, souls-like","FromSoftware","PC","https://upload.wikimedia.org/wikipedia/ru/7/7c/Elden_Ring_-_cover.jpg",""],
  hades: ["games","Hades","Hades",2020,"roguelike, экшен","Supergiant Games","Switch","https://upload.wikimedia.org/wikipedia/ru/c/cc/Hades_cover_art.jpg",""],
  disco: ["games","Disco Elysium","Disco Elysium",2019,"RPG, детектив","ZA/UM","PC","https://upload.wikimedia.org/wikipedia/ru/2/21/Disco_Elysium_Poster.png",""],
  hollow: ["games","Hollow Knight","Hollow Knight",2017,"метроидвания","Team Cherry","Switch","https://thumb.wikimedia.org/wikipedia/ru/thumb/e/eb/Hollow_Knight.jpg/960px-Hollow_Knight.jpg",""],
  stardew: ["games","Stardew Valley","Stardew Valley",2016,"симулятор, инди","ConcernedApe","Switch","https://upload.wikimedia.org/wikipedia/ru/7/72/Stardew_Valley_Cover_Art.png",""],
  bg: ["games","Baldur's Gate 3","Baldur's Gate 3",2023,"RPG","Larian Studios","PC","https://upload.wikimedia.org/wikipedia/ru/d/dc/Baldur%27s_Gate_III_Logo.png",""],
  cyber: ["games","Cyberpunk 2077","Cyberpunk 2077",2020,"RPG, открытый мир","CD Projekt RED","PC","https://upload.wikimedia.org/wikipedia/ru/b/bb/%D0%9E%D0%B1%D0%BB%D0%BE%D0%B6%D0%BA%D0%B0_%D0%BA%D0%BE%D0%BC%D0%BF%D1%8C%D1%8E%D1%82%D0%B5%D1%80%D0%BD%D0%BE%D0%B9_%D0%B8%D0%B3%D1%80%D1%8B_Cyberpunk_2077.jpg",""],
  portal: ["games","Portal 2","Portal 2",2011,"головоломка","Valve","PC","https://upload.wikimedia.org/wikipedia/en/f/f9/Portal2cover.jpg?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=original","https://upload.wikimedia.org/wikipedia/en/f/f9/Portal2cover.jpg?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=original"],
  celeste: ["games","Celeste","Celeste",2018,"платформер, инди","Maddy Makes Games","Switch","https://upload.wikimedia.org/wikipedia/commons/0/0f/Celeste_box_art_full.png?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=original","https://upload.wikimedia.org/wikipedia/commons/0/0f/Celeste_box_art_full.png?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=original"],
  master: ["books","Мастер и Маргарита","The Master and Margarita",0,"классика, фантастика","Михаил Булгаков","","https://fantlab.ru/images/editions/big/308201","https://fantlab.ru/images/editions/big/241659"],
  crime: ["books","Преступление и наказание","Crime and Punishment",0,"классика","Фёдор Достоевский","","https://fantlab.ru/images/editions/big/67826","https://fantlab.ru/images/editions/big/68096"],
  hp: ["books","Гарри Поттер и философский камень","Harry Potter and the Philosopher's Stone",0,"фэнтези","Джоан Роулинг","Гарри Поттер #1","https://fantlab.ru/images/editions/big/114154","https://fantlab.ru/images/editions/big/116099"],
  hobbit: ["books","Хоббит, или Туда и обратно","The Hobbit",0,"фэнтези, приключения","Дж. Р. Р. Толкин","","https://fantlab.ru/images/editions/big/515507","https://fantlab.ru/images/editions/big/41030"],
  martian: ["books","Марсианин","The Martian",0,"фантастика","Энди Вейер","","https://fantlab.ru/images/editions/big/128157","https://fantlab.ru/images/editions/big/119633"],
  picnic: ["books","Пикник на обочине","Roadside Picnic",0,"фантастика","Аркадий и Борис Стругацкие","","https://fantlab.ru/images/editions/big/171246","https://fantlab.ru/images/editions/big/289557"],
  flowers: ["books","Цветы для Элджернона","Flowers for Algernon",0,"фантастика, драма","Дэниел Киз","","https://fantlab.ru/images/editions/big/15931","https://fantlab.ru/images/editions/big/42082"],
  wind: ["books","Имя ветра","The Name of the Wind",0,"фэнтези","Патрик Ротфусс","Хроника Убийцы Короля #1","https://fantlab.ru/images/editions/big/42271","https://fantlab.ru/images/editions/big/42266"],
  pride: ["books","Гордость и предубеждение","Pride and Prejudice",0,"классика, роман","Джейн Остин","","https://fantlab.ru/images/editions/big/288744","https://fantlab.ru/images/editions/big/510541"],
  duneb: ["books","Дюна","Dune",0,"фантастика","Фрэнк Герберт","Хроники Дюны #1","https://fantlab.ru/images/editions/big/28018","https://fantlab.ru/images/editions/big/101660"],
};

// list: work, overall, note, date, status, exact values (the other scores are derived from the overall one)
const PEOPLE = [
  { id: 'lesha', name: 'Лёша moc', prime: 'games', bias: {"gameplay":1,"balance":1,"plot":-1,"romance":-3}, list: [
    ["elden",10,"Сорок попыток на Малению, и ни разу не захотел бросить. Каждый холм обещает что-то страшное и держит слово.","2026-03-14","на 100%",{"hours":164,"balance":9}],
    ["hollow",9,"Тихая, грустная и очень честная игра. Карту купил поздно и час бродил в темноте — лучший час.","2026-05-02","прошёл",{"hours":48}],
    ["hades",9,"«Ещё один забег» — и уже три ночи. Умирать впервые приятно: дома ждут новые разговоры.","2025-11-20","прошёл",{"hours":72,"replay":10}],
    ["celeste",8,"Думал, про прыжки, а она про тревогу. Последний подъём прошёл на одном дыхании.","2026-07-08","прошёл",{"hours":14,"sound":10}],
    ["cyber",7,"После патчей совсем другая игра. Город живой, а вот открытый мир всё равно пустоват.","2026-01-25","прошёл",{"hours":61}],
    ["stardew",5,"Понимаю, за что любят, но мне скучно поливать репу. Бросил на первой осени.","2025-09-10","бросил",{"hours":9}],
    ["bg",0,"","","в планах",{}],
    ["arcane",9,"В LoL не играл ни разу, а тут чуть не заплакал на мосту.","2026-04-11","досмотрел",{}],
    ["madmax",9,"Два часа чистой погони. Как босс-файт, который не заканчивается.","2026-02-07","досмотрел",{}],
    ["martian",8,"По сути выживалка с крафтом, только в книге.","2026-06-19","дочитал",{}],
  ] },
  { id: 'dina', name: 'Дина moc', prime: 'games', bias: {"plot":1,"heroes":1,"world":1,"balance":-1}, list: [
    ["witcher",10,"Кровавый барон до сих пор сидит в голове. Побочные задания лучше главных сюжетов других игр.","2026-02-16","прошёл",{"hours":132,"plot":10}],
    ["disco",10,"Детектив, где главная загадка — ты сам. Перечитывала реплики вслух.","2026-08-23","прошёл",{"hours":38,"plot":10,"gameplay":7}],
    ["rdr",10,"Медленная, как закат. В конце просто отложила геймпад и сидела.","2025-12-28","прошёл",{"hours":97,"emotions":10,"pace":6}],
    ["bg",9,"Прошла с подругой по сети. Астарион украл всё внимание.","2026-06-05","прошёл",{"hours":118}],
    ["stardew",9,"Моя таблетка от плохого дня. Дедушка бы гордился фермой.","2026-04-03","прошёл",{"hours":86,"emotions":9}],
    ["portal",9,"Смеялась над картошкой. Идеальная длина, ни минуты лишней.","2025-10-12","прошёл",{"hours":11,"plot":10}],
    ["elden",4,"Красиво, но я прихожу отдыхать, а не страдать.","2026-09-01","бросил",{"hours":6,"visual":9,"balance":2}],
    ["hobbit",8,"Читала под плед и чай. Самое уютное приключение.","2026-01-09","дочитал",{}],
    ["spirit",9,"Каждый раз замечаю новую деталь в купальнях.","2026-03-21","досмотрел",{}],
  ] },
  { id: 'kamila', name: 'Камила moc', prime: 'series', bias: {"cast":1,"emotions":1,"romance":1}, list: [
    ["succ",10,"Все ужасные, и я болею за каждого. Финал обсуждали неделю.","2026-02-12","досмотрел",{"cast":10,"humor":9}],
    ["fleabag",10,"Она посмотрела в камеру, а попала в меня. Второй сезон — эталон.","2026-03-30","досмотрел",{"emotions":10,"humor":10}],
    ["bad",9,"Первый сезон терпела, на четвёртом перестала спать.","2025-11-18","досмотрел",{"plot":10,"pace":7}],
    ["got",6,"Шесть сезонов любви и два обиды. Концовку до сих пор не простила.","2025-08-04","досмотрел",{"consistency":2,"atmosphere":9}],
    ["office",9,"Включаю фоном, когда грустно. Джим и Пэм — навсегда.","2026-05-15","досмотрел",{"humor":10,"rewatch":10}],
    ["sher",8,"Первые два сезона блеск, дальше сам себя перехитрил.","2026-07-02","досмотрел",{"consistency":5}],
    ["sever",9,"Белые коридоры теперь вызывают тревогу. Жду каждую серию.","","жду сезон",{}],
    ["strange",7,"Люблю этих детей, но серии по два часа — перебор.","2026-01-20","досмотрел",{"pace":5}],
    ["lala",9,"Последние пять минут пересматривала трижды.","2026-02-14","досмотрел",{}],
    ["pride",8,"Дарси невыносим, и в этом весь смысл.","2026-06-27","дочитал",{}],
  ] },
  { id: 'timur', name: 'Тимур moc', prime: 'series', bias: {"plot":1,"atmosphere":1,"humor":-2,"romance":-2}, list: [
    ["dark",10,"Рисовал семейное древо на листе А3. Сошлось всё.","2026-04-18","досмотрел",{"plot":10,"originality":10}],
    ["cher",10,"Пять серий, после которых молчишь. Страшнее любых ужасов.","2026-01-31","досмотрел",{"atmosphere":10,"emotions":10}],
    ["bad",10,"Лучшее падение человека на экране. Ни одного лишнего сезона.","2025-12-06","досмотрел",{"consistency":10}],
    ["sever",9,"Концепция, до которой хочется додуматься самому.","2026-03-22","досмотрел",{"originality":10}],
    ["arcane",9,"Каждый кадр можно вешать на стену.","2026-05-29","досмотрел",{"visual":10}],
    ["sher",8,"Смотрю ради дедукции, терплю ради Мориарти.","2025-10-03","досмотрел",{}],
    ["office",4,"Мне неловко за них всех. Сдался на третьей серии.","2026-06-11","бросил",{"humor":4}],
    ["blade",9,"Медленно, холодно, прекрасно.","2026-08-15","досмотрел",{}],
    ["picnic",9,"«Счастье для всех, даром» — мурашки.","2026-07-19","дочитал",{}],
  ] },
  { id: 'mark', name: 'Марк moc', prime: 'films', bias: {"visual":1,"atmosphere":1,"originality":1}, list: [
    ["blade",10,"Смотрел в пустом зале. Музыка до сих пор гудит в груди.","2026-01-17","досмотрел",{"visual":10,"pace":7}],
    ["para",10,"Начинается комедией, а выходишь с камнем в животе. Лестницы тут — главный герой.","2026-02-22","досмотрел",{"plot":10}],
    ["whip",10,"Девять минут финала не дышал. Барабаны как триллер.","2026-04-05","досмотрел",{"emotions":10,"pace":10}],
    ["grand",9,"Коробочка с пирожными, внутри которой грусть.","2026-05-24","досмотрел",{"visual":10,"humor":9}],
    ["oppen",9,"Три часа разговоров, и ни разу не посмотрел на часы.","2026-07-12","досмотрел",{}],
    ["pulp",9,"Диалоги знаю наизусть, всё равно смеюсь.","2025-11-08","досмотрел",{"humor":9,"rewatch":10}],
    ["joker",7,"Феникс гениален, сам фильм местами слишком старается.","2026-06-14","досмотрел",{"cast":10,"originality":5}],
    ["lala",6,"Красиво, но сердце осталось на месте.","2026-03-08","досмотрел",{}],
    ["madmax",9,"Монтаж, по которому надо учить.","2026-08-30","досмотрел",{}],
    ["cher",9,"По сути пятичасовой фильм, и какой.","2026-09-20","досмотрел",{}],
  ] },
  { id: 'sofia', name: 'София moc', prime: 'films', bias: {"emotions":1,"romance":1,"cast":1}, list: [
    ["inter",10,"Сцена с сообщениями за 23 года — каждый раз реву.","2026-03-01","досмотрел",{"emotions":10,"visual":10}],
    ["spirit",10,"Мой фильм из детства. Поезд по воде — самое спокойное место на свете.","2026-01-04","досмотрел",{"atmosphere":10,"rewatch":10}],
    ["lala",10,"Неделю ходила и напевала. И злилась на финал, и благодарна ему.","2026-02-15","досмотрел",{"romance":10}],
    ["grand",8,"Хочу жить в этих цветах.","2026-04-26","досмотрел",{"visual":10}],
    ["dune",8,"Ничего не поняла про политику, но песок красивый.","2026-05-10","досмотрел",{"visual":10,"plot":6}],
    ["para",8,"Очень сильно и очень неприятно. Второй раз не смогу.","2026-08-02","досмотрел",{"rewatch":3}],
    ["joker",5,"Вышла с тяжёлой головой, не моё.","2025-12-13","бросил",{}],
    ["oppen",0,"","","в планах",{}],
    ["fleabag",9,"Смеялась и тут же плакала, как и положено.","2026-06-30","досмотрел",{}],
    ["flowers",9,"Последнюю страницу перечитывала через слёзы.","2026-07-25","дочитал",{}],
  ] },
  { id: 'arina', name: 'Арина moc', prime: 'books', bias: {"style":1,"emotions":1,"hero":1}, list: [
    ["master",10,"Читала трижды: в школе про кота, потом про любовь, теперь про трусость.","2026-02-08","дочитал",{"style":10,"humor":9}],
    ["crime",9,"Душно, как в той комнате под крышей. Порфирий великолепен.","2026-04-14","дочитал",{"ease":5,"hero":10}],
    ["pride",9,"Ирония, которой двести лет, а как вчера написано.","2026-01-19","дочитал",{"romance":10,"humor":9}],
    ["flowers",10,"Видно, как ошибки исчезают из текста, а потом возвращаются. Больно.","2026-05-21","дочитал",{"emotions":10,"growth":10}],
    ["picnic",8,"Коротко, жёстко, без лишних объяснений.","2026-06-16","дочитал",{}],
    ["hp",8,"Перечитываю каждую зиму.","2025-12-20","дочитал",{"ease":10}],
    ["wind",4,"Главный герой хорош во всём, и это утомляет.","2026-08-09","бросил",{"hero":3,"style":8}],
    ["duneb",0,"","","в планах",{}],
    ["grand",9,"Кино, снятое как книга с картинками.","2026-03-28","досмотрел",{}],
  ] },
  { id: 'ruslan', name: 'Руслан moc', prime: 'books', bias: {"world":1,"growth":1,"romance":-2}, list: [
    ["duneb",10,"Первые сто страниц продирался, дальше не мог остановиться. Мир продуман до глотка воды.","2026-03-09","дочитал",{"world":10,"ease":5}],
    ["wind",10,"Лучшая магия по правилам. Третью книгу жду дольше, чем ремонт.","2026-01-27","дочитал",{"world":10,"growth":10}],
    ["hobbit",9,"Загадки в темноте — идеальная глава.","2026-05-06","дочитал",{"humor":8}],
    ["martian",9,"Картошка, скотч и чувство юмора спасают от всего.","2026-06-22","дочитал",{"humor":10,"pace":9}],
    ["picnic",9,"Зона, которую понимаешь кожей.","2026-04-20","дочитал",{"world":10}],
    ["hp",7,"Прочитал взрослым, магия чуть слабее, но улыбался.","2025-11-30","дочитал",{}],
    ["crime",6,"Уважаю, но больше не хочу.","2026-07-31","дочитал",{"ease":3}],
    ["witcher",9,"Пришёл из книг и не разочаровался.","2026-08-28","прошёл",{"hours":104}],
    ["dune",9,"Экранизация, которой можно доверять.","2026-03-15","досмотрел",{"visual":10}],
  ] },
];

const MAKER_EN = {
  'Кристофер Нолан': 'Christopher Nolan',
  'Пон Джун-хо': 'Bong Joon Ho',
  'Дэмьен Шазелл': 'Damien Chazelle',
  'Уэс Андерсон': 'Wes Anderson',
  'Дени Вильнёв': 'Denis Villeneuve',
  'Квентин Тарантино': 'Quentin Tarantino',
  'Хаяо Миядзаки': 'Hayao Miyazaki',
  'Тодд Филлипс': 'Todd Phillips',
  'Джордж Миллер': 'George Miller',
  'Винс Гиллиган': 'Vince Gilligan',
  'Баран бо Одар': 'Baran bo Odar',
  'Крэйг Мейзин': 'Craig Mazin',
  'Джесси Армстронг': 'Jesse Armstrong',
  'Грег Дэниелс': 'Greg Daniels',
  'Кристиан Линке': 'Christian Linke',
  'Братья Даффер': 'The Duffer Brothers',
  'Марк Гэтисс, Стивен Моффат': 'Mark Gatiss, Steven Moffat',
  'Дэвид Бениофф, Д. Б. Уайсс': 'David Benioff, D. B. Weiss',
  'Фиби Уоллер-Бридж': 'Phoebe Waller-Bridge',
  'Дэн Эриксон': 'Dan Erickson',
  'Михаил Булгаков': 'Mikhail Bulgakov',
  'Фёдор Достоевский': 'Fyodor Dostoevsky',
  'Джоан Роулинг': 'J. K. Rowling',
  'Дж. Р. Р. Толкин': 'J. R. R. Tolkien',
  'Энди Вейер': 'Andy Weir',
  'Аркадий и Борис Стругацкие': 'Arkady and Boris Strugatsky',
  'Дэниел Киз': 'Daniel Keyes',
  'Патрик Ротфусс': 'Patrick Rothfuss',
  'Джейн Остин': 'Jane Austen',
  'Фрэнк Герберт': 'Frank Herbert',
};
const MAKER = { films: 'director', series: 'creator', games: 'developer', books: 'author' };
const EXTRA = { films: 'series', series: 'seasonsTotal', games: 'platform', books: 'series' };
const clamp = (n) => Math.max(1, Math.min(10, n));

function valuesOf(p, [key, overall, notes, date, status, exact]) {
  const [cat, title, titleEn, year, genre, maker, extra, poster, posterEn] = WORKS[key];
  const v = { title, titleEn, genre, status, [MAKER[cat]]: maker, makerEn: MAKER_EN[maker] || '', poster, posterEn };
  if (year) v.year = year;
  if (extra) v[EXTRA[cat]] = extra;
  if (date) v.date = date;
  if (notes) v.notes = notes;
  if (overall) {
    v.overall = overall;
    const c = getCatalog(cat);
    scoreFields(c, v, kindOf?.(v)).forEach((f, i) => { if (f.key !== 'overall') v[f.key] = clamp(overall + (p.bias[f.key] || 0) - ((i * 7 + key.length * 3 + p.id.length) % 3)); });
    Object.assign(v, exact);
  }
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== ''));
}

const cache = {};
/** uid "moc-lesha" -> { uid, profile, entries, card } or null. The dash keeps the names apart from real usernames. */
export function mocPerson(uid) {
  const p = PEOPLE.find((x) => `moc-${x.id}` === uid);
  if (!p) return null;
  if (cache[uid]) return cache[uid];
  const entries = { films: [], books: [], series: [], games: [] };
  p.list.forEach((e, i) => {
    const at = Date.parse(e[3] || '2026-10-01') || 0;
    entries[WORKS[e[0]][0]].push({ id: `${p.id}-${i}`, values: valuesOf(p, e), createdAt: at, updatedAt: at });
  });
  const profile = { name: p.name, handle: `${p.id}-moc`, public: true, access: 'list', hidden: [], settings: { prime: p.prime } };
  return (cache[uid] = { uid, profile, entries, card: { ...buildCard(profile, entries, [], [], p.prime), uid, moc: true } });
}
export const mocByHandle = (handle) => (handle.endsWith('-moc') ? mocPerson(`moc-${handle.slice(0, -4)}`) : null);
export const mocCards = (prime = '') => PEOPLE.filter((p) => !prime || p.prime === prime).map((p) => mocPerson(`moc-${p.id}`).card);
