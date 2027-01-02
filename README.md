# Priprema za ramazan 2027

Aplikacija u kojoj učesnici svaki dan upisuju proučene stranice Kur’ana, da ramazan dočekaju s navikom učenja, i prate anonimnu rang-listu. Dostupna je na bosanskom i njemačkom jeziku. Koristi Node.js 22+, Express i PostgreSQL. Klijent nema korak izgradnje.

## Ramazan

- Stranica odbrojava dane do prvog dana posta: **8. februara 2027.** Datum i prvi dan Bajrama (9. marta 2027.) su po takvimu i stoje u `quran-takmicenje/competition.js` (`RAMADAN`, `EID`). Ako se zvanični datum promijeni, mijenja se samo tu.
- „Put do ramazana” ima po jedan krug za svaki dan od 1. januara do prvog dana posta, s Mjesecom kakav je te večeri. Dan s upisom je zlatan.
- „Niz dana” broji dane zaredom s upisom. Današnji dan ga ne prekida dok ne prođe bez upisa.
- U ramazanu stranica pokazuje koji je dan posta, a upisivanje se nastavlja i poslije njega.

## Dijeljenje

- Dio „Pozovi druge” pokazuje poruku koja se šalje i dugmad za WhatsApp, Telegram, Instagram, Facebook, X, LinkedIn, e-mail i kopiranje linka. Na telefonu se dodaju Viber, Messenger, SMS i sistemsko dijeljenje.
- Instagram nema dijeljenje linkom, pa dugme kopira poruku i otvara Instagram. Za story i status stranica crta sliku s brojem dana do ramazana, koja se može podijeliti ili preuzeti.
- Ikone mreža su iz zbirke Simple Icons (CC0).
- Link nosi jezik (`?lang=bs` ili `?lang=de`), pa su naslov i opis u pregledu poruke na tom jeziku. Sliku pregleda daje `quran-takmicenje/public/og.png`.

## Pravila

- Upisuje se od 1.1.2027., mjesec po mjesec. Dan i mjesec računaju se po vremenu u Beču (Europe/Vienna).
- Važan je samo broj stranica. Ne mora se učiti redom niti završiti hatma: iste stranice mogu se učiti više puta, i svaki put se broje.
- Može se upisati više puta dnevno, a posljednji današnji unos može se poništiti. Stranica ne spominje nikakvu granicu; u kodu postoji samo tiha gornja granica po danu (`PAGES`), protiv greške u kucanju.
- **Dnevna pobjeda:** u ponoć je dobija svako ko tog dana ima najviše stranica. Dan bez unosa nema pobjednika.
- **Mjesečna pobjeda:** kad mjesec završi, dobija je svako ko u njemu ima najviše stranica. Izjednačeni dijele pobjedu.
- **Pobjednik godine:** kad godina završi, isto vrijedi za cijelu godinu.

## Prijava preko Googlea

- Uz email i lozinku postoji dugme „Nastavi preko Googlea”. Vodi na Google i vraća na stranicu s Googleovom potvrdom emaila; na stranicu se ne učitava ništa Googleovo.
- Server potvrdu provjerava sam (`google.js`): Googleov potpis, da je izdana ovoj stranici, da nije istekla i da pripada baš tom pokušaju prijave. Jedna potvrda otvara najviše jednu prijavu.
- Ko već ima nalog s tim emailom, ulazi u njega. Novi nalog nastaje tek uz pristanak i nema lozinku.
- Uključuje se javnom oznakom stranice kod Googlea (OAuth Client ID, vrsta „Web application”): u `google.js` ili varijablom `GOOGLE_CLIENT_ID`. Bez nje dugmeta nema. Tajni ključ (client secret) se ne koristi.
- Kod Googlea pod „Authorized redirect URIs” mora stajati tačna adresa stranice s kosom crtom na kraju, npr. `https://ramadan-2027-production.up.railway.app/`.

## Aplikacija na početnom ekranu

- Stranica se može dodati na početni ekran iPhonea i Androida i tada se otvara u svom prozoru, bez adresne trake.
- `/manifest.webmanifest?lang=bs|de` daje ime i ikone na jeziku stranice; ikone su u `public/icons/`, a za iPhone `public/apple-touch-icon.png`.
- Gdje preglednik sam nudi dodavanje, stranica pokazuje dugme; inače kratku uputu za iPhone ili Android. „Ne sada” je sakriva.
- `public/sw.js` uvijek prvo pita mrežu, a sačuvanu kopiju fajlova koristi samo kad mreže nema. Odgovori `/api/` se nikad ne čuvaju.

