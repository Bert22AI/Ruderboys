# Bootshaus – gemeinsam rudern

## Auf diesem PC ausprobieren

`Rudern starten.cmd` doppelklicken (auf dem Mac: `Rudern starten (Mac).command`). Die App öffnet sich im Browser (Chrome oder Edge nehmen). Das schwarze Fenster offen lassen, solange du ruderst.

## Mit Freunden rudern

Die App muss dafür einmal ins Internet, denn Bluetooth funktioniert im Browser nur über `https`:

1. https://app.netlify.com/drop öffnen und diesen Ordner hineinziehen. Ein kostenloses Konto behält die Adresse dauerhaft.
2. Die angezeigte Adresse an alle schicken. Es ist immer dieselbe.
3. Auf der Startseite steht oben, wer gerade auf dem Wasser ist. Namen eingeben und **Mitrudern** (oder **Losrudern**, wenn noch niemand da ist).


Wer die Adresse kennt, sieht die Namen und kann mitfahren. Unter sich bleibt ihr mit **Eigener Raum mit Code**: Raum öffnen und den Link verschicken. Beim Ausprobieren auf dem eigenen PC gibt es einen getrennten Treffpunkt, dort triffst du die anderen nicht.

Jeder andere Webspace mit `https` geht genauso, es sind nur normale Dateien.

## Concept2 verbinden

1. Am PM5 **Connect** antippen. ErgData und andere Apps vorher schließen.
2. In der App **Verbinden** und im Browserfenster den PM5 auswählen.
3. Losrudern. Pulsgurte, die mit dem PM5 gekoppelt sind, werden mit angezeigt.

| Gerät | Browser |
|---|---|
| Windows, Mac, Android | Chrome oder Edge |
| iPhone, iPad | App „Bluefy“ (Safari kann kein Bluetooth) |

Firefox und Safari können mitfahren, aber kein Rudergerät verbinden.

## Concept2-Logbuch

Erscheint auf der Startseite, sobald es bei Netlify eingerichtet ist.

1. **Verbinden** und bei Concept2 anmelden, am besten vor dem Rudern.
2. Rudern und **Verlassen** antippen. Die App fragt, ob sie das Training eintragen soll.
3. Im Logbuch-Profil kann jeder Garmin Connect, Strava und andere verbinden. Neue Trainings gibt Concept2 dann selbst weiter.

Eingetragen werden Strecke, Zeit, Schlagzahl, Puls und jeder Schlag, als ein Training vom Betreten bis zum Verlassen des Raums. Fahrten unter 100 m und Probefahrten zählen nicht. Klappt das Eintragen nicht, bleibt das Training im Browser gespeichert.

### Einmal einrichten

1. Mit einem Konto auf https://log-dev.concept2.com (Testumgebung) im API-Key-Portal eine Anwendung anlegen. Rücksprungadresse (Redirect URI): `https://glowing-malabi-89fd7f.netlify.app/logbuch/fertig`
2. Bei Netlify im Projekt unter **Environment variables** eintragen: `C2_CLIENT_ID` und `C2_CLIENT_SECRET`. Das Secret gehört nur dorthin, nie in den Code, auf GitHub oder in einen Chat.
3. Die Seite bei Netlify neu veröffentlichen, erst dann gelten die Werte.
4. Mit einem Testkonto ausprobieren. Bis zur Freigabe zeigt die Startseite nur einen Hinweis ohne Knopf; zum Testen die Seite mit `?logbuchtest` am Ende der Adresse öffnen. Danach Concept2 um Freigabe bitten (ranking@concept2.com).
5. Nach der Freigabe ID und Secret des echten Logbuchs eintragen, dazu `C2_LOGBUCH` mit dem Wert `echt`, und neu veröffentlichen.

## Gewässer

| Gewässer | Strecke |
|---|---|
| Bergsee | erfunden, endlos geradeaus |
| Großer Woog, Darmstadt | Rundkurs, rund 614 m |
| Steinbrücker Teich, Darmstadt | Rundkurs, rund 498 m |
| Niedernberger See mit Honisch Beach | Rundkurs, rund 2.270 m |

- Wer als Erstes losfährt, wählt das Gewässer für alle.
- Ufer, Inseln, Wege, Wald und Häuser stammen aus OpenStreetMap. Höhen, Fassaden und einzelne Bäume sind teils geschätzt, Sprungturm, Strandbar und Leihboote sind frei gestaltet.
- Das Boot steuert selbst. Auf jeder Bahn zählen gleich viele Meter, außen liegen ist also kein Nachteil.
- Die Karte oben links zeigt alle Boote und deine Runde.

## Gefährte

Rennboot, Gummiente, Luftmatratze, Einhorn oder Badewanne. Auswahl auf der Startseite oder unterwegs über den Knopf **Gefährt**. Das ändert nur das Aussehen, alle sind gleich schnell.

## Gut zu wissen

- **Ansicht:** Ego (du blickst wie im echten Boot nach hinten, der Spiegel zeigt voraus), Verfolger, Begleitboot. Taste `V`. Ziehen dreht den Blick, Doppelklick setzt zurück.
- **Licht:** Morgen, Tag, Abend. Taste `L`.
- **Rennen:** Jeder im Raum kann starten. Alle beginnen gemeinsam bei null.
- **Zur Gruppe aufschließen** erscheint beim freien Rudern, wenn du mehr als 60 m zurückliegst.
- Die Knöpfe verschwinden nach sechs Sekunden und kommen bei Mausbewegung oder Berührung zurück.
- Am Treffpunkt und in jedem Raum ist Platz für acht Boote, Tempoboote mitgezählt.

## Technik

Zum Rudern gibt es keinen eigenen Server. Die Browser verbinden sich direkt (WebRTC), dabei sehen die Teilnehmer technisch die IP-Adressen der anderen. Nur für das Finden des Raums dient der öffentliche Dienst von PeerJS. Manche Firmennetze blockieren solche Verbindungen.

Nur das Concept2-Logbuch braucht einen kleinen Serverteil bei Netlify (`netlify/functions/logbuch.mjs`). Er speichert nichts: Die Anmeldung liegt verschlüsselt als Cookie im Browser des Ruderers.

`js/erg.js` PM5 und Simulation, `js/room.js` Räume, `js/world.js` Himmel, Wasser und Bergsee, `js/see.js` echte Seen und Rundkurs, `js/seen-daten.js` Kartendaten, `js/formen.js` Helfer, `js/boat.js` Boot und Ruderer, `js/gefaehrte.js` Ente, Luftmatratze, Einhorn und Badewanne, `js/logbuch.js` Training aufzeichnen und eintragen, `js/main.js` Ablauf und Anzeige.

Kartendaten: © OpenStreetMap-Mitwirkende, Lizenz ODbL, https://www.openstreetmap.org/copyright
