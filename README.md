# Nur — takmičenje u učenju Kur’ana

Samostalna aplikacija za prijatelje. Koristi Node.js 22+, Express i zasebnu PostgreSQL bazu. Nema koraka za izgradnju klijenta.

## Lokalno pokretanje

U direktoriju `quran-takmicenje` pokreni sljedeće naredbe uz vlastitu adresu prazne baze.

```sh
npm ci
npm test
DATABASE_URL=postgresql://user:password@localhost:5432/nur PORT=3000 npm start
```

Otvori http://localhost:3000. Pri pokretanju se automatski kreiraju tabele `qt_people` i `qt_entries`. Testovi koriste ugrađeni PostgreSQL (PGlite) u memoriji.

## Railway

1. Kreiraj novi Railway projekat i dodaj PostgreSQL servis.
2. Dodaj novi servis iz GitHub repozitorija. Odaberi granu koja sadrži aplikaciju (`main` nakon spajanja PR-a).
3. U postavkama novog web servisa postavi **Root Directory** na `quran-takmicenje`, **Start Command** na `npm start` i **Healthcheck Path** na `/health`.
4. U **Variables** dodaj `DATABASE_URL` kao referencu na istoimenu varijablu novog PostgreSQL servisa, npr. `${{Postgres.DATABASE_URL}}`. Railway postavlja `PORT`.
5. U **Networking** odaberi **Generate Domain**, pokreni deploy i provjeri da `/health` vraća HTTP 200 i `{"ok":true}`. Dijeli samo HTTPS link s grupom.

Koristi jednu instancu. Ograničenja su u memoriji (20 unosa ili brisanja po osobi u minuti, 60 prijava po IP adresi u minuti). Za Railway javnu domenu aplikacija pretpostavlja jedan posrednički server.

## Pravila i privatnost

Prijava je moguća i prije početka. Unosi vrijede od 15.12.2026. u 00:00 do 30.12.2026. u 00:00 (isključivo), Europe/Vienna. U ponoć svi izjednačeni na vrhu dobijaju pobjedu. Dani bez čitanja ne donose pobjede. Dnevni rekord uključuje i današnji zbir.

Svako s linkom vidi imena i rezultate. Preporučuju se nadimci. Uzrast se ne prikazuje drugim učesnicima. Tajni ključ je u localStorage preglednika, a u bazi je samo njegov SHA-256 sažetak. Nema oporavka nakon brisanja podataka preglednika ili promjene uređaja.
