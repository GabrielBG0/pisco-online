import { useCallback } from 'react';
import { translate } from './i18n';
import { useStore } from './store';

/** Returns a translate function bound to the current language. */
export function useT() {
  const lang = useStore((s) => s.lang);
  return useCallback((key: string, params?: Record<string, string | number>) => translate(lang, key, params), [lang]);
}
