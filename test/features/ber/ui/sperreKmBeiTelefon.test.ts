import { describe, expect, it } from 'bun:test';
import sperreKmBeiTelefon from '@/features/ber/ui/sperreKmBeiTelefon';

describe('sperreKmBeiTelefon', () => {
  it('sperrt und leert die km, solange ein Telefonanruf (LRE 3) gewählt ist', () => {
    const form = document.createElement('form');
    form.innerHTML = `<select id="LRE"><option value="LRE 1"></option><option value="LRE 3"></option></select><input id="km" value="12" />`;
    const lre = form.querySelector('select')!;
    const km = form.querySelector('input')!;

    sperreKmBeiTelefon(form, 'km');
    expect(km.disabled).toBe(false);
    expect(km.value).toBe('12');

    lre.value = 'LRE 3';
    lre.dispatchEvent(new Event('change'));
    expect(km.disabled).toBe(true);
    expect(km.value).toBe('');

    lre.value = 'LRE 1';
    lre.dispatchEvent(new Event('change'));
    expect(km.disabled).toBe(false);
  });
});
