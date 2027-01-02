// Impressum i izjava o privatnosti, na bosanskom i njemačkom.

// Vlasnik stranice. Ovi podaci po zakonu stoje javno na stranici, pa stoje i ovdje.
export const OPERATOR = {
  name: "Rijad Hadzic",
  place: "Wien",
  email: "rijad.hadzic@hotmail.com",
};

const escape = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// U tekstu je dozvoljen samo link, u obliku [natpis](adresa).
const inline = (text) =>
  escape(text).replace(
    /\[([^\]]+)\]\(((?:https:\/\/|mailto:|\/)[^)\s]+)\)/g,
    '<a href="$2">$1</a>',
  );

const documents = {
  bs: (o) => ({
    labels: { imprint: "Impressum", privacy: "Privatnost", home: "Na početnu" },
    imprint: {
      title: "Impressum",
      blocks: [
        ["p", "Podaci o vlasniku stranice, prema § 25 austrijskog Zakona o medijima (Mediengesetz)."],
        ["h2", "Vlasnik i izdavač stranice"],
        ["p", `${o.name}, ${o.place}, Austrija`],
        ["h2", "Kontakt"],
        ["p", `[${o.email}](mailto:${o.email})`],
        ["h2", "O stranici"],
        [
          "p",
          "Privatna, nekomercijalna stranica, bez reklama i bez prihoda. Osnovni smjer: zajednička priprema za ramazan 2027. kroz svakodnevno učenje Kur’ana.",
        ],
      ],
    },
    privacy: {
      title: "Izjava o privatnosti",
      blocks: [
        [
          "p",
          "Na ovoj stranici se zajedno pripremamo za ramazan 2027: ko učestvuje, upisuje koliko je stranica Kur’ana proučio tog dana. Ovdje piše koji se podaci pri tome obrađuju i koja su tvoja prava.",
        ],
        ["h2", "Ko odgovara za podatke"],
        [
          "p",
          `${o.name}, ${o.place}, Austrija. Kontakt: [${o.email}](mailto:${o.email}). Stranica je privatna i nekomercijalna.`,
        ],
        ["h2", "Koji se podaci obrađuju"],
        [
          "ul",
          [
            "Nalog: tvoj email i lozinka. Lozinka se čuva samo kao kontrolna vrijednost (scrypt) i niko je ne može pročitati. Ko se prijavljuje preko Googlea, kod nas nema lozinku.",
            "Upisi: datum i broj stranica svakog upisa.",
            "Prijava: nasumičan ključ prijave. Stoji u tvom pregledniku, a kod nas je sačuvana samo njegova kontrolna vrijednost.",
            "Pristanak: vrijeme kada si dao ili dala pristanak.",
            "Nalozi iz decembra 2026: uz to i tada upisano ime i oznaka dječijeg naloga. Ime vidiš samo ti.",
            "Tehnički podaci: pri svakom otvaranju stranice pružalac hostinga obrađuje IP adresu, vrijeme, otvorenu adresu i oznaku preglednika, da isporuči stranicu i zaštiti je od zloupotrebe. Da ograniči broj pokušaja prijave, aplikacija IP adresu pamti najduže 15 minuta u radnoj memoriji.",
          ],
        ],
        ["h2", "Podaci o vjerskom uvjerenju"],
        [
          "p",
          "Ko ovdje otvori nalog, time pokazuje da uči Kur’an. To su podaci iz kojih se može vidjeti vjersko uvjerenje (član 9. GDPR-a). Obrađuju se samo uz tvoj izričit pristanak, koji daješ pri registraciji.",
        ],
        ["h2", "Svrha i pravni osnov"],
        [
          "ul",
          [
            "Nalog i upisi: da se tvoje stranice broje i da vidiš svoje dane, svoj niz i anonimnu rang-listu. Pravni osnov je tvoj pristanak (član 6. stav 1. tačka a i član 9. stav 2. tačka a GDPR-a).",
            "Tehnički podaci: siguran i stabilan rad stranice (legitimni interes, član 6. stav 1. tačka f GDPR-a).",
          ],
        ],
        ["p", "Nema reklama, nema alata za analitiku, nema profilisanja ni automatskog odlučivanja."],
        ["h2", "Šta vide drugi"],
        [
          "p",
          "Rang-lista je anonimna. Drugi vide samo brojeve: stranice, pobjede i broj učesnika. Tvoj email i tvoje ime ne prikazuju se nikome i ne izlaze iz baze.",
        ],
        ["h2", "Primaoci i prijenos u SAD"],
        [
          "p",
          "Stranica i baza rade kod pružaoca hostinga Railway Corporation (SAD), koji podatke obrađuje po našem nalogu. Pri tome podaci mogu biti preneseni u SAD. Osnov su standardne ugovorne klauzule Evropske komisije iz [Railwayevog ugovora o obradi podataka](https://railway.com/legal/dpa). Podaci se ne daju nikome drugom.",
        ],
        ["h2", "Kolačići i memorija preglednika"],
        [
          "p",
          "Stranica ne postavlja kolačiće i ne učitava fontove ni skripte s tuđih servera. U memoriji tvog preglednika stoje samo odabrani jezik, ključ prijave, oznaka da ovdje već imaš nalog, oznaka da si sakrio ili sakrila uputu za početni ekran i kopija fajlova stranice, da se otvara kao aplikacija i bez mreže. To je tehnički neophodno za rad stranice.",
        ],
        ["h2", "Prijava preko Googlea"],
        [
          "p",
          "Prijava preko Googlea je dobrovoljna; nalog možeš otvoriti i emailom i lozinkom. Tek kad dodirneš „Nastavi preko Googlea”, preglednik te vodi na Google (za korisnike u Evropi: Google Ireland Limited). Google pri tome saznaje da se prijavljuješ na ovu stranicu i obrađuje podatke po svojim pravilima. Nama Google potvrđuje tvoju email adresu i broj tvog Google naloga; ime i sliku ne tražimo, a tvoju lozinku nikad ne saznajemo. Čuvamo samo email, kao i kod registracije lozinkom. Dok prijava traje, u pregledniku stoji kratkotrajna oznaka tog pokušaja, koja se briše pri povratku. Prije toga se na stranicu ne učitava ništa Googleovo.",
        ],
        ["h2", "Dijeljenje"],
        [
          "p",
          "Dugmad za dijeljenje su obični linkovi. Tek kad dodirneš neko od njih, otvara se taj servis, na primjer WhatsApp ili Instagram, i obrađuje podatke po svojim pravilima.",
        ],
        ["h2", "Koliko dugo se podaci čuvaju"],
        [
          "p",
          "Podaci se čuvaju dok imaš nalog. Nalog sa svim upisima možeš u svakom trenutku obrisati: nakon prijave, pod „Obriši nalog”. Podaci se tada odmah brišu iz baze. Kad se projekat ugasi, brišu se svi podaci.",
        ],
        ["h2", "Tvoja prava"],
        [
          "p",
          `Imaš pravo na uvid, ispravku, brisanje, ograničenje obrade, prenosivost podataka i prigovor. Pristanak možeš povući u svakom trenutku, tako što obrišeš nalog ili pišeš na [${o.email}](mailto:${o.email}); obrada do tada ostaje zakonita.`,
        ],
        [
          "p",
          "Možeš se žaliti i austrijskom organu za zaštitu podataka (Österreichische Datenschutzbehörde): Barichgasse 40–42, 1030 Beč, [dsb.gv.at](https://www.dsb.gv.at).",
        ],
        ["h2", "Dobrovoljnost i uzrast"],
        [
          "p",
          "Učešće je dobrovoljno. Rang-listu možeš gledati i bez naloga; za svoje upise treba ti nalog s emailom i lozinkom. Nalog možeš sam ili sama otvoriti od 14 godina. Mlađima treba saglasnost roditelja.",
        ],
        ["p", "Stanje: januar 2027."],
      ],
    },
  }),
  de: (o) => ({
    labels: { imprint: "Impressum", privacy: "Datenschutz", home: "Zur Startseite" },
    imprint: {
      title: "Impressum",
      blocks: [
        ["p", "Offenlegung gemäß § 25 Mediengesetz."],
        ["h2", "Medieninhaber und Herausgeber"],
        ["p", `${o.name}, ${o.place}, Österreich`],
        ["h2", "Kontakt"],
        ["p", `[${o.email}](mailto:${o.email})`],
        ["h2", "Über diese Website"],
        [
          "p",
          "Private, nicht kommerzielle Website ohne Werbung und ohne Einnahmen. Grundlegende Richtung: gemeinsame Vorbereitung auf den Ramadan 2027 durch tägliches Koranlesen.",
        ],
      ],
    },
    privacy: {
      title: "Datenschutzerklärung",
      blocks: [
        [
          "p",
          "Auf dieser Seite bereiten wir uns gemeinsam auf den Ramadan 2027 vor: Wer mitmacht, trägt ein, wie viele Seiten Koran er oder sie an einem Tag gelesen hat. Hier steht, welche Daten dabei verarbeitet werden und welche Rechte du hast.",
        ],
        ["h2", "Verantwortlicher"],
        [
          "p",
          `${o.name}, ${o.place}, Österreich. Kontakt: [${o.email}](mailto:${o.email}). Die Website ist privat und nicht kommerziell.`,
        ],
        ["h2", "Welche Daten verarbeitet werden"],
        [
          "ul",
          [
            "Konto: deine E-Mail-Adresse und dein Passwort. Das Passwort wird nur als Prüfwert (scrypt) gespeichert und kann von niemandem gelesen werden. Wer sich mit Google anmeldet, hat bei uns kein Passwort.",
            "Einträge: Datum und Seitenzahl jedes Eintrags.",
            "Anmeldung: ein zufälliger Sitzungsschlüssel. Er liegt in deinem Browser; bei uns ist nur sein Prüfwert gespeichert.",
            "Einwilligung: der Zeitpunkt, zu dem du eingewilligt hast.",
            "Konten aus dem Dezember 2026: zusätzlich der damals angegebene Name und das Kennzeichen eines Kinderkontos. Den Namen siehst nur du.",
            "Technische Daten: Bei jedem Aufruf verarbeitet der Hosting-Anbieter IP-Adresse, Zeitpunkt, aufgerufene Adresse und Browserkennung, um die Seite auszuliefern und vor Missbrauch zu schützen. Um Anmeldeversuche zu begrenzen, merkt sich die Anwendung die IP-Adresse höchstens 15 Minuten im Arbeitsspeicher.",
          ],
        ],
        ["h2", "Daten über religiöse Überzeugung"],
        [
          "p",
          "Wer hier ein Konto anlegt, zeigt damit, dass er oder sie Koran liest. Das sind Daten, aus denen eine religiöse Überzeugung hervorgehen kann (Art. 9 DSGVO). Sie werden nur mit deiner ausdrücklichen Einwilligung verarbeitet, die du bei der Registrierung gibst.",
        ],
        ["h2", "Zweck und Rechtsgrundlage"],
        [
          "ul",
          [
            "Konto und Einträge: damit deine Seiten gezählt werden und du deine Tage, deine Serie und die anonyme Rangliste siehst. Rechtsgrundlage ist deine Einwilligung (Art. 6 Abs. 1 lit. a und Art. 9 Abs. 2 lit. a DSGVO).",
            "Technische Daten: sicherer und stabiler Betrieb der Seite (berechtigtes Interesse, Art. 6 Abs. 1 lit. f DSGVO).",
          ],
        ],
        ["p", "Es gibt keine Werbung, keine Analyse-Dienste, kein Profiling und keine automatisierten Entscheidungen."],
        ["h2", "Was andere sehen"],
        [
          "p",
          "Die Rangliste ist anonym. Andere sehen nur Zahlen: Seiten, Siege und die Anzahl der Teilnehmenden. Deine E-Mail-Adresse und dein Name werden niemandem angezeigt und verlassen die Datenbank nicht.",
        ],
        ["h2", "Empfänger und Übermittlung in die USA"],
        [
          "p",
          "Die Seite und die Datenbank laufen beim Hosting-Anbieter Railway Corporation (USA), der die Daten in unserem Auftrag verarbeitet. Dabei können Daten in die USA übermittelt werden. Grundlage sind die Standardvertragsklauseln der Europäischen Kommission in der [Auftragsverarbeitungsvereinbarung von Railway](https://railway.com/legal/dpa). An andere Stellen werden keine Daten weitergegeben.",
        ],
        ["h2", "Cookies und Speicher im Browser"],
        [
          "p",
          "Die Seite setzt keine Cookies und lädt keine Schriften oder Skripte von fremden Servern. Im Speicher deines Browsers liegen nur die gewählte Sprache, dein Sitzungsschlüssel, ein Merker, dass du hier schon ein Konto hast, ein Merker, dass du den Hinweis zum Startbildschirm ausgeblendet hast, und eine Kopie der Seitendateien, damit sich die Seite wie eine App und auch ohne Netz öffnet. Das ist für den Betrieb technisch notwendig.",
        ],
        ["h2", "Anmeldung mit Google"],
        [
          "p",
          "Die Anmeldung mit Google ist freiwillig; du kannst ein Konto auch mit E-Mail und Passwort anlegen. Erst wenn du auf „Weiter mit Google“ tippst, leitet dich dein Browser zu Google weiter (für Nutzer in Europa: Google Ireland Limited). Google erfährt dabei, dass du dich auf dieser Seite anmeldest, und verarbeitet Daten nach seinen eigenen Regeln. Google bestätigt uns deine E-Mail-Adresse und die Kennnummer deines Google-Kontos; Namen und Bild fragen wir nicht ab, dein Passwort erfahren wir nie. Gespeichert wird nur die E-Mail-Adresse, wie bei der Registrierung mit Passwort. Während der Anmeldung liegt im Browser ein kurzlebiger Merker für diesen Versuch, der bei der Rückkehr gelöscht wird. Vorher wird nichts von Google in die Seite geladen.",
        ],
        ["h2", "Teilen"],
        [
          "p",
          "Die Schaltflächen zum Teilen sind gewöhnliche Links. Erst wenn du eine antippst, öffnet sich der jeweilige Dienst, zum Beispiel WhatsApp oder Instagram, und verarbeitet Daten nach seinen eigenen Regeln.",
        ],
        ["h2", "Speicherdauer"],
        [
          "p",
          "Deine Daten bleiben gespeichert, solange dein Konto besteht. Du kannst dein Konto mit allen Einträgen jederzeit selbst löschen: nach der Anmeldung unter „Konto löschen“. Die Daten werden dann sofort aus der Datenbank entfernt. Wird das Projekt beendet, werden alle Daten gelöscht.",
        ],
        ["h2", "Deine Rechte"],
        [
          "p",
          `Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch. Deine Einwilligung kannst du jederzeit widerrufen, indem du dein Konto löschst oder an [${o.email}](mailto:${o.email}) schreibst; die Verarbeitung bis dahin bleibt rechtmäßig.`,
        ],
        [
          "p",
          "Du kannst dich außerdem bei der Österreichischen Datenschutzbehörde beschweren: Barichgasse 40–42, 1030 Wien, [dsb.gv.at](https://www.dsb.gv.at).",
        ],
        ["h2", "Freiwilligkeit und Alter"],
        [
          "p",
          "Die Teilnahme ist freiwillig. Die Rangliste kannst du auch ohne Konto ansehen; für eigene Einträge brauchst du ein Konto mit E-Mail-Adresse und Passwort. Ein Konto kannst du ab 14 Jahren selbst anlegen. Wer jünger ist, braucht die Zustimmung der Eltern.",
        ],
        ["p", "Stand: Jänner 2027."],
      ],
    },
  }),
};

