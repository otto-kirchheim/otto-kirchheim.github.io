import { describe, expect, it } from 'bun:test';
import { createElement as h } from 'react';
import { render } from '@test/reactRender';

import EntgeltgruppeOptionen from '@/shared/ui/form/EntgeltgruppeOptionen';
import {
  angebotenSerien,
  entgeltgruppeOptionsListe,
  setzeEntgeltgruppeWert,
} from '@/shared/ui/form/entgeltgruppeAuswahl';

describe('angebotenSerien', () => {
  it('liefert die gewünschte Serie, sonst alle Serien', () => {
    expect(angebotenSerien('2')).toEqual(['2']);
    expect(angebotenSerien(undefined)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(angebotenSerien('9')).toEqual(['1', '2', '3', '4', '5', '6']);
  });
});

describe('entgeltgruppeOptionsListe', () => {
  it('bietet nur die Serie an und stellt einen Altwert nicht voran, wenn er gelistet ist', () => {
    const werte = entgeltgruppeOptionsListe('2', '207').map(o => o.value);
    expect(werte).toHaveLength(16);
    expect(werte[0]).toBe('201');
    expect(werte).toContain('277');
    expect(werte.every(w => w.startsWith('2'))).toBe(true);
  });

  it('ohne Serie: alle Entgeltgruppen', () => {
    expect(entgeltgruppeOptionsListe(undefined, undefined)).toHaveLength(13 + 16 + 14 + 6 + 14 + 13);
  });

  it('Altwert aus anderer Serie oder Freitext bleibt als erste Option erhalten', () => {
    expect(entgeltgruppeOptionsListe('2', '105')[0]).toEqual({ value: '105', text: '105' });
    expect(entgeltgruppeOptionsListe('2', 'EG 5')[0]).toEqual({ value: 'EG 5', text: 'EG 5' });
    expect(entgeltgruppeOptionsListe('2', '')).not.toContainEqual({ value: '', text: '' });
  });
});

describe('EntgeltgruppeOptionen', () => {
  function zeichne(props: Parameters<typeof EntgeltgruppeOptionen>[0]): HTMLSelectElement {
    const container = document.createElement('div');
    document.body.appendChild(container);
    render(h('select', {}, h(EntgeltgruppeOptionen, props)), container);
    return container.querySelector('select')!;
  }

  it('ohne Serie: eine Gruppe je Serie', () => {
    const select = zeichne({});
    expect([...select.querySelectorAll('optgroup')].map(g => g.label)).toEqual([
      '1xx',
      '2xx',
      '3xx',
      '4xx',
      '5xx',
      '6xx',
    ]);
  });

  it('mit Serie: flache Liste ohne Gruppen', () => {
    const select = zeichne({ serie: '4' });
    expect(select.querySelector('optgroup')).toBeNull();
    expect([...select.options].map(o => o.value)).toEqual(['442', '443', '444', '445', '446', '447']);
  });

  it('Altwert ausserhalb der Liste wird als Option ergänzt', () => {
    const select = zeichne({ serie: '4', aktuell: 'EG 5' });
    expect(select.options[0].value).toBe('EG 5');
  });
});

describe('setzeEntgeltgruppeWert', () => {
  function auswahl(): HTMLSelectElement {
    const container = document.createElement('div');
    document.body.appendChild(container);
    render(
      h('select', {}, h('option', { value: '' }, 'Keine Angabe'), h(EntgeltgruppeOptionen, { altwertPlatz: true })),
      container,
    );
    return container.querySelector('select')!;
  }

  it('setzt gelistete Werte direkt, leer wählt die leere Option', () => {
    const select = auswahl();
    setzeEntgeltgruppeWert(select, '277');
    expect(select.value).toBe('277');
    setzeEntgeltgruppeWert(select, '');
    expect(select.value).toBe('');
    expect(select.querySelector('optgroup[data-altwert] option')).toBeNull();
  });

  it('ergänzt einen Altwert in der Altwert-Gruppe und ersetzt ihn beim nächsten Aufruf', () => {
    const select = auswahl();
    setzeEntgeltgruppeWert(select, 'EG 5');
    expect(select.value).toBe('EG 5');
    expect(select.querySelector('optgroup[data-altwert] option')?.textContent).toBe('EG 5');
    setzeEntgeltgruppeWert(select, 'EG 6');
    expect(select.value).toBe('EG 6');
    expect(select.querySelectorAll('optgroup[data-altwert] option')).toHaveLength(1);
  });

  it('ohne Altwert-Gruppe bleibt es beim normalen Setzen (kein Fehler)', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    render(h('select', {}, h('option', { value: '' }, ''), h('option', { value: '105' }, '105')), container);
    const select = container.querySelector('select')!;
    expect(() => setzeEntgeltgruppeWert(select, 'EG 5')).not.toThrow();
    expect(select.value).toBe('');
  });
});
