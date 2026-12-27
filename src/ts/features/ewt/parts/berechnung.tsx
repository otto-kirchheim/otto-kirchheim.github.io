import type { FeatureParts } from '@/shared/lib/feature';
import type { IBerechnungMonatsErgebnis, IDatenEWT, IVorgabenBerechnungMonat } from '@/types';
import dayjs from '@/shared/lib/date/configDayjs';
import { getStoredMonatJahr } from '@/shared/lib/date/dateStorage';
import ewtTage, { ewtZeitbaender } from '../model/ewtAbwesenheit';
import { anzeige, currency } from '@/shared/lib/ressource/berechnungWerte';
import { GruppenTitel, LabelTabelle, SchwellenZeilen } from '@/shared/ui/berechnung/berechnungBausteine';

type Bucket = IVorgabenBerechnungMonat['E'];
type Anzahlen = Omit<Bucket, 'Beamte'>;

/**
 * Zählt die Zeitbänder der Tage eines Monats.
 *
 * @param rows - EWT-Zeilen (alle Monate).
 * @param monat - Monat (1-12) des Tages, an dem die Abwesenheit zählt.
 * @param beamter - Tagesregel der Beamten (`ewtTage`).
 * @returns Anzahl je Zeitband.
 */
function zaehle(rows: IDatenEWT[], monat: number, beamter: boolean): Anzahlen {
  const anzahlen: Anzahlen = { A8: 0, A14: 0, A24: 0, S8: 0, S14: 0 };
  const { jahr } = getStoredMonatJahr();
  // Nur Zeilen rund um den Monat zerlegen: die Berechnung läuft je Monat über alle Zeilen des Jahres.
  const erster = dayjs(new Date(jahr, monat - 1, 1));
  const von = erster.subtract(3, 'day').valueOf();
  const bis = erster.add(1, 'month').add(3, 'day').valueOf();
  const nahe = rows.filter(row => {
    const zeit = Date.parse(row.Tag);
    return zeit >= von && zeit <= bis;
  });

  for (const tag of ewtTage(nahe, beamter)) {
    const datum = dayjs(tag.datum);
    if (datum.year() !== jahr || datum.month() + 1 !== monat) continue;
    const baender = ewtZeitbaender(tag);
    if (baender.Wohnung8bis14) anzahlen.A8++;
    if (baender.Wohnung14bis24) anzahlen.A14++;
    if (baender.WohnungUeber24) anzahlen.A24++;
    if (baender.TkgSt8bis24) anzahlen.S8++;
    if (baender.TkgStUeber24) anzahlen.S14++;
  }

  return anzahlen;
}

/**
 * Berechnungs-Slot der EWT: Abwesenheitsklassen (Wohnung, steuerfrei) je Monat und Tag, Sätze je Tarifkraft/Beamter
 * (`sums`-Block 1 der Berechnung) sowie Tabellenzeilen und Monatskarte.
 */
