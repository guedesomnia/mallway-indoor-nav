import { useCallback, useSyncExternalStore } from 'react';

// "Mapa leve": não baixa nem desenha a imagem da planta; o mapa é todo vetorial (corredores e lojas do próprio
// mapa publicado, poucos KB). Liga sozinho com "economia de dados" ou rede 2G; a pessoa pode trocar a qualquer hora.
const KEY = 'mallway:mapaLeve';
const listeners = new Set<() => void>();

type NetInfo = { saveData?: boolean; effectiveType?: string };

function autoDefault(): boolean {
  const c = (navigator as Navigator & { connection?: NetInfo }).connection;
  return !!c && (c.saveData === true || c.effectiveType === 'slow-2g' || c.effectiveType === '2g');
}

export function isLightMode(): boolean {
  try {
    const v = localStorage.getItem(KEY);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    /* sem armazenamento */
  }
  return typeof navigator !== 'undefined' && autoDefault();
}

export function useLightMode(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    isLightMode,
  );
  const set = useCallback((v: boolean) => {
    try {
      localStorage.setItem(KEY, v ? '1' : '0');
    } catch {
      /* ignore */
    }
    listeners.forEach((l) => l());
  }, []);
  return [on, set];
}