export const legalLanguages = Object.keys(documents);
export const legalText = (lang, operator = OPERATOR) => documents[lang](operator);

const paths = { imprint: "/impressum", privacy: "/datenschutz" };

// Cijela stranica: bez skripti, isti stil kao ostatak.
export function legalPage(kind, lang, operator = OPERATOR) {
  const text = legalText(lang, operator);
  const doc = text[kind];
  const body = doc.blocks
    .map(([tag, value]) =>
      tag === "ul"
        ? `<ul>${value.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`
        : `<${tag}>${inline(value)}</${tag}>`,
    )
    .join("\n      ");
  const current = (on) => (on ? ' aria-current="page"' : "");
  const switcher = legalLanguages
    .map(
      (code) =>
        `<a href="${paths[kind]}?lang=${code}" lang="${code}"${current(code === lang)}>${code.toUpperCase()}</a>`,
    )
    .join("");
  const links = Object.keys(paths)
    .map(
      (key) =>
        `<a href="${paths[key]}?lang=${lang}"${current(key === kind)}>${escape(text.labels[key])}</a>`,
    )
    .join("");
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#163f39" />
  <meta name="robots" content="noindex" />
  <title>${escape(doc.title)} – Ramazan 2027</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/style.css" />
</head>
<body>
  <div class="legal">
    <header>
      <a class="brand" href="/?lang=${lang}" aria-label="${escape(text.labels.home)}"><span class="arabic" lang="ar" dir="rtl">رمضان</span> 2027</a>
      <nav>${switcher}</nav>
    </header>
    <main>
      <h1>${escape(doc.title)}</h1>
      ${body}
    </main>
    <footer class="legal-links">
      <a href="/?lang=${lang}">${escape(text.labels.home)}</a>${links}
    </footer>
  </div>
</body>
</html>
`;
}
