import type { BuildingMap } from '../types/map';
import { adminApi } from './admin';
import { ApiError } from './http';

/** Id da cópia de demonstração de um shopping (cabe no limite de 50 caracteres do servidor). */
export function demoIdFor(mallId: string): string {
  return mallId.endsWith('-demo') ? mallId : `${mallId.slice(0, 45).replace(/-+$/, '')}-demo`;
}

export function demoUrl(origin: string, demoId: string): string {
  return `${origin}/?mall=${encodeURIComponent(demoId)}&demo=1`;
}

/**
 * Publica uma cópia do shopping para apresentar fora dele: sem a trava de localização
 * (a trava do original continua valendo) e com o botão "Simular caminhada" no app.
 * Se a cópia já existe, ela é atualizada com o rascunho atual do original.
 */
const inFlight = new Map<string, Promise<DemoResult>>();

type DemoResult = { id: string; url: string; version: number };

export function publishDemoCopy(source: BuildingMap): Promise<DemoResult> {
  // Clique duplo (ou efeito rodando duas vezes) reaproveita a mesma publicação em andamento.
  const running = inFlight.get(source.id);
  if (running) return running;
  const p = doPublish(source).finally(() => inFlight.delete(source.id));
  inFlight.set(source.id, p);
  return p;
}

async function doPublish(source: BuildingMap): Promise<DemoResult> {
  const id = demoIdFor(source.id);
  const name = `${source.name} · demonstração`.slice(0, 200);
  try {
    await adminApi.createMall(id, name, source.address);
  } catch (e) {
    if (!(e instanceof ApiError && e.code === 'MALL_EXISTS')) throw e;
  }
  const rev0 = (await adminApi.getDraft(id)).rev;

  // As plantas ficam na pasta de cada shopping no servidor: a cópia precisa enviar as suas.
  const floors = await Promise.all(
    source.floors.map(async (f) => {
      if (!f.backgroundImage) return f;
      const res = await fetch(f.backgroundImage);
      if (!res.ok) throw new Error(`Não foi possível ler a planta do piso ${f.shortName}.`);
      const blob = await res.blob();
      const up = await adminApi.uploadImage(id, new File([blob], `${f.id}.webp`, { type: blob.type || 'image/webp' }));
      return { ...f, backgroundImage: up.url };
    }),
  );

  const map: BuildingMap = { ...source, id, name, floors };
  delete map.location;
  const saved = await adminApi.saveDraft(id, rev0, map);
  const pub = await adminApi.publish(id, saved.rev, `Demonstração de ${source.name}`);
  return { id, url: demoUrl(window.location.origin, id), version: pub.version };
}