## Impressum i izjava o privatnosti

- `/impressum` i `/datenschutz` (i `/privatnost`) su gotove stranice na njemačkom i bosanskom (`?lang=bs`). Linkovi stoje na izboru jezika i u dnu stranice.
- Tekstovi i podaci o vlasniku stranice su u `quran-takmicenje/legal.js`. Test ne prolazi ako ime, mjesto ili email vlasnika nisu upisani.
- Ako se promijeni hosting, obrada podataka ili vlasnik, treba ispraviti i te tekstove.

## Nalog i privatnost

- Registracija i prijava idu preko emaila i lozinke. Email se ne potvrđuje i služi kao korisničko ime, pa se isti nalog koristi na svakom uređaju.
- Lozinka se ne može vratiti, jer aplikacija ne šalje poruke.
- Nalog se otvara samo uz izričit pristanak (kućica pri registraciji), jer se iz naloga vidi da neko uči Kur’an. Vrijeme pristanka se čuva. Raniji nalozi pristanak daju pri prvom otvaranju; bez njega nema novih upisa.
- „Obriši nalog” odmah briše nalog, prijave i sve upise. Traži lozinku.
- „Učesnici” su svi registrovani, i oni koji još ništa nisu upisali. Lista pokazuje one s upisom. Završeni mjesec i arhiva broje one koji su tada upisivali.
- Rang-lista je anonimna. Odgovor servera sadrži samo brojeve: svoj red vidiš kao „Ti”, a ostali su „Anonimni korisnik”. Email i ime drugih učesnika nikad ne izlaze iz baze.
- Preglednik čuva `nurToken` i odabrani jezik u `localStorage`. Baza čuva SHA-256 sažetak tokena i scrypt sažetak lozinke s nasumičnom soli.

## Jezik

Pri prvom otvaranju prikazuju se naslov na oba jezika, broj dana do ramazana i izbor jezika (Bosanski ili Deutsch). Izbor se pamti i može se promijeniti u zaglavlju. Link s `?lang=de` ili `?lang=bs` preskače izbor. Svi tekstovi su u `quran-takmicenje/public/i18n.js`, a test provjerava da oba jezika imaju iste ključeve.

## Lokalno pokretanje

Aplikacija je u folderu `quran-takmicenje/`.

```sh
cd quran-takmicenje
npm ci
npm test
DATABASE_URL=postgresql://user:password@localhost:5432/nur PORT=3000 npm start
```

Otvori http://localhost:3000. Testovi koriste ugrađeni PostgreSQL (PGlite) u memoriji.

## Baza i arhiva prvog takmičenja

Pri pokretanju se tabele `qt_people`, `qt_sessions` i `qt_entries` kreiraju ili dopunjuju. Ništa se ne briše.

- Unosi prvog takmičenja (15.–29.12.2026.) dobijaju kolonu `date` i ostaju u bazi kao arhiva. Stara kolona `day` ostaje netaknuta.
- Novo takmičenje računa samo unose od 1.1.2027., pa svi kreću od nule.
- Arhivu u izboru prikaza vide samo njeni učesnici, i to bez imena.
- Raniji nalozi i dalje rade: prijava prihvata i staro korisničko ime, a profil vezan samo za preglednik može postaviti email i lozinku.

## Railway

1. U Railway projektu treba postojati PostgreSQL servis.
2. Web servis poveži s ovim repozitorijem i granom koja sadrži aplikaciju.
3. **Root Directory** je `quran-takmicenje`, **Start Command** je `npm start`, a **Healthcheck Path** je `/health`.
4. U **Variables** dodaj `DATABASE_URL` kao referencu na PostgreSQL servis, npr. `${{Postgres.DATABASE_URL}}`. Railway postavlja `PORT`.
5. Nakon deploya provjeri da `/health` vraća HTTP 200 i `{"ok":true}`.

Koristi jednu instancu, jer su ograničenja i kratka memorija rang-liste u procesu. Po osobi je dozvoljeno 20 unosa ili brisanja u minuti. Po IP adresi je dozvoljeno 60 registracija u minuti i 15 neuspjelih prijava u 15 minuta.

## Fontovi

Vollkorn, Lexend i podskup fonta Amiri nalaze se u `quran-takmicenje/public/fonts` pod licencom SIL Open Font License 1.1 (`OFL.txt` u istom folderu). Stranica ne učitava ništa s drugih servera.
