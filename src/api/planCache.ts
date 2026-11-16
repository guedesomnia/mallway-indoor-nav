import { useEffect, useState } from 'react';

// Plantas dos pisos guardadas no aparelho. O mapa (JSON) já fica no localStorage; sem isto, a imagem da planta
// sumia assim que o sinal caía no corredor.
const CACHE = 'mallway-plantas-v1';

export async function cachePlans(urls: Array<string | undefined>): Promise<void> {
  if (typeof caches === 'undefined') return; // contexto sem Cache Storage (http em rede local, testes)
  try {
    const cache = await caches.open(CACHE);
    for (const url of urls) {
      if (!url || !url.startsWith('/')) continue;
      if (!(await cache.match(url))) await cache.add(url).catch(() => undefined);
    }
  } catch {
    /* sem espaço ou sem permissão: o app segue com o mapa vetorial */
  }
}

async function cachedPlanUrl(url: string): Promise<string | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(CACHE);
    const res = await cache.match(url);
    return res ? URL.createObjectURL(await res.blob()) : null;
  } catch {
    return null;
  }
}

/**
 * Endereço utilizável da planta: a rede, senão a cópia guardada, senão null.
 * Só devolve algo depois que a imagem carregou de fato: o mapa nunca exibe imagem quebrada.
 */
export function useFloorImage(url: string | undefined): string | null {
  const [loaded, setLoaded] = useState<{ url: string; src: string | null } | null>(null);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    let blobUrl: string | null = null;
    const img = new Image();
    img.onload = () => alive && setLoaded({ url, src: url });
    img.onerror = () => {
      void cachedPlanUrl(url).then((cached) => {
        if (!alive) {
          if (cached) URL.revokeObjectURL(cached);
          return;
        }
        blobUrl = cached;
        setLoaded({ url, src: cached });
      });
    };
    img.src = url;
    return () => {
      alive = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [url]);

  return url && loaded?.url === url ? loaded.src : null;
}
