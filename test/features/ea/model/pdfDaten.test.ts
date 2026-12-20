import { describe, expect, it } from 'bun:test';
import { baueEaPdfDaten } from '@/features/ea/model/pdfDaten';

describe('baueEaPdfDaten', () => {
  it('baut aus übergebenen Zeilen (Benutzer-Vorschau) und filtert auf den Exportmonat', () => {
    const daten = baueEaPdfDaten({
      monat: 3,
      jahr: 2026,
      vorgabenU: {} as never,
      vorgabenGeld: {} as never,
      tabellen: {
        EA: [
          { _id: 'a', Tag: '15.03.2026', Dauer: '01:00', Taetigkeit: 'X', Entgeltgruppe: '305' },
          { _id: 'b', Tag: '02.04.2026', Dauer: '02:00', Taetigkeit: 'Y', Entgeltgruppe: '305' },
        ],
      },
    });
    expect(daten.Daten.EA).toEqual([{ Tag: '15.03.2026', Dauer: '01:00', Taetigkeit: 'X', Entgeltgruppe: '305' }]);
  });
});
