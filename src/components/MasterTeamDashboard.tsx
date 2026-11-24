import React, { useEffect, useState } from 'react';
import { Copy, ImagePlus, Play, Plus, Printer, QrCode, Smartphone, X } from 'lucide-react';
import { publishDemoCopy } from '../api/demo';
import type { BuildingMap, FloorLevel } from '../types/map';
import { QrImage } from './QrImage';
import { buildPlateUrl } from '../utils/qr';
import { listEntrances } from '../utils/mapRules';
import { Marca } from '../ui/kit';

interface MasterTeamDashboardProps {
  shoppings: BuildingMap[];
  liveVersions: Record<string, number | null>;
  onSelectShoppingForAdmin: (shoppingId: string) => void;
  onSelectShoppingForApp: (shoppingId: string) => void;
  onCreateShopping: (newShopping: BuildingMap, floorImage: File | null) => Promise<string | null>;
  /** Uma cópia de demonstração foi publicada: recarregar a lista. */
  onDemoPublished?: () => void;
}

/** Folha de placas: QR real de cada entrada, pronta para imprimir. */
export function PlatesList({ mall }: { mall: BuildingMap }) {
  const entrances = listEntrances(mall);
  if (entrances.length === 0) {
    return <p className="aviso">Este shopping ainda não tem entradas. Crie um ponto do tipo “Entrada” no editor do mapa.</p>;
  }
  return (
    <ul className="print-area divide-y divide-linha">
      {entrances.map((e) => (
        <li key={e.id} className="flex items-center gap-4 py-4">
          <QrImage text={buildPlateUrl(window.location.origin, mall.id, e.id)} size={240} className="h-28 w-28 shrink-0 print:h-72 print:w-72" />
          <div className="min-w-0">
            <p className="titulo text-[22px]">{e.label || 'Entrada'}</p>
            <p className="mt-1 text-[14px] text-grafite">{e.type === 'courier_parking' ? 'Ponto de entregadores' : e.type === 'qr_anchor' ? 'Placa interna' : 'Entrada'}</p>
            <p className="mt-2 text-[14px] font-semibold leading-snug">Perdido? Aponte a câmera do celular.</p>
            <p className="text-[13px] leading-snug text-grafite">O mapa abre no navegador, sem baixar app.</p>
            <div className="mt-2 flex items-center gap-3">
              <Marca />
              <span className="num text-[12px] text-concreto">Código: {e.id}</span>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function PlatesDialog({ mall, onClose }: { mall: BuildingMap; onClose: () => void }) {
  return (
    <div className="modal-fundo">
      <div role="dialog" aria-label="Placas de QR Code" className="modal max-w-[560px]">
        <header className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <p className="rotulo">Placas</p>
            <h2 className="titulo mt-1 text-[28px]">{mall.name}</h2>
            <p className="mt-1 text-[14px] text-grafite">Uma placa por entrada e por ponto-chave. O QR abre o mapa no navegador, já posicionado ali — sem baixar app.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="btn-icone -mr-2 -mt-2">
            <X size={20} />
          </button>
        </header>
        <div className="px-6 py-3">
          <PlatesList mall={mall} />
        </div>
        <footer className="flex justify-end gap-2 border-t border-linha px-6 py-4">
          <button type="button" onClick={onClose} className="btn btn-contorno">
            Fechar
          </button>
          <button type="button" onClick={() => window.print()} className="btn btn-asfalto">
            <Printer size={18} /> Imprimir placas
          </button>
        </footer>
      </div>
    </div>
  );
}

/** Publica a cópia de demonstração e mostra o link/QR para apresentar fora do shopping. */
function DemoDialog({ mall, onClose, onPublished }: { mall: BuildingMap; onClose: () => void; onPublished?: () => void }) {
  const [state, setState] = useState<{ status: 'working' } | { status: 'ok'; url: string } | { status: 'error'; message: string }>({ status: 'working' });
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    publishDemoCopy(mall)
      .then((r) => {
        if (!alive) return;
        setState({ status: 'ok', url: r.url });
        onPublished?.();
      })
      .catch((e: unknown) => alive && setState({ status: 'error', message: e instanceof Error ? e.message : 'Falha ao publicar a demonstração.' }));
    return () => {
      alive = false;
    };
    // publica uma vez por abertura
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="modal-fundo">
      <div role="dialog" aria-label="Demonstração" className="modal max-w-[480px]">
        <header className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <p className="rotulo">Demonstração</p>
            <h2 className="titulo mt-1 text-[28px]">{mall.name}</h2>
            <p className="mt-1 text-[14px] text-grafite">
              Uma cópia sem a trava de localização, para abrir em qualquer lugar. No app aparece “Simular caminhada”. O shopping original continua travado.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="btn-icone -mr-2 -mt-2">
            <X size={20} />
          </button>
        </header>
        <div className="px-6 py-5">
          {state.status === 'working' && <p className="text-[15px] text-grafite">Publicando a cópia…</p>}
          {state.status === 'error' && <p className="aviso">{state.message}</p>}
          {state.status === 'ok' && (
            <div className="flex items-center gap-4">
              <QrImage text={state.url} size={240} className="h-32 w-32 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="num break-all text-[13px] text-grafite">{state.url}</p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-contorno"
                    onClick={() => {
                      void navigator.clipboard?.writeText(state.url).then(() => setCopied(true));
                    }}
                  >
                    <Copy size={14} /> {copied ? 'Copiado' : 'Copiar link'}
                  </button>
                  <a href={state.url} target="_blank" rel="noreferrer" className="btn btn-sm btn-asfalto">
                    Abrir
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export const MasterTeamDashboard: React.FC<MasterTeamDashboardProps> = ({
  shoppings,
  liveVersions,
  onSelectShoppingForAdmin,
  onSelectShoppingForApp,
  onCreateShopping,
  onDemoPublished,
}) => {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [demoFor, setDemoFor] = useState<BuildingMap | null>(null);
  const [platesFor, setPlatesFor] = useState<BuildingMap | null>(null);

  const [newName, setNewName] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newState, setNewState] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newEntranceName, setNewEntranceName] = useState('');
  const [floorFile, setFloorFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const published = shoppings.filter((s) => liveVersions[s.id]).length;
  const totalStores = shoppings.reduce((acc, s) => acc + s.units.length, 0);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;

    const stamp = Date.now();
    const floorId = `floor-${stamp}`;
    const newFloor: FloorLevel = {
      id: floorId,
      name: 'Térreo',
      shortName: 'T',
      elevation: 0,
      width: 900,
      height: 600,
      backgroundOpacity: 0.95,
      metersPerPixel: 0.25,
      scaleCalibrated: false,
    };

    const newMall: BuildingMap = {
      id: `novo-${stamp}`,
      name: newName.trim(),
      address: newAddress.trim(),
      city: newCity.trim() || undefined,
      state: newState.trim().toUpperCase() || undefined,
      floors: [newFloor],
      units: [],
      nodes: [
        {
          id: `node-ent-${stamp}`,
          floorId,
          x: 450,
          y: 540,
          type: 'entrance',
          label: newEntranceName.trim() || 'Entrada principal',
        },
      ],
      edges: [],
      verticalConnectors: [],
    };

    setCreating(true);
    setCreateError(null);
    const error = await onCreateShopping(newMall, floorFile);
    setCreating(false);
    if (error) {
      setCreateError(error);
      return;
    }
    setIsCreateOpen(false);
    setNewName('');
    setNewAddress('');
    setNewCity('');
    setNewState('');
    setNewEntranceName('');
    setFloorFile(null);
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="titulo text-[40px]">Shoppings</h1>
          <p className="num mt-1 text-[15px] text-grafite">
            {shoppings.length} {shoppings.length === 1 ? 'cadastrado' : 'cadastrados'} · {published} no ar · {totalStores} lojas mapeadas
          </p>
        </div>
        <button type="button" onClick={() => setIsCreateOpen(true)} className="btn btn-asfalto">
          <Plus size={18} /> Novo shopping
        </button>
      </div>

      {shoppings.length === 0 ? (
        <div className="cartao mt-8 px-8 py-16 text-center">
          <p className="titulo text-[26px]">Nenhum shopping ainda</p>
          <p className="mx-auto mt-2 max-w-[40ch] text-[15px] text-grafite">Cadastre o primeiro shopping, envie a planta e desenhe lojas e corredores.</p>
          <button type="button" onClick={() => setIsCreateOpen(true)} className="btn btn-sinal mt-6">
            <Plus size={18} /> Novo shopping
          </button>
        </div>
      ) : (
        <ul className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {shoppings.map((s) => {
            const live = liveVersions[s.id] ?? null;
            const plan = s.floors[0]?.backgroundImage;
            const uncalibrated = s.floors.some((f) => !f.scaleCalibrated);
            return (
              <li key={s.id} className="cartao flex flex-col overflow-hidden">
                <button
                  type="button"
                  onClick={() => onSelectShoppingForAdmin(s.id)}
                  className="relative block h-36 w-full overflow-hidden bg-trilho text-left"
                  aria-label={`Editar mapa de ${s.name}`}
                >
                  {plan ? (
                    <img src={plan} alt="" className="h-full w-full object-cover" style={{ outline: '1px solid rgba(0,0,0,0.1)', outlineOffset: -1 }} />
                  ) : (
                    <span className="flex h-full items-center justify-center text-[13px] font-medium text-concreto">Sem planta enviada</span>
                  )}
                  <span className={`etiqueta absolute left-3 top-3 ${live ? 'etiqueta-saida' : 'bg-papel'}`}>{live ? `No ar · v${live}` : 'Rascunho'}</span>
                </button>

                <div className="flex flex-1 flex-col p-5">
                  <h2 className="titulo text-[24px]">{s.name}</h2>
                  <p className="mt-1 truncate text-[14px] text-grafite">
                    {[s.address, [s.city, s.state].filter(Boolean).join(' – ')].filter(Boolean).join(' · ') || 'Endereço não informado'}
                  </p>

                  <dl className="mt-4 grid grid-cols-3 gap-2">
                    {(
                      [
                        ['Lojas', s.units.length],
                        ['Entradas', listEntrances(s).length],
                        ['Pisos', s.floors.length],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label}>
                        <dt className="rotulo">{label}</dt>
                        <dd className="num text-[26px] font-bold leading-tight">{value}</dd>
                      </div>
                    ))}
                  </dl>

                  {uncalibrated && <p className="nota mt-4">Escala ainda não calibrada: calibre antes de publicar.</p>}

                  <div className="mt-auto flex items-center gap-2 pt-5">
                    <button type="button" onClick={() => onSelectShoppingForAdmin(s.id)} className="btn btn-asfalto flex-1">
                      Editar mapa
                    </button>
                    <button type="button" onClick={() => onSelectShoppingForApp(s.id)} className="btn-icone bg-trilho" aria-label="Pré-visualizar no app" title="Pré-visualizar no app">
                      <Smartphone size={20} />
                    </button>
                    <button type="button" onClick={() => setPlatesFor(s)} className="btn-icone bg-trilho" aria-label="Placas de QR Code" title="Placas de QR Code">
                      <QrCode size={20} />
                    </button>
                    {!s.id.endsWith('-demo') && (
                      <button type="button" onClick={() => setDemoFor(s)} className="btn-icone bg-trilho" aria-label="Criar demonstração" title="Criar demonstração (sem trava de localização)">
                        <Play size={20} />
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {isCreateOpen && (
        <div className="modal-fundo">
          <form onSubmit={handleCreateSubmit} role="dialog" aria-label="Novo shopping" className="modal max-w-[480px]">
            <header className="flex items-start justify-between gap-4 px-6 pt-6">
              <div>
                <p className="rotulo">Cadastro</p>
                <h2 className="titulo mt-1 text-[28px]">Novo shopping</h2>
              </div>
              <button type="button" onClick={() => setIsCreateOpen(false)} aria-label="Fechar" className="btn-icone -mr-2 -mt-2">
                <X size={20} />
              </button>
            </header>

            <div className="space-y-4 px-6 py-5">
              <label className="block">
                <span className="rotulo-campo">Nome</span>
                <input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex.: Shopping Central" className="campo" />
              </label>
              <label className="block">
                <span className="rotulo-campo">Endereço</span>
                <input value={newAddress} onChange={(e) => setNewAddress(e.target.value)} placeholder="Rua, número, bairro" className="campo" />
              </label>
              <div className="grid grid-cols-[1fr_88px] gap-3">
                <label className="block">
                  <span className="rotulo-campo">Cidade</span>
                  <input value={newCity} onChange={(e) => setNewCity(e.target.value)} className="campo" />
                </label>
                <label className="block">
                  <span className="rotulo-campo">UF</span>
                  <input value={newState} onChange={(e) => setNewState(e.target.value)} maxLength={2} className="campo uppercase" />
                </label>
              </div>
              <label className="block">
                <span className="rotulo-campo">Nome da primeira entrada</span>
                <input value={newEntranceName} onChange={(e) => setNewEntranceName(e.target.value)} placeholder="Entrada principal" className="campo" />
              </label>
              <div>
                <span className="rotulo-campo">Planta do térreo (opcional)</span>
                <label className="flex h-12 cursor-pointer items-center gap-3 rounded-[10px] border border-dashed border-linha-forte px-3 text-[14px] text-grafite hover:bg-piso">
                  <ImagePlus size={18} className="shrink-0" />
                  <span className="truncate">{floorFile ? floorFile.name : 'Escolher imagem (PNG, JPEG ou WebP até 10 MB)'}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" className="hidden" onChange={(e) => setFloorFile(e.target.files?.[0] ?? null)} />
                </label>
              </div>
              {createError && (
                <p role="alert" className="aviso">
                  {createError}
                </p>
              )}
            </div>

            <footer className="flex justify-end gap-2 border-t border-linha px-6 py-4">
              <button type="button" onClick={() => setIsCreateOpen(false)} className="btn btn-contorno">
                Cancelar
              </button>
              <button type="submit" disabled={creating} className="btn btn-asfalto">
                {creating ? 'Criando…' : 'Criar shopping'}
              </button>
            </footer>
          </form>
        </div>
      )}

      {platesFor && <PlatesDialog mall={platesFor} onClose={() => setPlatesFor(null)} />}
      {demoFor && <DemoDialog mall={demoFor} onClose={() => setDemoFor(null)} onPublished={onDemoPublished} />}
    </div>
  );
};
