import { describe, expect, it, vi } from 'bun:test';
import { dialog, mocks } from '@test/features/tabs/tabHelfer';
import { render } from '@test/reactRender';
import { authApi } from '@/shared/api/apiService';
import type { ReactElement } from 'react';

const { default: createModalChangePassword } = await import('@/pages/einstellungen/ui/createModalChangePassword');

/** Oeffnet den Dialog, fuellt die drei Felder und sendet ab; liefert den Text der Fehlerzeile. */
async function absenden(alt: string, neu: string, wiederholt: string) {
  document.body.innerHTML = '';
  mocks.showModal.mockClear();
  mocks.showModal.mockImplementation((vnode: ReactElement) => {
    const huelle = document.createElement('div');
    document.body.appendChild(huelle);
    render(
      <>
        {vnode}
        <div id="errorMessage" />
      </>,
      huelle,
    );
    return huelle;
  });
  createModalChangePassword();
  const d = await dialog();
  d.form.checkValidity = () => true;
  d.setze('PasswortAlt', alt);
  d.setze('PasswortNeu', neu);
  d.setze('PasswortNeu2', wiederholt);
  d.absenden();
  await new Promise(resolve => setTimeout(resolve, 0));
  return document.querySelector('#errorMessage')!.textContent;
}

describe('Passwort aendern', () => {
  it.each([
    ['', 'Neu-Passwort1!', 'Neu-Passwort1!', 'Aktuelles Passwort'],
    ['Alt-Passwort1!', '', '', 'Neues Passwort Eingeben'],
    ['Alt-Passwort1!', 'Neu-Passwort1!', '', 'wiederholen'],
    ['Alt-Passwort1!', 'Neu-Passwort1!', 'Neu-Passwort2!', 'falsch wiederholt'],
    ['Neu-Passwort1!', 'Neu-Passwort1!', 'Neu-Passwort1!', 'sind gleich'],
  ])('weist "%s" / "%s" / "%s" ab', async (alt, neu, wiederholt, fehler) => {
    const change = vi.spyOn(authApi, 'changePassword').mockResolvedValue(undefined as never);

    expect(await absenden(alt, neu, wiederholt)).toContain(fehler);
    expect(change).not.toHaveBeenCalled();
  });

  it('sendet altes und neues Passwort', async () => {
    const change = vi.spyOn(authApi, 'changePassword').mockResolvedValue(undefined as never);

    await absenden('Alt-Passwort1!', 'Neu-Passwort1!', 'Neu-Passwort1!');

    expect(change).toHaveBeenCalledWith('Alt-Passwort1!', 'Neu-Passwort1!');
    expect(mocks.snackBar.mock.calls.at(-1)![0]).toMatchObject({ status: 'success' });
  });

  it('zeigt die Meldung des Servers', async () => {
    vi.spyOn(authApi, 'changePassword').mockRejectedValue(new Error('Altes Passwort falsch'));

    expect(await absenden('Alt-Passwort1!', 'Neu-Passwort1!', 'Neu-Passwort1!')).toBe('Altes Passwort falsch');
  });
});
