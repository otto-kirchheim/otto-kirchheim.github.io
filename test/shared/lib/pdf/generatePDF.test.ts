import { saveAs } from 'file-saver';
import { beforeEach, describe, expect, it, vi } from 'bun:test';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import type { IVorgabenGeld, IVorgabenU } from '@/shared/types';
import Storage from '@/shared/lib/storage/Storage'; // Import Storage directly
import '@/app/features';
import generatePDF from '@/shared/lib/pdf/generatePDF';
import { splitOeInput } from '@/shared/lib/ressource/oeLevels';
import tableToArray from '@/shared/lib/ressource/tableToArray';
import { VorgabenGeldMock, VorgabenUMock } from '@test/mockData';

// --- Mocks ---

vi.mock('file-saver', () => ({
  saveAs: vi.fn(),
}));

vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({
  createSnackBar: vi.fn(),
}));

vi.mock('@/shared/lib/ressource/tableToArray', () => ({
  default: vi.fn(),
}));

// Use vi.hoisted to ensure mock functions are available when mock factories run
const { mockSetLoading, mockClearLoading, mockButtonDisable, mockLadeUndErzeugePdf, mockSignaturDialog } = (
  vi as typeof vi & { hoisted: <T>(factory: () => T) => T }
).hoisted(() => {
  return {
    mockSetLoading: vi.fn(),
    mockClearLoading: vi.fn(),
    mockButtonDisable: vi.fn(),
    mockLadeUndErzeugePdf: vi.fn(),
    mockSignaturDialog: vi.fn(),
  };
});

// Mock individual utility files directly
vi.mock('@/shared/ui/button-loading/setLoading', () => ({ default: mockSetLoading }));
vi.mock('@/shared/ui/button-loading/clearLoading', () => ({ default: mockClearLoading }));
vi.mock('@/shared/ui/button-loading/buttonDisable', () => ({ default: mockButtonDisable }));
vi.mock('@/shared/lib/pdf/ladeFormular', () => ({
  ladeUndErzeugePdf: mockLadeUndErzeugePdf,
}));
vi.mock('@/shared/lib/pdf/signaturDialog', () => ({
  signaturDialog: mockSignaturDialog,
}));

// --- Test Suite ---

