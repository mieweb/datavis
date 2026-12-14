import { expect, it } from 'vitest';
import { ensureI18nInit, setDataVisLanguage } from './config';

it('updates grid actions when the host application changes language', async () => {
  const instance = ensureI18nInit();
  const original = instance.language;
  try {
    await setDataVisLanguage('es-MX');
    expect(instance.t('GRID.TITLEBAR.DOWNLOAD_CSV')).toBe('Descargar CSV');
    await setDataVisLanguage('en-US');
    expect(instance.t('GRID.TITLEBAR.DOWNLOAD_CSV')).toBe('Download CSV');
  } finally {
    await setDataVisLanguage(original);
  }
});
