# Bootshaus: Hinweise für Claude

Browser-App zum gemeinsamen Rudern mit Concept2 PM5. Oberfläche, Kommentare und Antworten auf Deutsch. Die Nutzer sind keine Entwickler: einfach erklären.

## Grundlagen

- Statische Seite, kein Build-Schritt. Einzige Ausnahme ist die Netlify-Funktion für das Concept2-Logbuch. ES-Module mit Importmap in `index.html`; three.js, PeerJS und Schriften kommen vom CDN.
- Lokal starten: `Rudern starten.cmd` (ruft `start.ps1` auf, http://localhost:8123), auf dem Mac `Rudern starten (Mac).command` (Python-Webserver, gleiche Adresse). Der Windows-Server kennt nur .html, .js, .mjs, .css, .png und .vrm; neue Dateitypen in `$types` in `start.ps1` ergänzen, sonst fehlen sie nur unter Windows. Netlify-Funktionen laufen lokal nicht.
- Bluetooth braucht https oder localhost und Chrome oder Edge.

## Dateien

- `js/main.js`: Ablauf, Anzeige, Kamera, Rennen, Startseite
- `js/erg.js`: PM5 über Web Bluetooth (`PM5`) und Simulation (`SimErg`)
- `js/room.js`: Räume über WebRTC. Wer zuerst da ist, vermittelt; fällt er weg, übernimmt ein anderer. Höchstens acht Boote. Normal fahren alle am gemeinsamen Treffpunkt (`MAIN_ROOM`, lokal ein eigener zum Testen), Räume mit Code sind die Zusatzoption. `Watch` zeigt auf der Startseite, wer am Treffpunkt ist, ohne mitzufahren
- `js/world.js`: Himmel, Wasser, Licht und die gerade Strecke „Bergsee“
- `js/see.js`: echte Seen mit Rundkurs, `js/seen-daten.js`: erzeugte Kartendaten, nicht von Hand ändern
- `js/boat.js`: Einer und Ruderer mit Animation, `js/gefaehrte.js`: Ente, Luftmatratze, Einhorn, Badewanne. Neue Gefährte in `CRAFTS` eintragen und in `buildCraft` bauen, die Auswahl ergänzt sich von selbst
- `js/formen.js`: gemeinsame Helfer
- `js/anime.js`: Anime-Stil (Zwei-Ton-Licht, Umrisse, Farben), umschaltbar über `ANIME.value` (Knopf „Stil“, Taste S)
- `js/figur.js`: sechs Varianten der VRoid-Figur `models/ernie.vrm` (Anzugfarbe, Haare, Kappe, Locken); Bilder für die Auswahl in `models/figuren/`. Jede Figur im Raum nur einmal (`FIGURES` in `room.js`)
- `js/gags.js`: Angler im Kahn, Bierkisten, schräge Schilder, nur im Anime-Stil
- `js/logbuch.js`: Training aufzeichnen (`Recorder`) und eintragen, `netlify/functions/logbuch.mjs`: Anmeldung und Upload zu Concept2 (API: https://log.concept2.com/developers/documentation/)

## Regeln, die leicht kaputtgehen

- Orte immer über `world.pose(meter, bahn, eigeneMeter, ziel)` holen. Am Bergsee bleibt das eigene Boot bei z = 0 und die Welt zieht vorbei, auf echten Seen steht die Welt fest.
- Ein Boot fährt nach −Z, der Ruderer blickt nach +Z. Tiere werden in `gefaehrte.js` mit dem Kopf nach +Z gebaut und in `boat.js` gedreht.
- Die Figur rudert nur bei echten Schlägen. Der PM5 meldet nach dem Aufhören weiter die letzte Schlagzahl, darum die Ruheerkennung in `erg.js`.
- Alles, was von anderen Browsern kommt, in `room.js` bereinigen (`cleanMember`, `cleanState`, `cleanRace`). Neue Felder dort ergänzen, sonst kommen sie nicht an.
- Das Logbuch bleibt unsichtbar, solange `/logbuch/status` fehlt oder `bereit: false` meldet. Ohne `C2_LOGBUCH=echt` geht alles an die Testumgebung von Concept2. Das Client Secret steht nur bei Netlify.
- Ins Logbuch kommen nur Werte vom PM5, nie aus der Simulation. Neue Felder in `cleanWorkout` ergänzen. Die Summe der Abschnitte muss Strecke und Zeit ergeben.
- Auf jeder Bahn zählen gleich viele Meter. Gefährte ändern nur das Aussehen.
- Der Hinweis „© OpenStreetMap-Mitwirkende“ muss bei echten Seen sichtbar bleiben.
- Ziel sind 60 Bilder pro Sekunde auf einfacher Notebook-Grafik. Wasserspiegelung und Rückspiegel zeichnen die Szene mehrfach.
- Knopf „Grafik“ (Taste G, `POWER` in `main.js`): „Leise“ ist voreingestellt und zeichnet 30 Bilder pro Sekunde bei geringerer Schärfe, damit Lüfter und Akku geschont werden, „Flüssig“ 60. Boote ab etwa 95 m Abstand bekommen die einfache Figur, Schatten werfen nur Boote unter 14 m (`setDistance` in `boat.js`).

## Vor dem Hochladen prüfen

Startseite, alle Gewässer, alle drei Ansichten, schmales Handyformat und ein Rennen mit zwei Fenstern im selben Raum. Das Repository ist öffentlich: keine Passwörter, Schlüssel oder privaten Daten ablegen.