describe('generatePDF utility', () => {
  let button: HTMLButtonElement;

  const mockVorgabenU: IVorgabenU = VorgabenUMock;
  const mockVorgabenGeld: IVorgabenGeld = VorgabenGeldMock;
  // `Name` gibt es in IPers nicht, generatePDF.ts setzt es nur fürs PDF-VorgabenU zusammen; `OE`
  // wandelt generatePDF.ts vom Freitext-Profilfeld in das Array-Format der PDF-Pipeline um.
  const erwartetePers = {
    ...mockVorgabenU.Pers,
    OE: splitOeInput(mockVorgabenU.Pers.OE),
    Name: `${mockVorgabenU.Pers.Nachname}, ${mockVorgabenU.Pers.Vorname}`,
  };

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks();
    localStorage.clear();

    // Setup DOM elements
    document.body.innerHTML = `
            <button id="btnDownloadB"></button>
        `;
    button = document.getElementById('btnDownloadB') as HTMLButtonElement;

    // Setup default mock returns
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2026);
    Storage.set('VorgabenGeld', mockVorgabenGeld);
    Storage.set('VorgabenU', mockVorgabenU);
    (tableToArray as ReturnType<typeof vi.fn>).mockReturnValue([]);

    // Phase 9 (EA): kein Signatur-Dialog standardmäßig, `build()`-Ergebnis als Dummy-Bytes.
    mockSignaturDialog.mockResolvedValue({ digital: false });
    mockLadeUndErzeugePdf.mockResolvedValue(new Uint8Array([1, 2, 3]));
  });

  it('fragt nach einem Abmelden beim Signaturdialog nichts mehr ab und lädt nichts herunter', async () => {
    Storage.set('Benutzer', 'alt');
    mockSignaturDialog.mockImplementation(async () => {
      localStorage.clear();
      return { digital: false };
    });

    await generatePDF(button, 'B');

    expect(mockLadeUndErzeugePdf).not.toHaveBeenCalled();
    expect(saveAs).not.toHaveBeenCalled();
    expect(mockClearLoading).toHaveBeenCalledWith('btnDownloadB');
  });

  it('lädt das PDF nach einem Benutzerwechsel während der Erzeugung nicht herunter', async () => {
    mockLadeUndErzeugePdf.mockImplementation(async () => {
      Storage.set('actAsUserId', 'anderer');
      return new Uint8Array([1]);
    });

    await generatePDF(button, 'B');

    expect(mockLadeUndErzeugePdf).toHaveBeenCalled();
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('should return early if button is null', async () => {
    await generatePDF(null, 'B');
    expect(mockSetLoading).not.toHaveBeenCalled();
  });

  it('erzeugt das PDF auch offline (Vorlage aus dem Cache, siehe ladeFormular.ts)', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, writable: true, configurable: true });
    try {
      await generatePDF(button, 'B');
      expect(mockLadeUndErzeugePdf).toHaveBeenCalledTimes(1);
      expect(saveAs).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
    }
  });

  it('should throw if Monat/Jahr not found in storage', async () => {
    Storage.remove('Monat');
    Storage.remove('Jahr');
    await expect(generatePDF(button, 'B')).rejects.toThrow('nicht gefunden');
  });

  describe("modus 'B' (Phase 11 -- neuer client-seitiger Pfad statt downloadPdf())", () => {
    beforeEach(() => {
      (tableToArray as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce([{ Beginn: '2026-04-19T08:00:00.000Z', Ende: '2026-04-19T16:00:00.000Z', Pause: 30 }])
        .mockReturnValueOnce([
          { Tag: '19.04.2026', Auftragsnummer: 'A-1', Beginn: '10:00', Ende: '12:00', LRE: 'LRE2', PrivatKm: 12 },
        ]);
    });

    it('fragt den Signatur-Dialog und erzeugt das PDF über ladeUndErzeugePdf statt downloadPdf, inkl. vorberechneter Dauer', async () => {
      await generatePDF(button, 'B');

      expect(mockSetLoading).toHaveBeenCalledWith(button.id);
      expect(mockButtonDisable).toHaveBeenCalledWith(true);
      expect(tableToArray).toHaveBeenCalledWith('tableBZ');
      expect(tableToArray).toHaveBeenCalledWith('tableBE');
      expect(mockSignaturDialog).toHaveBeenCalledTimes(1);
      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'bereitschaft',
        '2026-04-01',
        expect.objectContaining({
          VorgabenU: {
            Pers: erwartetePers,
            Fahrzeit: mockVorgabenU.Fahrzeit,
          },
          VorgabenGeld: { ...mockVorgabenGeld[1], ...mockVorgabenGeld[4] },
          Daten: {
            // Minuten, nicht HH:mm: Pause 30 von 8h (08:00 -> 16:00) Zeitspanne PLUS Pause = 510
            // (Pause zaehlt als Dienstzeit, wie aktualisiereBerechnung.ts); Einsatz 10:00 -> 12:00
            // = 120. PrivatKmBetrag: PrivatPKWTarif 0.27 * 12 = 3.24 (immer berechnet, welche Spalte
            // -- rohe km oder Euro -- gedruckt wird, entscheidet die Vorlage).
            BZ: [{ Beginn: '2026-04-19T08:00:00.000Z', Ende: '2026-04-19T16:00:00.000Z', Pause: 30, Dauer: 510 }],
            BE: [
              {
                Tag: '19.04.2026',
                Auftragsnummer: 'A-1',
                Beginn: '10:00',
                Ende: '12:00',
                LRE: 'LRE2',
                PrivatKm: 12,
                Dauer: 120,
                PrivatKmBetrag: 3.24,
              },
            ],
          },
          // Bereitschaftszulage: bereitschaftMinuten = 510 - 120 = 390. Tarifkraft (Mock-TB):
          // SummeTarif = round(390/60) = 7, keine Beamter-Felder.
          Bereitschaftszulage: { TarifBeamter: 'Tarifkraft', BereitschaftsMinuten: 390, SummeTarif: 7 },
          Monat: 4,
          Jahr: 2026,
        }),
        undefined,
        false,
      );
      const { Nachname, Vorname, Gewerk, ErsteTkgSt } = mockVorgabenU.Pers;
      expect(saveAs).toHaveBeenCalledWith(
        expect.any(Blob),
        `RB ${Nachname} ${Vorname.charAt(0)}. ${Gewerk} ${ErsteTkgSt} 04.2026.pdf`,
      );
      expect(createSnackBar).not.toHaveBeenCalled();
      expect(mockButtonDisable).toHaveBeenCalledWith(false);
      expect(mockClearLoading).toHaveBeenCalledWith(button.id);
    });

    it('reicht die Signatur aus dem Dialog an ladeUndErzeugePdf weiter', async () => {
      mockSignaturDialog.mockResolvedValueOnce({ png: 'data:image/png;base64,xyz', digital: false });

      await generatePDF(button, 'B');

      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'bereitschaft',
        '2026-04-01',
        expect.anything(),
        'data:image/png;base64,xyz',
        false,
      );
    });

    it('rechnet PrivatKmBetrag und Bereitschaftszulage mit dem Beamter-Satz, wenn TB nicht Tarifkraft ist', async () => {
      Storage.set('VorgabenU', { ...mockVorgabenU, Pers: { ...mockVorgabenU.Pers, TB: 'Besoldungsgruppe A 8' } });
      // Groesserer BZ-Zeitraum als im beforeEach (26h statt 8h), damit bereitschaftMinuten ueber
      // der 600-Minuten-Schwelle liegt -- sonst wuerde SummeBeamter1/2 negativ bzw. -0 statt eines
      // aussagekraeftigen Werts.
      (tableToArray as ReturnType<typeof vi.fn>).mockReset();
      (tableToArray as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce([{ Beginn: '2026-04-19T00:00:00.000Z', Ende: '2026-04-20T02:00:00.000Z', Pause: 0 }])
        .mockReturnValueOnce([
          { Tag: '19.04.2026', Auftragsnummer: 'A-1', Beginn: '10:00', Ende: '12:00', LRE: 'LRE2', PrivatKm: 12 },
        ]);

      await generatePDF(button, 'B');

      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'bereitschaft',
        '2026-04-01',
        expect.objectContaining({
          // PrivatPKWBeamter 0.2 * 12 = 2.4 statt PrivatPKWTarif 0.27 * 12 = 3.24 -- der Satz kommt
          // vorberechnet aus generatePDF (TB != 'Tarifkraft'). Rohe km und Euro-Betrag liegen beide
          // auf der Zeile, welche Spalte gedruckt wird, entscheidet die Vorlage.
          Daten: expect.objectContaining({
            BE: [expect.objectContaining({ PrivatKm: 12, PrivatKmBetrag: 2.4 })],
          }),
          // bereitschaftMinuten = 1560 (BZ, 26h) - 120 (BE) = 1440. SummeBeamter1 = 1440-600 = 840;
          // SummeBeamter2 = round(840/8/60) = 2; Satz 'Besoldungsgruppe A 8' = 16,37 (VorgabenGeldMock);
          // SummeBeamter3 = 2 * 16,37 = 32,74.
          Bereitschaftszulage: {
            TarifBeamter: 'Beamter',
            BereitschaftsMinuten: 1440,
            SummeBeamter1: 840,
            SummeBeamter2: 2,
            SummeBeamter3: 32.74,
            GeldwertBeamter: 16.37,
          },
        }),
        undefined,
        false,
      );
    });

    it('zeigt einen Fehler-Snackbar, wenn keine gültige Version aufgelöst werden kann', async () => {
      mockLadeUndErzeugePdf.mockRejectedValueOnce(new Error('Keine gültige Version für bereitschaft am 2026-04-01'));

      await generatePDF(button, 'B');

      expect(saveAs).not.toHaveBeenCalled();
      expect(createSnackBar).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Keine gültige Version für bereitschaft am 2026-04-01'),
          status: 'error',
        }),
      );
    });
  });

  it("should generate PDF for mode 'E' successfully (Phase 10 -- neuer client-seitiger Pfad statt downloadPdf())", async () => {
    (tableToArray as ReturnType<typeof vi.fn>).mockReturnValueOnce([
      {
        Tag: '2026-04-19',
        Buchungstag: '2026-04-20',
        Einsatzort: 'Fulda',
        Schicht: 'Nacht',
        abWE: '07:00',
        ab1E: '08:00',
        anEE: '09:00',
        beginE: '10:00',
        endeE: '11:00',
        abEE: '12:00',
        an1E: '13:00',
        anWE: '16:00',
        berechnen: true,
      },
      // Abwesenheit nur 7h -- kein Zeitband angekreuzt, darf nicht auf den Zettel (`ewtZeileDruckbar`).
      {
        Tag: '2026-04-21',
        Buchungstag: '2026-04-21',
        Einsatzort: 'Fulda',
        Schicht: 'T',
        abWE: '07:00',
        ab1E: '08:00',
        anEE: '09:00',
        beginE: '10:00',
        endeE: '11:00',
        abEE: '12:00',
        an1E: '13:00',
        anWE: '14:00',
        berechnen: true,
      },
    ]);

    await generatePDF(button, 'E');
    expect(tableToArray).toHaveBeenCalledWith('tableE');
    expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
      'ewt',
      '2026-04-01',
      expect.objectContaining({
        Daten: {
          EWT: [
            {
              Buchungstag: '20',
              BuchungstagDatum: '20.04.2026',
              // Einsatzort = Tätigkeitsstätte + Beschreibung aus mockVorgabenU.Fahrzeit
              // (key 'Fulda' -> text 'Materialtransport'), getrennt mit ' | '.
              Einsatzort: 'Fulda | Materialtransport',
              Schicht: 'Nacht',
              abWE: '07:00',
              ab1E: '08:00',
              anEE: '09:00',
              beginE: '10:00',
              endeE: '11:00',
              abEE: '12:00',
              an1E: '13:00',
              anWE: '16:00',
              berechnen: true,
              // abWE 07:00 -> anWE 16:00 = 9h (Band 8-14h), ab1E 08:00 -> an1E 13:00 = 5h (kein TkgSt-Band);
              // mockVorgabenU.Pers.TB = 'Tarifkraft', also kein Beamten-Band. Die 7h-Zeile oben fehlt hier.
              DauerWohnung: '9:00',
              DauerErsteTkgSt: '5:00',
              Wohnung8bis14: true,
              Wohnung14bis24: false,
              WohnungUeber24: false,
              BeamterUeber8Wohnung: false,
              TkgSt8bis24: false,
              TkgStUeber24: false,
            },
          ],
        },
        Jahr: 2026,
        Monat: 4,
        VorgabenGeld: expect.objectContaining({
          ...mockVorgabenGeld[1],
          ...mockVorgabenGeld[4],
        }),
        VorgabenU: {
          Pers: erwartetePers,
          Fahrzeit: mockVorgabenU.Fahrzeit,
        },
      }),
      undefined,
      false,
    );
    expect(saveAs).toHaveBeenCalled();
  });

  describe("modus 'N' (Phase 12 -- neuer client-seitiger Pfad statt downloadPdf())", () => {
    beforeEach(() => {
      (tableToArray as ReturnType<typeof vi.fn>).mockReturnValueOnce([
        {
          Tag: '19.04.2026',
          Beginn: '21:00',
          Ende: '23:00',
          Zulagen: [{ Typ: '040', Wert: 2 }],
          Auftragsnummer: 'N-77',
        },
      ]);
    });

    it('fragt den Signatur-Dialog und erzeugt das PDF über ladeUndErzeugePdf statt downloadPdf, inkl. vorberechneter Arbeitszeit', async () => {
      await generatePDF(button, 'N');

      expect(tableToArray).toHaveBeenCalledWith('tableN');
      expect(mockSignaturDialog).toHaveBeenCalledTimes(1);
      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'ez',
        '2026-04-01',
        expect.objectContaining({
          Daten: {
            N: [
              {
                Tag: '19.04.2026',
                Beginn: '21:00',
                Ende: '23:00',
                Auftragsnummer: 'N-77',
                Zulagen: [{ Typ: '040', Wert: 2 }],
                // Arbeitszeit (Phase 12): "Beginn-Ende" -- siehe ezAbgeleiteteWerte().
                Arbeitszeit: '21:00-23:00',
              },
            ],
          },
          Jahr: 2026,
          Monat: 4,
          VorgabenGeld: expect.objectContaining({
            ...mockVorgabenGeld[1],
            ...mockVorgabenGeld[4],
          }),
          VorgabenU: {
            Pers: erwartetePers,
            Fahrzeit: mockVorgabenU.Fahrzeit,
          },
        }),
        undefined,
        false,
      );
      const { Nachname, Vorname, Gewerk, ErsteTkgSt } = mockVorgabenU.Pers;
      expect(saveAs).toHaveBeenCalledWith(
        expect.any(Blob),
        `EZ ${Nachname} ${Vorname.charAt(0)}. ${Gewerk} ${ErsteTkgSt} 04.2026.pdf`,
      );
    });

    it('reicht die Signatur aus dem Dialog an ladeUndErzeugePdf weiter', async () => {
      mockSignaturDialog.mockResolvedValueOnce({ png: 'data:image/png;base64,xyz', digital: false });

      await generatePDF(button, 'N');

      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'ez',
        '2026-04-01',
        expect.anything(),
        'data:image/png;base64,xyz',
        false,
      );
    });

    it('zeigt einen Fehler-Snackbar, wenn keine gültige Version aufgelöst werden kann', async () => {
      mockLadeUndErzeugePdf.mockRejectedValueOnce(new Error('Keine gültige Version für ez am 2026-04-01'));

      await generatePDF(button, 'N');

      expect(saveAs).not.toHaveBeenCalled();
      expect(createSnackBar).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Keine gültige Version für ez am 2026-04-01'),
          status: 'error',
        }),
      );
    });

    it('handhabt einen Fehler ohne Error-Objekt', async () => {
      mockLadeUndErzeugePdf.mockRejectedValueOnce('string-error');

      await generatePDF(button, 'N');

      expect(createSnackBar).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('string-error'),
          status: 'error',
        }),
      );
    });

    it('should use VorgabenGeld for Monat 1 (single key)', async () => {
      const singleKeyGeld: IVorgabenGeld = { 1: mockVorgabenGeld[1] };
      Storage.set('VorgabenGeld', singleKeyGeld);
      Storage.set('Monat', 1);

      await generatePDF(button, 'N');

      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'ez',
        '2026-01-01',
        expect.objectContaining({
          VorgabenGeld: singleKeyGeld[1],
          Monat: 1,
        }),
        undefined,
        false,
      );
    });

    it('should merge multiple VorgabenGeld monat entries when Monat spans several keys', async () => {
      const multiKeyGeld: IVorgabenGeld = {
        1: mockVorgabenGeld[1],
        2: { ...mockVorgabenGeld[1], LRE1: 99 },
        3: { ...mockVorgabenGeld[1], LRE2: 77 },
      };
      Storage.set('VorgabenGeld', multiKeyGeld);
      Storage.set('Monat', 3);

      await generatePDF(button, 'N');

      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'ez',
        '2026-03-01',
        expect.objectContaining({
          VorgabenGeld: { ...multiKeyGeld[1], ...multiKeyGeld[2], ...multiKeyGeld[3] },
          Monat: 3,
        }),
        undefined,
        false,
      );
    });
  });

  describe("modus 'EA' (Phase 9 -- neuer client-seitiger Pfad statt downloadPdf())", () => {
    beforeEach(() => {
      document.body.innerHTML = `
        <button id="btnDownloadEA"></button>
      `;
      button = document.getElementById('btnDownloadEA') as HTMLButtonElement;
      (tableToArray as ReturnType<typeof vi.fn>).mockReturnValueOnce([
        { Tag: '19.04.2026', Dauer: '08:15', Taetigkeit: 'Teamleiter', Entgeltgruppe: '104' },
      ]);
    });

    it('fragt den Signatur-Dialog und erzeugt das PDF über ladeUndErzeugePdf statt downloadPdf', async () => {
      await generatePDF(button, 'EA');

      expect(mockSignaturDialog).toHaveBeenCalledTimes(1);
      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'ea',
        '2026-04-01',
        expect.objectContaining({
          Jahr: 2026,
          Monat: 4,
          Daten: { EA: [{ Tag: '19.04.2026', Dauer: '08:15', Taetigkeit: 'Teamleiter', Entgeltgruppe: '104' }] },
        }),
        undefined,
        false,
      );
      const { Nachname, Vorname, Gewerk, ErsteTkgSt } = mockVorgabenU.Pers;
      expect(saveAs).toHaveBeenCalledWith(
        expect.any(Blob),
        `Entgeltausgleich ${Nachname} ${Vorname.charAt(0)}. ${Gewerk} ${ErsteTkgSt} 04.2026.pdf`,
      );
    });

    it('reicht die Signatur aus dem Dialog an ladeUndErzeugePdf weiter', async () => {
      mockSignaturDialog.mockResolvedValueOnce({ png: 'data:image/png;base64,xyz', digital: false });

      await generatePDF(button, 'EA');

      expect(mockLadeUndErzeugePdf).toHaveBeenCalledWith(
        'ea',
        '2026-04-01',
        expect.anything(),
        'data:image/png;base64,xyz',
        false,
      );
    });

    it('zeigt einen Fehler-Snackbar, wenn keine gültige Version aufgelöst werden kann', async () => {
      mockLadeUndErzeugePdf.mockRejectedValueOnce(new Error('Keine gültige Version für ea am 2026-04-01'));

      await generatePDF(button, 'EA');

      expect(saveAs).not.toHaveBeenCalled();
      expect(createSnackBar).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Keine gültige Version für ea am 2026-04-01'),
          status: 'error',
        }),
      );
    });
  });
});