const berechnung: FeatureParts['berechnung'] = {
  bucketKey: 'E',

  /**
   * Zählt die EWT-Abwesenheitsklassen eines Monats nach beiden Tagesregeln; welche gilt, entscheidet `calc`.
   *
   * @param rows - EWT-Zeilen (alle Monate).
   * @param monat - Monat (1-12).
   * @returns Bucket `E` des Monats.
   */
  aggregate(rows, monat): Bucket {
    const zeilen = (rows.EWT as IDatenEWT[] | undefined) ?? [];
    return { ...zaehle(zeilen, monat, false), Beamte: zaehle(zeilen, monat, true) };
  },

  /**
   * Formeln der EWT. Die Zwischensumme baut sich nacheinander auf (`+=`); die Reihenfolge darf nicht verändert werden.
   *
   * @param bucketRoh - Bucket `E` des Monats.
   * @param kontext - Tarifkraft/Beamter und Geldsätze des Monats.
   * @returns Beitrag mit EWT-Feldern und Zwischensumme.
   */
  calc(bucketRoh, { tarifKraft, geld }) {
    const bucket = bucketRoh as Bucket;
    // Ältere Snapshots kennen `Beamte` nicht.
    const item: Anzahlen = tarifKraft === 'Tarifkraft' ? bucket : (bucket.Beamte ?? bucket);
    const ergebnis: Partial<IBerechnungMonatsErgebnis> = {};
    const sums: number[] = [];

    if (tarifKraft === 'Tarifkraft') {
      if (item.A8 !== 0) sums[0] = item.A8 * geld.TE8;
      if (item.A14 !== 0) sums[0] = (sums[0] ?? 0) + item.A14 * geld.TE14;
      if (item.A24 !== 0) sums[0] = (sums[0] ?? 0) + item.A24 * geld.TE24;
    }
    if (item.A8 > 0 || item.A14 > 0 || item.A24 > 0)
      ergebnis.abwesenheiten = { a8: item.A8, a14: item.A14, a24: item.A24 };

    if (tarifKraft !== 'Tarifkraft') {
      // Beamte werden wie Tarifkräfte nach der Abwesenheit von der Wohnung bezahlt: BE8 ↔ TE8, BE14 ↔ TE14.
      if (item.A8 !== 0) sums[0] = item.A8 * geld.BE8;
      if (item.A14 + item.A24 !== 0) sums[0] = (sums[0] ?? 0) + (item.A14 + item.A24) * geld.BE14;
    }
    if (item.S8 > 0 || item.S14 > 0) ergebnis.steuerfreieAbwesenheiten = { s8: item.S8, s14: item.S14 };

    if (sums.length > 0) ergebnis.summeEwt = sums[0];

    return { ergebnis, summe: sums.length > 0 ? sums[0] : undefined, zaehltInGesamtsumme: true };
  },

  /**
   * Prüft, ob ein Monatsergebnis anzeigbare Werte der EWT enthält.
   *
   * @param ergebnis - Monatsergebnis.
   * @returns `true`, wenn mindestens ein Feld der Gruppe nicht `null` ist.
   */
  hatDaten: ergebnis =>
    ergebnis.abwesenheiten !== null || ergebnis.steuerfreieAbwesenheiten !== null || ergebnis.summeEwt !== null,

  tabelle: () => [
    {
      id: 'abwesenheiten',
      label: (
        <LabelTabelle
          zeilen={[
            ['Anzahl der', '>8'],
            ['Abwesenheiten', '>14'],
            ['', '>24'],
          ]}
        />
      ),
      inhalt: m =>
        m.abwesenheiten === null ? (
          ''
        ) : (
          <>
            {anzeige(m.abwesenheiten.a8)} <br />
            {anzeige(m.abwesenheiten.a14)} <br />
            {anzeige(m.abwesenheiten.a24)}
          </>
        ),
    },
    {
      id: 'steuerfreieAbwesenheiten',
      label: (
        <LabelTabelle
          zeilen={[
            ['steuerfreie', '>8'],
            ['Abwesenheiten', '>24'],
          ]}
        />
      ),
      inhalt: m =>
        m.steuerfreieAbwesenheiten === null ? (
          ''
        ) : (
          <>
            {anzeige(m.steuerfreieAbwesenheiten.s8)} <br /> {anzeige(m.steuerfreieAbwesenheiten.s14)}
          </>
        ),
    },
    { id: 'summeEwt', label: 'Summe EWT', inhalt: m => currency(m.summeEwt) },
  ],

  karte: ergebnis => (
    <>
      <GruppenTitel titel="EWT" summe={ergebnis.summeEwt} />
      {ergebnis.abwesenheiten !== null && (
        <SchwellenZeilen
          praefix="Abwesenheiten"
          eintraege={[
            ['>8', ergebnis.abwesenheiten.a8],
            ['>14', ergebnis.abwesenheiten.a14],
            ['>24', ergebnis.abwesenheiten.a24],
          ]}
        />
      )}
      {ergebnis.steuerfreieAbwesenheiten !== null && (
        <SchwellenZeilen
          praefix="steuerfrei"
          eintraege={[
            ['>8', ergebnis.steuerfreieAbwesenheiten.s8],
            ['>24', ergebnis.steuerfreieAbwesenheiten.s14],
          ]}
        />
      )}
    </>
  ),
};

export default berechnung;
