import { describe, expect, it } from 'bun:test';
import type { Feld, Spalte, SonderZeileZelle, Zeile } from '@otto-kirchheim/nebengeld-shared';
import { datenPlatzhalter, sonderZeileZelleWert, wert, zeilenFuerUeber, type Kontext } from '@/shared/lib/pdf/wert';

const seiteZeilen: Zeile[] = [{ betrag: 10 }, { betrag: 5 }];
const bisherZeilen: Zeile[] = [{ betrag: 100 }, { betrag: 50 }];
const alleZeilen: Zeile[] = [...bisherZeilen, ...seiteZeilen];
/** Fester Erzeugungstag, damit `{heute}` und das Unterschriftsdatum reproduzierbar sind. */
const HEUTE = new Date(2026, 7, 16);
const kontext: Kontext = {
  $seite: { haupt: seiteZeilen },
  $bisher: { haupt: bisherZeilen },
  $laufend: { haupt: [...bisherZeilen, ...seiteZeilen] },
  $alle: { haupt: alleZeilen },
  seite: 2,
  seiten: 3,
  heute: HEUTE,
  listen: {},
  digitaleSignatur: false,
};

describe('wert', () => {
  it('liest einen Direktwert aus den Daten', () => {
    const f: Feld = { x: 0, y: 0, size: 10 };
    expect(wert(f, 'name', { name: 'Max' }, kontext)).toBe('Max');
  });

  it('formatiert einen Direktwert, wenn format gesetzt ist', () => {
    const f: Feld = { x: 0, y: 0, size: 10, format: '#.##0,00 €' };
    expect(wert(f, 'betrag', { betrag: 1234.5 }, kontext)).toBe('1.234,50 €');
  });

  it('Array-Direktwert ohne format wird wie `liste` zusammengefügt statt roh gejoint (generischer Fallback)', () => {
    // Für VorgabenU.Pers.OE reicht dieser generische Fallback NICHT -- die hat eine eigene,
    // striktere Schreibweise, siehe FORMAT.oe in shared/tests/formular/aggregatoren.test.ts.
    const f: Feld = { x: 0, y: 0, size: 10 };
    expect(wert(f, 'zulagen', { zulagen: ['NZ', 'SoZ', ''] }, kontext)).toBe('NZ / SoZ');
  });

  it('OE-Direktwert mit format: oe in kanonischer Schreibweise (User-Fund)', () => {
    const f: Feld = { x: 0, y: 0, size: 10, format: '@oe' };
    expect(wert(f, 'oe', { oe: ['V', 'IW', 'MI', 'N', 'KSL', 'IL', '03'] }, kontext)).toBe('V.IW-MI-N-KSL-IL 03');
  });

  it('Boolean-Direktwert ohne format wird Ja/Nein statt englischem true/false', () => {
    const f: Feld = { x: 0, y: 0, size: 10 };
    expect(wert(f, 'aktiv', { aktiv: true }, kontext)).toBe('Ja');
    expect(wert(f, 'aktiv', { aktiv: false }, kontext)).toBe('Nein');
  });

  it('liefert leeren String für fehlende/null-Werte', () => {
    const f: Feld = { x: 0, y: 0, size: 10 };
    expect(wert(f, 'fehlt', {}, kontext)).toBe('');
    expect(wert(f, 'x', { x: null }, kontext)).toBe('');
  });

  it('fester text schlägt den Datenpfad -- Beschriftung der Übertragszeile', () => {
    const f: Feld = { x: 0, y: 0, size: 10, text: 'Übertrag' };
    expect(wert(f, 'name', { name: 'Max' }, kontext)).toBe('Übertrag');
  });

  describe('Platzhalter im festen Text', () => {
    it('{seite}/{seiten} liefern die Seitenzahlen -- so entsteht die Seitenzahl-Zelle', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: 'Seite {seite} von {seiten}' };
      expect(wert(f, 'egal', {}, kontext)).toBe('Seite 2 von 3');
    });

    it('{seite-1} liefert die Vorseite -- "Übertrag von Seite 1" auf Seite 2', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: 'Übertrag von Seite {seite-1}' };
      expect(wert(f, 'egal', {}, kontext)).toBe('Übertrag von Seite 1');
    });

    it('Leerzeichen im Versatz sind erlaubt und {seite + 1} zeigt auf die Folgeseite', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: '{seite - 1} / {seite + 1}' };
      expect(wert(f, 'egal', {}, kontext)).toBe('1 / 3');
    });

    it('der Versatz gilt auch für die Gesamtzahl ({seiten-1})', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: 'noch {seiten-1} Blatt' };
      expect(wert(f, 'egal', {}, kontext)).toBe('noch 2 Blatt');
    });

    it('nur ganzzahliger Versatz -- alles andere bleibt ein Datenpfad und damit leer', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: 'A{seite*2}B{seite-1.5}C' };
      expect(wert(f, 'egal', {}, kontext)).toBe('ABC');
    });

    it('beliebige Datenpfade sind ebenfalls als Platzhalter nutzbar', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: 'Zulagen {Monat}/{Jahr} für {p.Vorname}' };
      expect(wert(f, 'egal', { Monat: 3, Jahr: 2026, p: { Vorname: 'Max' } }, kontext)).toBe('Zulagen 3/2026 für Max');
    });

    it('unbekannte Platzhalter werden zu leerem Text, nicht roh ins PDF übernommen', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: 'A{gibtsNicht}B' };
      expect(wert(f, 'egal', {}, kontext)).toBe('AB');
    });

    it('Text ohne Platzhalter bleibt unverändert', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: 'Übertrag' };
      expect(wert(f, 'egal', {}, kontext)).toBe('Übertrag');
    });

    describe('optionales Format ({Pfad:Format})', () => {
      it('erzwingt liste statt roh gejointem Array', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: 'Zulagen: {zulagen:@liste}' };
        expect(wert(f, 'egal', { zulagen: ['NZ', 'SoZ', ''] }, kontext)).toBe('Zulagen: NZ / SoZ');
      });

      it('erzwingt oe für die kanonische Organisationseinheit-Schreibweise (User-Fund: liste zerstört sie)', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: '{oe:@oe}' };
        expect(wert(f, 'egal', { oe: ['V', 'IW', 'MI', 'N', 'KSL', 'IL', '03'] }, kontext)).toBe('V.IW-MI-N-KSL-IL 03');
      });

      it('erzwingt ein Format, das vom Standard-Fallback abweicht (Zahl als Währung)', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: '{betrag:#.##0,00 €}' };
        expect(wert(f, 'egal', { betrag: 1234.5 }, kontext)).toBe('1.234,50 €');
      });

      it('{heute:DD.MM.} überschreibt das sonst feste DD.MM.YYYY', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: 'Stand: {heute:DD.MM.}' };
        expect(wert(f, 'egal', {}, kontext)).toBe('Stand: 16.08.');
      });

      it('{heute} ohne Format ist DD.MM.YYYY', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: '{heute}' };
        expect(wert(f, 'egal', {}, kontext)).toBe('16.08.2026');
      });

      it('Format mit Doppelpunkt: getrennt wird am ersten', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: 'ab {Beginn:HH:mm} Uhr' };
        expect(wert(f, 'egal', { Beginn: '2026-08-16T07:05:00' }, kontext)).toBe('ab 07:05 Uhr');
      });

      it('Text neben dem Platzhalter: {Tag:00}. Tag', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: '{Tag:00}. Tag' };
        expect(wert(f, 'egal', { Tag: 5 }, kontext)).toBe('05. Tag');
      });

      it('altes oder mehrdeutiges Format wird ignoriert (Altbestand)', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: '{betrag:waehrung} {zeit:HH:00}' };
        expect(wert(f, 'egal', { betrag: 5, zeit: '07:05' }, kontext)).toBe('5 07:05');
      });

      it('unbekannter Formatname wird ignoriert, Pfad bleibt über den Standard-Fallback nutzbar', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: '{zulagen:gibtsNicht}' };
        expect(wert(f, 'egal', { zulagen: ['NZ', 'SoZ'] }, kontext)).toBe('NZ / SoZ');
      });

      it('ohne Format bleibt das bisherige Verhalten (Standard-Fallback)', () => {
        const f: Feld = { x: 0, y: 0, size: 10, text: '{zulagen}' };
        expect(wert(f, 'egal', { zulagen: ['NZ', 'SoZ'] }, kontext)).toBe('NZ / SoZ');
      });
    });
  });

  describe('datenPlatzhalter', () => {
    it('schneidet den :Format-Teil ab, damit die Testdaten-Vorschau den Pfad noch findet', () => {
      expect(datenPlatzhalter('OE: {VorgabenU.Pers.OE:@oe}, Stand {heute:DD.MM.}')).toEqual(['VorgabenU.Pers.OE']);
    });

    it('liefert Pfade ohne Format unverändert', () => {
      expect(datenPlatzhalter('{Nachname}, {Vorname}')).toEqual(['Nachname', 'Vorname']);
    });
  });

  describe('Datum neben der Unterschrift (letztesDatum)', () => {
    function mitZeilen(tage: string[]): Kontext {
      const zeilen: Zeile[] = tage.map(Tag => ({ Tag }));
      return { ...kontext, $alle: { haupt: zeilen } };
    }

    const feld: Feld = {
      x: 0,
      y: 0,
      size: 10,
      format: 'DD.MM.YYYY',
      berechnet: { op: 'letztesDatum', ueber: '$alle', feld: 'Tag', maxTage: 14 },
    };

    it('nimmt den jüngsten Eintrag, wenn er innerhalb der Frist liegt', () => {
      // Reihenfolge bewusst unsortiert -- es zählt der jüngste Wert, nicht der letzte der Liste.
      expect(wert(feld, 'egal', {}, mitZeilen(['2026-08-05', '2026-08-10', '2026-08-07']))).toBe('10.08.2026');
    });

    it('fällt auf heute zurück, wenn der jüngste Eintrag älter als die Frist ist', () => {
      expect(wert(feld, 'egal', {}, mitZeilen(['2026-03-01', '2026-03-05']))).toBe('16.08.2026');
    });

    it('Grenzfall: genau am letzten Tag der Frist zählt noch der Eintrag', () => {
      expect(wert(feld, 'egal', {}, mitZeilen(['2026-08-02']))).toBe('02.08.2026');
    });

    it('fällt auf heute zurück, wenn es gar keine Zeilen gibt', () => {
      expect(wert(feld, 'egal', {}, mitZeilen([]))).toBe('16.08.2026');
    });

    it('ohne Frist bleibt es immer beim letzten Eintrag, egal wie alt', () => {
      const ohneFrist: Feld = { ...feld, berechnet: { op: 'letztesDatum', ueber: '$alle', feld: 'Tag' } };
      expect(wert(ohneFrist, 'egal', {}, mitZeilen(['2020-01-02']))).toBe('02.01.2020');
    });

    it('{heute} im festen Text liefert denselben Erzeugungstag', () => {
      const textFeld: Feld = { x: 0, y: 0, size: 10, text: 'Musterstadt, den {heute}' };
      expect(wert(textFeld, 'egal', {}, kontext)).toBe('Musterstadt, den 16.08.2026');
    });

    describe('nurBeiSignatur (Unterschriftsdatum nur ohne explizite "Digital"-Wahl)', () => {
      const nurBeiUnterschrift: Feld = { ...feld, nurBeiSignatur: true };

      it('bleibt leer bei explizit gewählter digitaler Signatur', () => {
        expect(wert(nurBeiUnterschrift, 'egal', {}, { ...kontext, digitaleSignatur: true })).toBe('');
      });

      it('zeigt den Wert normal, wenn eine Unterschrift gezeichnet wurde', () => {
        expect(wert(nurBeiUnterschrift, 'egal', {}, { ...kontext, digitaleSignatur: false })).toBe('16.08.2026');
      });

      it('zeigt den Wert auch OHNE Unterschrift normal (z.B. für eine Unterschrift auf Papier) -- nur "Digital" unterdrückt', () => {
        expect(wert(nurBeiUnterschrift, 'egal', {}, { ...kontext, digitaleSignatur: false })).toBe('16.08.2026');
      });

      it('ohne nurBeiSignatur bleibt das Feld von digitaleSignatur unberührt', () => {
        expect(wert(feld, 'egal', {}, { ...kontext, digitaleSignatur: true })).toBe('16.08.2026');
      });
    });
  });

  it('summiert über $alle (Gesamtsumme des Dokuments, unabhängig von der Seite)', () => {
    const f: Feld = {
      x: 0,
      y: 0,
      size: 10,
      format: '#.##0,00 €',
      berechnet: { op: 'summe', ueber: '$alle', feld: 'betrag' },
    };
    expect(wert(f, 'gesamt', {}, kontext)).toBe('165,00 €');
  });

  describe('Summe je Zulagen-Spaltenplatz (Berechnet.liste, EZ-Erschwerniszulagen)', () => {
    // Platz 0 -> Code 811, Platz 1 -> Code 818 (Reihenfolge des ersten Vorkommens, wie
    // listenBelegung() sie ermitteln würde) -- die Summe muss demselben Platz folgen wie die
    // Spaltenüberschrift, nicht einem beim Konfigurieren fest gewählten Code.
    const zeilen: Zeile[] = [
      { Zulagen: [{ Typ: '811', Wert: 30 }] },
      {
        Zulagen: [
          { Typ: '811', Wert: 15 },
          { Typ: '818', Wert: 999 },
        ],
      },
    ];
    const erschwernisGruppe = { quelle: 'Zulagen', schluessel: 'Typ', wert: 'Wert' };
    const listenKontext: Kontext = {
      ...kontext,
      $alle: { haupt: zeilen },
      listen: { haupt: { gruppen: { erschwernis: erschwernisGruppe }, belegung: { erschwernis: ['811', '818'] } } },
    };
    const daten = { VorgabenGeld: { B: 2 } };

    it('summiert nur den am Platz aufgelösten Code -- andere Codes in derselben Liste bleiben außen vor', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        berechnet: { op: 'summe', ueber: '$alle', liste: { tabelle: 'haupt', gruppe: 'erschwernis', index: 0 } },
      };
      expect(wert(f, 'egal', daten, listenKontext)).toBe('45');
    });

    it('ein anderer Platz derselben Gruppe summiert einen anderen Code (818 statt 811)', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        berechnet: { op: 'summe', ueber: '$alle', liste: { tabelle: 'haupt', gruppe: 'erschwernis', index: 1 } },
      };
      expect(wert(f, 'egal', daten, listenKontext)).toBe('999');
    });

    it('art: "summeGeld" rechnet über geldwertZulagenCode in Euro um (Platz 0 -> Code 811 = paymentHint B)', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        format: '#.##0,00 €',
        berechnet: {
          op: 'summe',
          ueber: '$alle',
          liste: { tabelle: 'haupt', gruppe: 'erschwernis', index: 0, art: 'summeGeld' },
        },
      };
      // 45 Minuten -> auf 1 Stunde gerundet, mal Satz B (2) = 2,00 €.
      expect(wert(f, 'egal', daten, listenKontext)).toBe('2,00 €');
    });

    it('art: "bereinigt" rundet auf volle Stunden statt in Euro umzurechnen', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        berechnet: {
          op: 'summe',
          ueber: '$alle',
          liste: { tabelle: 'haupt', gruppe: 'erschwernis', index: 0, art: 'bereinigt' },
        },
      };
      // 45 Minuten -> auf 1 Stunde gerundet.
      expect(wert(f, 'egal', daten, listenKontext)).toBe('1');
    });

    it('unbelegter Platz (weniger vorkommende Codes als Spalten): leere Zelle statt einer 0', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        berechnet: { op: 'summe', ueber: '$alle', liste: { tabelle: 'haupt', gruppe: 'erschwernis', index: 5 } },
      };
      expect(wert(f, 'egal', daten, listenKontext)).toBe('');
    });

    it('unbekannte Tabelle/Gruppe (keine Auflösung im Kontext) ergibt 0 statt eines Absturzes', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        berechnet: { op: 'summe', ueber: '$alle', liste: { tabelle: 'gibtsNicht', gruppe: 'erschwernis', index: 0 } },
      };
      expect(wert(f, 'egal', daten, listenKontext)).toBe('0');
    });
  });

  describe('Gesamtsumme über eine Listen-Gruppe (Berechnet.liste ohne index)', () => {
    // Zwei Codes derselben Gruppe (811 = Minuten/paymentHint B, 040 = Fahrentschädigung/Stück) --
    // jeder Eintrag wird mit seinem EIGENEN Code umgerechnet, nicht mit dem eines Platzes.
    const zeilen: Zeile[] = [
      {
        Zulagen: [
          { Typ: '811', Wert: 60 },
          { Typ: '040', Wert: 3 },
        ],
      },
      { Zulagen: [{ Typ: '811', Wert: 120 }] },
    ];
    const erschwernisGruppe = { quelle: 'Zulagen', schluessel: 'Typ', wert: 'Wert' };
    const listenKontext: Kontext = {
      ...kontext,
      $alle: { haupt: zeilen },
      listen: { haupt: { gruppen: { erschwernis: erschwernisGruppe }, belegung: { erschwernis: ['811'] } } },
    };
    const daten = { VorgabenGeld: { B: 2, Fahrentsch: 6.65 } };

    it('art: "summeGeld" summiert ALLE Einträge der Gruppe, jeder mit seinem eigenen Code -- nicht auf einen Platz beschränkt', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        format: '#.##0,00 €',
        berechnet: {
          op: 'summe',
          ueber: '$alle',
          liste: { tabelle: 'haupt', gruppe: 'erschwernis', art: 'summeGeld' },
        },
      };
      // 811: (Std(60)=1 + Std(120)=2) * 2 = 6,00 -- 040: 3 * 6,65 = 19,95 -- zusammen 25,95.
      expect(wert(f, 'egal', daten, listenKontext)).toBe('25,95 €');
    });

    it('art: "bereinigt" summiert die Std.-Umrechnung, Stück-Codes tragen 0 statt eines Absturzes bei', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        berechnet: {
          op: 'summe',
          ueber: '$alle',
          liste: { tabelle: 'haupt', gruppe: 'erschwernis', art: 'bereinigt' },
        },
      };
      // 811: Std(60)=1 + Std(120)=2 = 3 -- 040 (Fahrentschädigung, Stück) trägt 0 bei.
      expect(wert(f, 'egal', daten, listenKontext)).toBe('3');
    });

    it('ohne art (Default "summe") summiert die rohen Werte aller Codes zusammen', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        berechnet: { op: 'summe', ueber: '$alle', liste: { tabelle: 'haupt', gruppe: 'erschwernis' } },
      };
      // 60 + 3 + 120 = 183, roh -- mischt hier Minuten und Stück, liegt in der Verantwortung der Konfiguration.
      expect(wert(f, 'egal', daten, listenKontext)).toBe('183');
    });

    it('unbekannte Tabelle/Gruppe ergibt 0 statt eines Absturzes', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        berechnet: {
          op: 'summe',
          ueber: '$alle',
          liste: { tabelle: 'gibtsNicht', gruppe: 'erschwernis', art: 'summeGeld' },
        },
      };
      expect(wert(f, 'egal', daten, listenKontext)).toBe('0');
    });

    it('keine Zeile trägt eine Zulagenart -> leere Zelle statt einer 0', () => {
      const leererKontext: Kontext = { ...listenKontext, $alle: { haupt: [{ Zulagen: [] }, {}] } };
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        format: '#.##0,00 €',
        berechnet: {
          op: 'summe',
          ueber: '$alle',
          liste: { tabelle: 'haupt', gruppe: 'erschwernis', art: 'summeGeld' },
        },
      };
      expect(wert(f, 'egal', daten, leererKontext)).toBe('');
    });
  });

  describe('zeilenFuerUeber (Zeilen einer Sonderzeile, auf eine Tabelle eingegrenzt)', () => {
    it('$alle liefert nur die Zeilen der angegebenen Tabelle, andere Tabellen bleiben außen vor', () => {
      const k: Kontext = { ...kontext, $alle: { haupt: [{ betrag: 1 }, { betrag: 2 }], andere: [{ betrag: 100 }] } };
      expect(zeilenFuerUeber('$alle', 'haupt', k)).toEqual([{ betrag: 1 }, { betrag: 2 }]);
    });

    it('$seite/$bisher/$laufend funktionieren genauso, eingegrenzt auf die Tabelle', () => {
      const k: Kontext = { ...kontext, $seite: { haupt: [{ betrag: 9 }], andere: [{ betrag: 1 }] } };
      expect(zeilenFuerUeber('$seite', 'haupt', k)).toEqual([{ betrag: 9 }]);
    });

    it('kein reservierter Bezug (kein "$"-Präfix) liefert leeres Array -- Sonderzeilen kennen keinen Datenpfad-Bezug', () => {
      expect(zeilenFuerUeber('Daten.irgendwas', 'haupt', kontext)).toEqual([]);
    });
  });

  describe('sonderZeileZelleWert (Kopf-/Summenzeile über mehrere Spalten, siehe SonderZeile)', () => {
    // Platz 0 -> Code 811 (Minuten, paymentHint B), Platz 1 -> Code 040 (Fahrentschädigung, Stück).
    const zeilen: Zeile[] = [
      { Zulagen: [{ Typ: '811', Wert: 60 }] },
      {
        Zulagen: [
          { Typ: '811', Wert: 30 },
          { Typ: '040', Wert: 2 },
        ],
      },
    ];
    const erschwernisGruppe = { quelle: 'Zulagen', schluessel: 'Typ', wert: 'Wert' };
    const listenKontext: Kontext = {
      ...kontext,
      listen: { haupt: { gruppen: { erschwernis: erschwernisGruppe }, belegung: { erschwernis: ['811', '040'] } } },
    };
    const daten = { VorgabenGeld: { B: 2, Fahrentsch: 6.65 } };
    const spaltePlatz0: Spalte = {
      key: 'ez1',
      x: 0,
      size: 8,
      listenPlatz: { gruppe: 'erschwernis', index: 0 },
      label: 'Erschwernis 1',
    };
    const spaltePlatz1: Spalte = { key: 'ez2', x: 0, size: 8, listenPlatz: { gruppe: 'erschwernis', index: 1 } };
    const spaltePlain: Spalte = { key: 'Datum', x: 0, size: 8, label: 'Datum' };

    it('art kopf MIT listenPlatz: dynamischer Code wie Feld.listenKopf', () => {
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'kopf' };
      expect(sonderZeileZelleWert(zelle, spaltePlatz0, 'haupt', zeilen, daten, listenKontext)).toBe('811');
    });

    it('art kopf OHNE listenPlatz: Spalte.label als literaler Text', () => {
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'kopf' };
      expect(sonderZeileZelleWert(zelle, spaltePlain, 'haupt', zeilen, daten, listenKontext)).toBe('Datum');
    });

    it('art summe OHNE listenPlatz: normale Spaltensumme (OPS.summe), auch ohne Zulagen-Bezug nutzbar', () => {
      const spalteZahl: Spalte = { key: 'Anzahl', x: 0, size: 8 };
      const rows: Zeile[] = [{ Anzahl: 3 }, { Anzahl: 4 }];
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'summe' };
      expect(sonderZeileZelleWert(zelle, spalteZahl, 'haupt', rows, daten, listenKontext)).toBe('7');
    });

    it('art summe bei einer Ankreuz-Spalte (wenn): zählt die Zeilen, die die Bedingung erfüllen', () => {
      const spalteAnkreuz: Spalte = { key: '', x: 0, size: 8, wenn: { feld: 'Status', werte: ['aktiv'], dann: '1' } };
      const rows: Zeile[] = [{ Status: 'aktiv' }, { Status: 'inaktiv' }, { Status: 'aktiv' }];
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'summe' };
      expect(sonderZeileZelleWert(zelle, spalteAnkreuz, 'haupt', rows, daten, listenKontext)).toBe('2');
    });

    it('art summe MIT listenPlatz: nur der am Platz aufgelöste Code wird summiert', () => {
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'summe' };
      expect(sonderZeileZelleWert(zelle, spaltePlatz0, 'haupt', zeilen, daten, listenKontext)).toBe('90');
    });

    it('art bereinigt: Minuten-Code gerundet auf volle Stunden', () => {
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'bereinigt' };
      expect(sonderZeileZelleWert(zelle, spaltePlatz0, 'haupt', zeilen, daten, listenKontext)).toBe('1');
    });

    it('art bereinigt: Stück-Code zeigt "-" statt einer Zahl', () => {
      const zelle: SonderZeileZelle = { spaltenIndex: 1, art: 'bereinigt' };
      expect(sonderZeileZelleWert(zelle, spaltePlatz1, 'haupt', zeilen, daten, listenKontext)).toBe('-');
    });

    it('art summeGeld: Geldwert-Umrechnung wie Berechnet.liste.geldwert', () => {
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'summeGeld', format: '#.##0,00 €' };
      // Summe 90 Minuten -> 1 Std. (angefangene Stunde zählt erst über 30 Minuten), mal Satz B (2) = 2,00 €.
      expect(sonderZeileZelleWert(zelle, spaltePlatz0, 'haupt', zeilen, daten, listenKontext)).toBe('2,00 €');
    });

    it('unbelegter Platz (Spalte trägt keine Zulagenart) -> leere Zelle statt einer 0', () => {
      const spaltePlatz9: Spalte = { key: 'ez9', x: 0, size: 8, listenPlatz: { gruppe: 'erschwernis', index: 9 } };
      const zelle: SonderZeileZelle = { spaltenIndex: 9, art: 'summe' };
      expect(sonderZeileZelleWert(zelle, spaltePlatz9, 'haupt', zeilen, daten, listenKontext)).toBe('');
    });

    it('gar keine Zulagen-Gruppe in der Tabelle -> 0 (kaputte Konfiguration, keine fehlende Eingabe)', () => {
      const spalteFremd: Spalte = { key: 'x', x: 0, size: 8, listenPlatz: { gruppe: 'gibtsNicht', index: 0 } };
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'summe' };
      expect(sonderZeileZelleWert(zelle, spalteFremd, 'haupt', zeilen, daten, listenKontext)).toBe('0');
    });

    it('Format-Override pro Zelle schlägt Spalte.format', () => {
      const spalteMitFormat: Spalte = { ...spaltePlatz0, format: '#.##0' };
      const zelle: SonderZeileZelle = { spaltenIndex: 0, art: 'summeGeld', format: '#.##0,00 €' };
      expect(sonderZeileZelleWert(zelle, spalteMitFormat, 'haupt', zeilen, daten, listenKontext)).toBe('2,00 €');
    });
  });

  describe('zusammengesetzte Felder über Platzhalter im festen Text', () => {
    const daten = { p: { Nachname: 'Mustermann', Vorname: 'Max' } };

    it('verbindet mehrere Datenpfade -- für den einfachen Fall ohne Leerteile-Filter', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: '{p.Nachname}, {p.Vorname}' };
      expect(wert(f, 'egal', daten, kontext)).toBe('Mustermann, Max');
    });

    it('anders als quellen bleibt bei einem leeren Platzhalter die Trennzeichen-Lücke stehen', () => {
      const f: Feld = { x: 0, y: 0, size: 10, text: '{p.Adress1} / {p.Ort}' };
      expect(wert(f, 'egal', { p: { Adress1: '', Ort: '12345 Berlin' } }, kontext)).toBe(' / 12345 Berlin');
    });
  });

  describe('zusammengesetzte Felder (quellen + trenner)', () => {
    const daten = {
      p: { Nachname: 'Mustermann', Vorname: 'Max', Adress1: 'Bahnweg 1', Adress2: '', Ort: '12345 Berlin' },
    };

    it('verbindet mehrere Datenpfade mit dem konfigurierten Trenner', () => {
      const f: Feld = { x: 0, y: 0, size: 10, quellen: ['p.Nachname', 'p.Vorname'], trenner: ', ' };
      expect(wert(f, 'egal', daten, kontext)).toBe('Mustermann, Max');
    });

    it('überspringt leere und fehlende Teile, statt doppelte Trennzeichen zu hinterlassen', () => {
      const f: Feld = { x: 0, y: 0, size: 10, quellen: ['p.Adress1', 'p.Adress2', 'p.fehlt', 'p.Ort'], trenner: ' / ' };
      expect(wert(f, 'egal', daten, kontext)).toBe('Bahnweg 1 / 12345 Berlin');
    });

    it('ohne trenner wird mit Leerzeichen verbunden', () => {
      const f: Feld = { x: 0, y: 0, size: 10, quellen: ['p.Vorname', 'p.Nachname'] };
      expect(wert(f, 'egal', daten, kontext)).toBe('Max Mustermann');
    });

    it('das Format gilt für jeden Teil einzeln (z.B. zwei Datumswerte als Zeitraum)', () => {
      const f: Feld = { x: 0, y: 0, size: 10, quellen: ['von', 'bis'], trenner: ' - ', format: 'DD.MM.YYYY' };
      expect(wert(f, 'egal', { von: '2026-03-01', bis: '2026-03-05' }, kontext)).toBe('01.03.2026 - 05.03.2026');
    });

    it('quellen schlagen berechnet, aber nicht den festen text', () => {
      const beides: Feld = { x: 0, y: 0, size: 10, text: 'fest', quellen: ['p.Vorname'] };
      expect(wert(beides, 'egal', daten, kontext)).toBe('fest');
    });

    it('leere Quellenliste ergibt einen leeren String, keinen Absturz', () => {
      const f: Feld = { x: 0, y: 0, size: 10, quellen: [], trenner: ', ' };
      expect(wert(f, 'egal', daten, kontext)).toBe('');
    });
  });

  describe('wenn (bedingter Feldinhalt, Dokumentebene)', () => {
    it('zeigt "dann", wenn ein Datenpfad einen der gewählten Werte hat', () => {
      const f: Feld = { x: 0, y: 0, size: 10, wenn: { feld: 'p.TB', werte: ['Beamter'], dann: 'X' } };
      expect(wert(f, 'egal', { p: { TB: 'Beamter' } }, kontext)).toBe('X');
      expect(wert(f, 'egal', { p: { TB: 'Tarifkraft' } }, kontext)).toBe('');
    });

    it('werte akzeptiert direkt boolean statt des bereich-Umwegs {von:1,bis:2} (z.B. Wohnung8bis14)', () => {
      const f: Feld = { x: 0, y: 0, size: 10, wenn: { feld: 'aktiv', werte: [true], dann: 'X' } };
      expect(wert(f, 'egal', { aktiv: true }, kontext)).toBe('X');
      expect(wert(f, 'egal', { aktiv: false }, kontext)).toBe('');
    });

    it('bereich prüft von einschließlich bis ausschließlich', () => {
      const f: Feld = { x: 0, y: 0, size: 10, wenn: { feld: 'km', bereich: { von: 5, bis: 20 }, dann: 'X' } };
      expect(wert(f, 'egal', { km: 5 }, kontext)).toBe('X');
      expect(wert(f, 'egal', { km: 20 }, kontext)).toBe('');
      expect(wert(f, 'egal', { km: 4.9 }, kontext)).toBe('');
    });

    it('berechnet prüft eine Aggregation über Zeilen statt eines Datenpfads', () => {
      const f: Feld = {
        x: 0,
        y: 0,
        size: 10,
        wenn: {
          berechnet: { op: 'summe', ueber: '$alle', feld: 'betrag' },
          bereich: { von: 1, bis: 1000 },
          dann: 'Nachzahlung',
        },
      };
      expect(wert(f, 'egal', {}, kontext)).toBe('Nachzahlung');
    });
  });

  it('summiert über $seite (Zwischensumme der aktuellen Seite)', () => {
    const f: Feld = {
      x: 0,
      y: 0,
      size: 10,
      format: '#.##0,00 €',
      berechnet: { op: 'summe', ueber: '$seite', feld: 'betrag' },
    };
    expect(wert(f, 'zwischensumme', {}, kontext)).toBe('15,00 €');
  });

  it('summiert über $laufend (Übertrag + diese Seite) und NICHT über das ganze Dokument', () => {
    // Eigener Kontext: `$alle` enthält zusätzlich Zeilen einer FOLGEseite. Nur so unterscheiden
    // sich laufende Summe und Gesamtsumme -- in der gemeinsamen Fixture wären sie zufällig gleich.
    const spaeter: Zeile[] = [{ betrag: 1000 }];
    const mitFolgeseite: Kontext = {
      ...kontext,
      $laufend: { haupt: [...bisherZeilen, ...seiteZeilen] },
      $alle: { haupt: [...bisherZeilen, ...seiteZeilen, ...spaeter] },
    };
    const f: Feld = {
      x: 0,
      y: 0,
      size: 10,
      format: '#.##0,00 €',
      berechnet: { op: 'summe', ueber: '$laufend', feld: 'betrag' },
    };
    const gesamt: Feld = { ...f, berechnet: { op: 'summe', ueber: '$alle', feld: 'betrag' } };

    // Vorseiten 150,00 plus diese Seite 15,00 = 165,00; die Gesamtsumme liegt bei 1.165,00.
    expect(wert(f, 'zwischenstand', {}, mitFolgeseite)).toBe('165,00 €');
    expect(wert(gesamt, 'gesamt', {}, mitFolgeseite)).toBe('1.165,00 €');
  });

  it('summiert über $bisher (Übertrag der vorherigen Seiten)', () => {
    const f: Feld = {
      x: 0,
      y: 0,
      size: 10,
      format: '#.##0,00 €',
      berechnet: { op: 'summe', ueber: '$bisher', feld: 'betrag' },
    };
    expect(wert(f, 'uebertrag', {}, kontext)).toBe('150,00 €');
  });

  it('$bisher ist leer auf der ersten Seite -- Übertrag ist 0', () => {
    const leererKontext: Kontext = {
      $seite: { haupt: seiteZeilen },
      $bisher: {},
      $laufend: { haupt: seiteZeilen },
      $alle: { haupt: seiteZeilen },
      seite: 1,
      seiten: 1,
      heute: HEUTE,
      listen: {},
      digitaleSignatur: false,
    };
    const f: Feld = {
      x: 0,
      y: 0,
      size: 10,
      format: '#.##0,00 €',
      berechnet: { op: 'summe', ueber: '$bisher', feld: 'betrag' },
    };
    expect(wert(f, 'uebertrag', {}, leererKontext)).toBe('0,00 €');
  });

  it('summiert über einen Datenpfad (nicht $seite/$bisher)', () => {
    const f: Feld = {
      x: 0,
      y: 0,
      size: 10,
      format: '#.##0,00 €',
      berechnet: { op: 'summe', ueber: 'zeilen', feld: 'betrag' },
    };
    const daten = { zeilen: [{ betrag: 7 }, { betrag: 3 }] };
    expect(wert(f, 'gesamt', daten, kontext)).toBe('10,00 €');
  });

  it('anzahl und max funktionieren über $seite', () => {
    const anzahl: Feld = { x: 0, y: 0, size: 10, berechnet: { op: 'anzahl', ueber: '$seite' } };
    const max: Feld = { x: 0, y: 0, size: 10, berechnet: { op: 'max', ueber: '$seite', feld: 'betrag' } };
    expect(wert(anzahl, 'n', {}, kontext)).toBe('2');
    expect(wert(max, 'm', {}, kontext)).toBe('10');
  });

  describe('Aggregation über mehrere Tabellen (Berechnet.tabellen)', () => {
    const mehrTabellenKontext: Kontext = {
      ...kontext,
      $alle: { a: [{ betrag: 1 }, { betrag: 2 }], b: [{ betrag: 10 }], c: [{ betrag: 100 }] },
    };
    const summeFeld = (tabellen?: string[]): Feld => ({
      x: 0,
      y: 0,
      size: 10,
      berechnet: { op: 'summe', ueber: '$alle', feld: 'betrag', tabellen },
    });

    it('ohne tabellen laufen die Zeilen aller Tabellen zusammen', () => {
      expect(wert(summeFeld(undefined), 'x', {}, mehrTabellenKontext)).toBe('113');
    });

    it('mit einer Tabelle zählen nur deren Zeilen', () => {
      expect(wert(summeFeld(['a']), 'x', {}, mehrTabellenKontext)).toBe('3');
    });

    it('mit mehreren Tabellen laufen deren Zeilen zusammen, andere bleiben außen vor', () => {
      expect(wert(summeFeld(['a', 'c']), 'x', {}, mehrTabellenKontext)).toBe('103');
    });

    it('leeres tabellen-Array verhält sich wie keine Angabe', () => {
      expect(wert(summeFeld([]), 'x', {}, mehrTabellenKontext)).toBe('113');
    });

    it('unbekannte Tabelle in tabellen liefert dafür 0 Zeilen, andere zählen weiter', () => {
      expect(wert(summeFeld(['a', 'gibtsNicht']), 'x', {}, mehrTabellenKontext)).toBe('3');
    });
  });

  describe('listenKopf (Überschrift dynamischer Spalten)', () => {
    const gruppe = { quelle: 'Zulagen', schluessel: 'Typ', wert: 'Wert', auswahl: ['811', '820'] };
    const mitListen: Kontext = {
      ...kontext,
      listen: { haupt: { gruppen: { ez: gruppe }, belegung: { ez: ['811', '820'] } } },
    };

    it('zeigt den Schlüssel, der auf dem Platz gelandet ist', () => {
      const f: Feld = { x: 0, y: 0, size: 8, listenKopf: { tabelle: 'haupt', gruppe: 'ez', index: 1 } };
      expect(wert(f, 'kopf1', {}, mitListen)).toBe('820');
    });

    it('nimmt den hinterlegten Kurztext statt des Schlüssels', () => {
      const mitText: Kontext = {
        ...kontext,
        listen: {
          haupt: {
            gruppen: { ez: { ...gruppe, beschriftungen: { '811': 'Erschütterung' } } },
            belegung: { ez: ['811'] },
          },
        },
      };
      const f: Feld = { x: 0, y: 0, size: 8, listenKopf: { tabelle: 'haupt', gruppe: 'ez', index: 0 } };
      expect(wert(f, 'kopf1', {}, mitText)).toBe('Erschütterung');
    });

    it('bleibt leer für unbelegte Plätze und unbekannte Tabellen', () => {
      const leer: Feld = { x: 0, y: 0, size: 8, listenKopf: { tabelle: 'haupt', gruppe: 'ez', index: 5 } };
      const fremd: Feld = { x: 0, y: 0, size: 8, listenKopf: { tabelle: 'gibtsNicht', gruppe: 'ez', index: 0 } };
      expect(wert(leer, 'kopf6', {}, mitListen)).toBe('');
      expect(wert(fremd, 'kopf1', {}, mitListen)).toBe('');
    });
  });
});

describe('Feld-Bedingung: Zahl gegen Text und offene Grenze', () => {
  const feld = (wenn: NonNullable<Feld['wenn']>): Feld => ({ x: 0, y: 0, size: 10, wenn });

  it('kreuzt ein Zahlenfeld über Werte-Liste und halb offenen Bereich an', () => {
    expect(wert(feld({ feld: 'Monat', werte: ['3'], dann: 'X' }), 'k', { Monat: 3 }, kontext)).toBe('X');
    expect(wert(feld({ feld: 'Monat', bereich: { von: 3, bis: '' }, dann: 'X' }), 'k', { Monat: 4 }, kontext)).toBe(
      'X',
    );
  });
});
