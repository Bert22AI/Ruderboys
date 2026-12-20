# Bootshaus – gemeinsam rudern

## Auf diesem PC ausprobieren

`Rudern starten.cmd` doppelklicken. Die App öffnet sich im Browser (Chrome oder Edge nehmen). Das schwarze Fenster offen lassen, solange du ruderst.

## Mit Freunden rudern

Die App muss dafür einmal ins Internet, denn Bluetooth funktioniert im Browser nur über `https`:

1. https://app.netlify.com/drop öffnen und diesen Ordner hineinziehen. Ein kostenloses Konto behält die Adresse dauerhaft.
2. Die angezeigte Adresse öffnen, Namen eingeben, **Raum öffnen**.
3. **Link kopieren** und verschicken. Der Link lässt sich jedes Mal wieder verwenden.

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

## Gewässer

| Gewässer | Strecke |
|---|---|
| Bergsee | erfunden, endlos geradeaus |
| Großer Woog, Darmstadt | Rundkurs, rund 614 m |
| Steinbrücker Teich, Darmstadt | Rundkurs, rund 498 m |
| Niedernberger See mit Honisch Beach | Rundkurs, rund 2.270 m |

- Wer den Raum öffnet, wählt das Gewässer für alle.
- Ufer, Inseln, Wege, Wald und Häuser stammen aus OpenStreetMap. Höhen, Fassaden und einzelne Bäume sind teils geschätzt, Sprungturm, Strandbar und Leihboote sind frei gestaltet.
- Das Boot steuert selbst. Auf jeder Bahn zählen gleich viele Meter, außen liegen ist also kein Nachteil.
- Die Karte oben links zeigt alle Boote und deine Runde.

## Gefährte

Rennboot, Gummiente, Luftmatratze oder Einhorn. Auswahl auf der Startseite oder unterwegs über den Knopf **Gefährt**. Das ändert nur das Aussehen, alle sind gleich schnell.

## Gut zu wissen

- **Ansicht:** Ego (du blickst wie im echten Boot nach hinten, der Spiegel zeigt voraus), Verfolger, Begleitboot. Taste `V`. Ziehen dreht den Blick, Doppelklick setzt zurück.
- **Licht:** Morgen, Tag, Abend. Taste `L`.
- **Rennen:** Jeder im Raum kann starten. Alle beginnen gemeinsam bei null.
- **Zur Gruppe aufschließen** erscheint beim freien Rudern, wenn du mehr als 60 m zurückliegst.
- Die Knöpfe verschwinden nach sechs Sekunden und kommen bei Mausbewegung oder Berührung zurück.
- Ein Raum fasst acht Boote, Tempoboote mitgezählt.

## Technik

Es gibt keinen eigenen Server. Die Browser verbinden sich direkt (WebRTC), dabei sehen die Teilnehmer technisch die IP-Adressen der anderen. Nur für das Finden des Raums dient der öffentliche Dienst von PeerJS. Manche Firmennetze blockieren solche Verbindungen.

`js/erg.js` PM5 und Simulation, `js/room.js` Räume, `js/world.js` Himmel, Wasser und Bergsee, `js/see.js` echte Seen und Rundkurs, `js/seen-daten.js` Kartendaten, `js/formen.js` Helfer, `js/boat.js` Boot und Ruderer, `js/gefaehrte.js` Ente, Luftmatratze und Einhorn, `js/main.js` Ablauf und Anzeige.

Kartendaten: © OpenStreetMap-Mitwirkende, Lizenz ODbL, https://www.openstreetmap.org/copyright
