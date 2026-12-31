# Nur — takmičenje u učenju Kur’ana

Samostalna aplikacija za prijatelje. Koristi Node.js 22+, Express i zasebnu PostgreSQL bazu. Nema koraka za izgradnju klijenta.

## Lokalno pokretanje

U direktoriju `quran-takmicenje` pokreni sljedeće naredbe uz vlastitu adresu prazne baze.

```sh
npm ci
npm test
DATABASE_URL=postgresql://user:password@localhost:5432/nur PORT=3000 npm start
```

Otvori http://localhost:3000. Pri pokretanju se automatski kreiraju ili dopunjuju tabele `qt_people`, `qt_entries` i `qt_sessions`. Testovi koriste ugrađeni PostgreSQL (PGlite) u memoriji.

## Prijava na više uređaja

Novi učesnici biraju korisničko ime i lozinku. Ako već imaš profil, u pregledniku u kojem je sačuvan `nurToken` otvori **Prijava s drugog uređaja** i postavi korisničko ime i lozinku. Svi dosadašnji unosi ostaju na istom profilu.

Na drugom uređaju odaberi **Prijava**. Rezultate možeš pogledati i nakon završetka takmičenja. **Odjava** vrijedi samo za trenutni preglednik. Sačuvaj lozinku jer nema oporavka lozinke.

## Railway

1. Kreiraj novi Railway projekat i dodaj PostgreSQL servis.
2. Dodaj novi servis iz GitHub repozitorija. Odaberi granu koja sadrži aplikaciju (`main` nakon spajanja PR-a).
3. U postavkama novog web servisa postavi **Root Directory** na `quran-takmicenje`, **Start Command** na `npm start` i **Healthcheck Path** na `/health`.
4. U **Variables** dodaj `DATABASE_URL` kao referencu na istoimenu varijablu novog PostgreSQL servisa, npr. `${{Postgres.DATABASE_URL}}`. Railway postavlja `PORT`.
5. U **Networking** odaberi **Generate Domain**, pokreni deploy i provjeri da `/health` vraća HTTP 200 i `{"ok":true}`. Dijeli samo HTTPS link s grupom.

Koristi jednu instancu. Ograničenja su u memoriji. Po osobi je dozvoljeno 20 unosa ili brisanja u minuti. Po IP adresi je dozvoljeno 60 registracija u minuti te po 15 pokušaja prijave i postavljanja pristupnih podataka u 15 minuta. Za Railway javnu domenu aplikacija pretpostavlja jedan posrednički server.

## Pravila i privatnost

Prijava je moguća i prije početka. Unosi vrijede od 15.12.2026. u 00:00 do 30.12.2026. u 00:00 (isključivo), Europe/Vienna. U ponoć svi izjednačeni na vrhu dobijaju pobjedu. Dani bez čitanja ne donose pobjede. Dnevni rekord uključuje i današnji zbir.

Svako s linkom vidi imena i rezultate. Preporučuju se nadimci. Uzrast i korisničko ime se ne prikazuju drugim učesnicima. Preglednik čuva `nurToken` u `localStorage`. Baza čuva samo SHA-256 sažetak tokena i scrypt sažetak lozinke s nasumičnom soli.
