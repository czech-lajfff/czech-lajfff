import type { ChatCast } from './chatCzech';
import type { ChatTopic } from './chatLogic';
import type { TextLanguage } from './chatLanguage';

export interface VisitorExchange { id: string; topic: ChatTopic; cast: ChatCast; lines: Record<TextLanguage, readonly string[]> }

/** Výměny hostů města. Všechny jazyky říkají totéž, takže česká a anglická verze slouží i jako překlad. */
const TEXT: readonly { id: string; topic: ChatTopic; cast?: ChatCast; text: Record<TextLanguage, string> }[] = [
  { id: 'host-foto', topic: 'sights', text: {
    cs: 'Počkej, vyfotím tě tady.|Tak jo, ale rychle.', en: 'Wait, let me take your picture here.|OK, but be quick.',
    de: 'Warte, ich mache hier ein Foto von dir.|Okay, aber schnell.', sk: 'Počkaj, odfotím ťa tu.|Dobre, ale rýchlo.',
    pl: 'Poczekaj, zrobię ci tu zdjęcie.|Dobra, ale szybko.', it: 'Aspetta, ti faccio una foto qui.|Va bene, ma veloce.',
    es: 'Espera, te hago una foto aquí.|Vale, pero rápido.', fr: 'Attends, je te prends en photo ici.|D’accord, mais vite.',
    uk: 'Зачекай, я тебе тут сфотографую.|Добре, але швидко.', he: 'רגע, אני אצלם אותך כאן.|טוב, אבל מהר.',
    ko: '잠깐만, 여기서 사진 찍어 줄게.|좋아, 근데 빨리.', nl: 'Wacht, ik maak hier een foto van je.|Oké, maar snel.', zh: '等等，我在这儿给你拍张照。|好，快一点。' } },
  { id: 'host-cesta', topic: 'sights', text: {
    cs: 'Kudy teď?|Myslím, že rovně. Podívám se na mapu.', en: 'Which way now?|Straight on, I think. Let me check the map.',
    de: 'Wo müssen wir jetzt lang?|Geradeaus, glaube ich. Ich schaue auf die Karte.', sk: 'Kadiaľ teraz?|Myslím, že rovno. Pozriem sa na mapu.',
    pl: 'Którędy teraz?|Chyba prosto. Sprawdzę na mapie.', it: 'Da che parte adesso?|Dritto, credo. Guardo la mappa.',
    es: '¿Por dónde ahora?|Todo recto, creo. Voy a mirar el mapa.', fr: 'Par où maintenant ?|Tout droit, je crois. Je regarde la carte.',
    uk: 'Куди тепер?|Здається, прямо. Подивлюся на карту.', he: 'לאן עכשיו?|נראה לי ישר. אני אבדוק במפה.',
    ko: '이제 어느 쪽이야?|직진인 것 같아. 지도 볼게.', nl: 'Welke kant op nu?|Rechtdoor, denk ik. Ik kijk even op de kaart.', zh: '现在往哪儿走？|我觉得直走。我看看地图。' } },
  { id: 'host-krasa', topic: 'sights', text: {
    cs: 'Tady je krásně.|To jo. Zůstaňme ještě chvíli.', en: 'It’s beautiful here.|It is. Let’s stay a bit longer.',
    de: 'Hier ist es wunderschön.|Stimmt. Lass uns noch ein bisschen bleiben.', sk: 'Tu je krásne.|To hej. Zostaňme ešte chvíľu.',
    pl: 'Ale tu pięknie.|To prawda. Zostańmy jeszcze chwilę.', it: 'Che bello qui.|È vero. Restiamo ancora un po’.',
    es: 'Qué bonito es esto.|Sí. Quedémonos un rato más.', fr: 'C’est magnifique ici.|C’est vrai. Restons encore un peu.',
    uk: 'Як тут гарно.|Так. Побудьмо тут ще трохи.', he: 'כל כך יפה פה.|נכון. בואו נישאר עוד קצת.',
    ko: '여기 정말 예쁘다.|그러게. 조금만 더 있자.', nl: 'Wat is het hier mooi.|Zeker. Laten we nog even blijven.', zh: '这儿真美。|是啊，再待一会儿吧。' } },
  { id: 'host-nohy', topic: 'sights', text: {
    cs: 'Bolí mě nohy.|Najdeme si někde lavičku.', en: 'My feet hurt.|Let’s find a bench somewhere.',
    de: 'Mir tun die Füße weh.|Wir suchen uns irgendwo eine Bank.', sk: 'Bolia ma nohy.|Nájdeme si niekde lavičku.',
    pl: 'Bolą mnie nogi.|Znajdziemy gdzieś ławkę.', it: 'Mi fanno male i piedi.|Cerchiamo una panchina.',
    es: 'Me duelen los pies.|Vamos a buscar un banco.', fr: 'J’ai mal aux pieds.|On va trouver un banc quelque part.',
    uk: 'У мене болять ноги.|Знайдемо десь лавку.', he: 'כואבות לי הרגליים.|נמצא איזה ספסל.',
    ko: '발 아파.|어디 벤치 좀 찾아보자.', nl: 'Mijn voeten doen pijn.|We zoeken ergens een bankje.', zh: '我脚疼。|我们找张长椅坐坐吧。' } },
  { id: 'host-vecere', topic: 'evening', text: {
    cs: 'Kam půjdeme na večeři?|Někam, kde mají české jídlo.', en: 'Where shall we have dinner?|Somewhere with Czech food.',
    de: 'Wo essen wir zu Abend?|Irgendwo, wo es tschechisches Essen gibt.', sk: 'Kam pôjdeme na večeru?|Niekam, kde majú české jedlo.',
    pl: 'Gdzie pójdziemy na kolację?|Gdzieś, gdzie jest czeskie jedzenie.', it: 'Dove andiamo a cena?|In un posto con cucina ceca.',
    es: '¿Dónde cenamos?|En algún sitio con comida checa.', fr: 'On va dîner où ?|Quelque part où il y a de la cuisine tchèque.',
    uk: 'Куди підемо вечеряти?|Туди, де є чеська кухня.', he: 'איפה נאכל ארוחת ערב?|במקום עם אוכל צ׳כי.',
    ko: '저녁 어디서 먹을까?|체코 음식 있는 데로 가자.', nl: 'Waar gaan we eten vanavond?|Ergens waar ze Tsjechisch eten hebben.', zh: '晚饭去哪儿吃？|找个有捷克菜的地方吧。' } },
  { id: 'host-pivo', topic: 'evening', text: {
    cs: 'Dáme si ještě jedno pivo?|Klidně, ale to bude poslední.', en: 'One more beer?|Sure, but that’s the last one.',
    de: 'Noch ein Bier?|Gern, aber das ist dann das letzte.', sk: 'Dáme si ešte jedno pivo?|Pokojne, ale to bude posledné.',
    pl: 'Jeszcze jedno piwo?|Jasne, ale to już ostatnie.', it: 'Ancora una birra?|Volentieri, ma è l’ultima.',
    es: '¿Otra cerveza?|Vale, pero la última.', fr: 'Encore une bière ?|D’accord, mais c’est la dernière.',
    uk: 'Ще по пиву?|Давай, але це останнє.', he: 'עוד בירה אחת?|בסדר, אבל זאת האחרונה.',
    ko: '맥주 한 잔 더 할까?|좋아, 근데 이게 마지막이야.', nl: 'Nog een biertje?|Prima, maar dat is het laatste.', zh: '再来一杯啤酒？|行，不过是最后一杯了。' } },
  { id: 'host-plan', topic: 'morning', text: {
    cs: 'Co máme dneska v plánu?|Nejdřív snídani, potom procházku.', en: 'What’s the plan for today?|Breakfast first, then a walk.',
    de: 'Was machen wir heute?|Erst frühstücken, dann spazieren gehen.', sk: 'Čo máme dnes v pláne?|Najprv raňajky, potom prechádzku.',
    pl: 'Jaki mamy dziś plan?|Najpierw śniadanie, potem spacer.', it: 'Che programma abbiamo oggi?|Prima colazione, poi una passeggiata.',
    es: '¿Qué plan tenemos hoy?|Primero desayunar y luego dar un paseo.', fr: 'Qu’est-ce qu’on fait aujourd’hui ?|D’abord le petit-déjeuner, puis une balade.',
    uk: 'Які в нас плани на сьогодні?|Спочатку сніданок, потім прогулянка.', he: 'מה התוכנית להיום?|קודם ארוחת בוקר, אחר כך טיול.',
    ko: '오늘 계획이 뭐야?|아침 먼저 먹고 산책하자.', nl: 'Wat is het plan voor vandaag?|Eerst ontbijten, dan een wandeling.', zh: '今天有什么安排？|先吃早饭，再去散步。' } },
  { id: 'host-destnik', topic: 'weather', text: {
    cs: 'Kde máme deštník?|Zůstal na hotelu.', en: 'Where’s our umbrella?|Still at the hotel.',
    de: 'Wo ist unser Regenschirm?|Der liegt noch im Hotel.', sk: 'Kde máme dáždnik?|Zostal v hoteli.',
    pl: 'Gdzie mamy parasol?|Został w hotelu.', it: 'Dov’è il nostro ombrello?|È rimasto in albergo.',
    es: '¿Dónde está el paraguas?|Se ha quedado en el hotel.', fr: 'Où est notre parapluie ?|Il est resté à l’hôtel.',
    uk: 'Де наша парасоля?|Залишилася в готелі.', he: 'איפה המטרייה שלנו?|נשארה במלון.',
    ko: '우리 우산 어디 있어?|호텔에 두고 왔어.', nl: 'Waar is onze paraplu?|Die ligt nog in het hotel.', zh: '我们的伞呢？|落在酒店了。' } },
  { id: 'host-zima', topic: 'winter', text: {
    cs: 'Je mi zima.|Pojďme se někam ohřát.', en: 'I’m cold.|Let’s go somewhere warm.',
    de: 'Mir ist kalt.|Lass uns irgendwo aufwärmen.', sk: 'Je mi zima.|Poďme sa niekam zohriať.',
    pl: 'Zimno mi.|Chodźmy się gdzieś ogrzać.', it: 'Ho freddo.|Andiamo a scaldarci da qualche parte.',
    es: 'Tengo frío.|Vamos a algún sitio a calentarnos.', fr: 'J’ai froid.|Allons nous réchauffer quelque part.',
    uk: 'Мені холодно.|Ходімо десь погріємося.', he: 'קר לי.|בואו נלך להתחמם איפשהו.',
    ko: '추워.|어디 따뜻한 데로 가자.', nl: 'Ik heb het koud.|Laten we ergens opwarmen.', zh: '我好冷。|我们找个地方暖和暖和吧。' } },
  { id: 'host-vedro', topic: 'summer', text: {
    cs: 'To je ale vedro.|Pojďme do stínu.', en: 'It’s so hot.|Let’s go in the shade.',
    de: 'Ist das heiß.|Lass uns in den Schatten gehen.', sk: 'To je ale horúčava.|Poďme do tieňa.',
    pl: 'Ale upał.|Chodźmy do cienia.', it: 'Che caldo.|Andiamo all’ombra.',
    es: 'Qué calor.|Vamos a la sombra.', fr: 'Quelle chaleur.|Allons à l’ombre.',
    uk: 'Ну й спека.|Ходімо в тінь.', he: 'איזה חום.|בואו נלך לצל.',
    ko: '너무 덥다.|그늘로 가자.', nl: 'Wat is het heet.|Laten we in de schaduw gaan staan.', zh: '太热了。|我们去阴凉的地方吧。' } },
  { id: 'host-hotel', topic: 'hotel', text: {
    cs: 'Je to k hotelu ještě daleko?|Ne, už jsme skoro tam.', en: 'Is it still far to the hotel?|No, we’re almost there.',
    de: 'Ist es noch weit bis zum Hotel?|Nein, wir sind fast da.', sk: 'Je to do hotela ešte ďaleko?|Nie, už sme skoro tam.',
    pl: 'Daleko jeszcze do hotelu?|Nie, już prawie jesteśmy.', it: 'È ancora lontano l’albergo?|No, siamo quasi arrivati.',
    es: '¿Queda mucho para el hotel?|No, ya casi estamos.', fr: 'L’hôtel est encore loin ?|Non, on y est presque.',
    uk: 'До готелю ще далеко?|Ні, ми майже прийшли.', he: 'המלון עוד רחוק?|לא, כמעט הגענו.',
    ko: '호텔까지 아직 멀어?|아니, 거의 다 왔어.', nl: 'Is het nog ver naar het hotel?|Nee, we zijn er bijna.', zh: '离酒店还远吗？|不远，快到了。' } },
  { id: 'host-tramvaj', topic: 'commute', text: {
    cs: 'Kterou tramvají jedeme?|Podívám se do telefonu.', en: 'Which tram do we take?|I’ll check my phone.',
    de: 'Welche Straßenbahn nehmen wir?|Ich schaue auf dem Handy nach.', sk: 'Ktorou električkou ideme?|Pozriem sa do telefónu.',
    pl: 'Którym tramwajem jedziemy?|Sprawdzę w telefonie.', it: 'Quale tram prendiamo?|Guardo sul telefono.',
    es: '¿Qué tranvía cogemos?|Voy a mirarlo en el móvil.', fr: 'On prend quel tram ?|Je regarde sur mon téléphone.',
    uk: 'Яким трамваєм їдемо?|Подивлюся в телефоні.', he: 'איזו חשמלית לוקחים?|אני אבדוק בטלפון.',
    ko: '어느 트램 타야 돼?|휴대폰으로 찾아볼게.', nl: 'Welke tram nemen we?|Ik kijk even op mijn telefoon.', zh: '我们坐哪路电车？|我看一下手机。' } },
  { id: 'host-suvenyr', topic: 'neighbourhood', text: {
    cs: 'Co přivezeme domů?|Něco malého, ať se to vejde do kufru.', en: 'What shall we take home?|Something small that fits in the suitcase.',
    de: 'Was bringen wir mit nach Hause?|Etwas Kleines, das in den Koffer passt.', sk: 'Čo prinesieme domov?|Niečo malé, nech sa to zmestí do kufra.',
    pl: 'Co przywieziemy do domu?|Coś małego, żeby zmieściło się do walizki.', it: 'Che cosa portiamo a casa?|Qualcosa di piccolo, che stia in valigia.',
    es: '¿Qué llevamos a casa?|Algo pequeño que quepa en la maleta.', fr: 'Qu’est-ce qu’on ramène à la maison ?|Quelque chose de petit, qui rentre dans la valise.',
    uk: 'Що привеземо додому?|Щось маленьке, щоб влізло у валізу.', he: 'מה נביא הביתה?|משהו קטן שייכנס למזוודה.',
    ko: '집에 뭐 사 갈까?|가방에 들어갈 작은 걸로.', nl: 'Wat nemen we mee naar huis?|Iets kleins dat in de koffer past.', zh: '给家里带点什么？|小一点的，能放进行李箱的。' } },
  { id: 'host-pauza', topic: 'neighbourhood', text: {
    cs: 'Nedáme si kávu?|Výborný nápad.', en: 'How about a coffee?|Great idea.',
    de: 'Wollen wir einen Kaffee trinken?|Gute Idee.', sk: 'Nedáme si kávu?|Výborný nápad.',
    pl: 'Może kawa?|Świetny pomysł.', it: 'Ci prendiamo un caffè?|Ottima idea.',
    es: '¿Tomamos un café?|Buena idea.', fr: 'On prend un café ?|Bonne idée.',
    uk: 'Може, вип’ємо кави?|Чудова ідея.', he: 'אולי נשתה קפה?|רעיון מצוין.',
    ko: '커피 한잔할까?|좋은 생각이야.', nl: 'Zullen we koffie drinken?|Goed idee.', zh: '要不要喝杯咖啡？|好主意。' } },
  { id: 'host-trh', topic: 'advent', text: {
    cs: 'Zajdeme na vánoční trh?|Jasně, dám si něco teplého.', en: 'Shall we go to the Christmas market?|Sure, I’ll have something hot.',
    de: 'Gehen wir auf den Weihnachtsmarkt?|Klar, ich trinke etwas Warmes.', sk: 'Zájdeme na vianočné trhy?|Jasné, dám si niečo teplé.',
    pl: 'Idziemy na jarmark bożonarodzeniowy?|Jasne, wezmę coś ciepłego.', it: 'Andiamo al mercatino di Natale?|Certo, prendo qualcosa di caldo.',
    es: '¿Vamos al mercado de Navidad?|Claro, me tomaré algo caliente.', fr: 'On va au marché de Noël ?|Bien sûr, je prendrai quelque chose de chaud.',
    uk: 'Підемо на різдвяний ярмарок?|Звісно, візьму щось гаряче.', he: 'נלך לשוק חג המולד?|ברור, אני אקח משהו חם.',
    ko: '크리스마스 마켓 갈까?|좋아, 따뜻한 거 마셔야지.', nl: 'Zullen we naar de kerstmarkt gaan?|Zeker, ik neem iets warms.', zh: '去圣诞集市逛逛吗？|好啊，我想喝点热的。' } },
  { id: 'host-dite', topic: 'neighbourhood', cast: 'family', text: {
    cs: 'Už tam budeme?|Za chvilku.', en: 'Are we there yet?|Nearly.',
    de: 'Sind wir bald da?|Gleich.', sk: 'Už tam budeme?|O chvíľu.',
    pl: 'Daleko jeszcze?|Już niedługo.', it: 'Siamo arrivati?|Quasi.',
    es: '¿Falta mucho?|Ya casi estamos.', fr: 'On est bientôt arrivés ?|Presque.',
    uk: 'Ми вже скоро прийдемо?|Ще трошки.', he: 'כבר הגענו?|עוד מעט.',
    ko: '아직 멀었어?|거의 다 왔어.', nl: 'Zijn we er al?|Bijna.', zh: '到了吗？|快到了。' } },
  { id: 'host-dite-hlad', topic: 'neighbourhood', cast: 'family', text: {
    cs: 'Já mám hlad.|Dobře, něco najdeme.', en: 'I’m hungry.|OK, we’ll find something.',
    de: 'Ich habe Hunger.|Gut, wir finden etwas.', sk: 'Mám hlad.|Dobre, niečo nájdeme.',
    pl: 'Chce mi się jeść.|Dobrze, coś znajdziemy.', it: 'Ho fame.|Va bene, troviamo qualcosa.',
    es: 'Tengo hambre.|Vale, buscamos algo.', fr: 'J’ai faim.|D’accord, on va trouver quelque chose.',
    uk: 'Я хочу їсти.|Добре, щось знайдемо.', he: 'אני רוצה לאכול.|טוב, נמצא משהו.',
    ko: '배고파.|알았어, 뭐 좀 찾아보자.', nl: 'Ik heb honger.|Goed, we vinden wel iets.', zh: '我饿了。|好，我们去找点吃的。' } },
];

export const VISITOR_EXCHANGES: readonly VisitorExchange[] = TEXT.map(({ id, topic, cast, text }) => ({
  id, topic, cast: cast ?? 'adults',
  lines: Object.fromEntries(Object.entries(text).map(([lang, value]) => [lang, value.split('|')])) as unknown as VisitorExchange['lines'],
}));
