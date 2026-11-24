import { useMemo, useState } from 'react';
import { ArrowLeft, WifiOff } from 'lucide-react';
import { EntryScreen } from './screens/EntryScreen';
import { StoresScreen, type StoreChoice } from './screens/StoresScreen';
import { DestinationScreen } from './screens/DestinationScreen';
import { NavigationScreen } from './screens/NavigationScreen';
import { StepsScreen } from './screens/StepsScreen';
import { ArrivedScreen } from './screens/ArrivedScreen';
import { QrImage } from './components/QrImage';
import type { BuildingMap, StoreUnit, UserProfile } from './types/map';
import { listEntrances, resolveUnitDoorNode } from './utils/mapRules';
import { routeDistancesFrom } from './utils/pathfinding';
import { primeSensors } from './utils/sensorPermissions';
import { haptics } from './utils/haptics';
import { Marca } from './ui/kit';

type Tela = 'entrada' | 'lojas' | 'destino' | 'rota' | 'passos' | 'chegada';

/** Para onde a pessoa está indo: a porta de uma loja ou uma saída do shopping. */
type Destino =
  | { tipo: 'loja'; unit: StoreUnit; nodeId: string; nome: string; metros: number }
  | { tipo: 'saida'; nodeId: string; nome: string };

export interface ClientAppProps {
  shoppings: BuildingMap[];
  activeShopping: BuildingMap;
  mapInfo: { source: 'network' | 'cache' | 'draft'; version: number; fetchedAt: number } | null;
  isStaff: boolean;
  onSwitchShopping: (id: string) => void;
  onOpenAdmin: () => void;
  onOtherMall: (url: string) => void;
}

/** Interpreta ?entrance= e ?store= (links de QR). Só aceita ids exatos que existem no mapa. */
function readDeepLink(map: BuildingMap): { origem: string; tela: Tela; destino: Destino | null; aviso: string | null } {
  const params = new URLSearchParams(window.location.search);
  const entrances = listEntrances(map);
  const entranceParam = params.get('entrance');
  const entrance = entranceParam ? entrances.find((e) => e.id === entranceParam) : undefined;
  const origem = entrance?.id ?? '';
  const aviso = entranceParam && !entrance ? 'Esta placa não está mais ativa neste shopping. Escolha sua entrada na lista.' : null;

  const storeParam = params.get('store');
  const unit = storeParam ? map.units.find((u) => u.id === storeParam) : undefined;
  if (entrance && unit) {
    const door = resolveUnitDoorNode(map, unit);
    const meters = door ? routeDistancesFrom(map, entrance.id, entrance.type === 'courier_parking' ? 'courier' : 'customer').get(door.id) : undefined;
    if (door && meters !== undefined) {
      return { origem, tela: 'destino', destino: { tipo: 'loja', unit, nodeId: door.id, nome: unit.name, metros: Math.round(meters) }, aviso };
    }
  }
  return { origem, tela: entrance ? 'lojas' : 'entrada', destino: null, aviso };
}

export function ClientApp({ shoppings, activeShopping, mapInfo, isStaff, onSwitchShopping, onOpenAdmin, onOtherMall }: ClientAppProps) {
  const inicial = useMemo(() => readDeepLink(activeShopping), [activeShopping]);
  // Link de demonstração (?demo=1): mostra "Simular caminhada" para apresentar fora do shopping.
  const demo = useMemo(() => new URLSearchParams(window.location.search).get('demo') === '1', []);
  const [tela, setTela] = useState<Tela>(inicial.tela);
  // Visitante por padrão; quem lê a placa do ponto de motoboys já entra no modo entregador.
  const perfilDoPonto = (nodeId: string): UserProfile =>
    activeShopping.nodes.find((n) => n.id === nodeId)?.type === 'courier_parking' ? 'courier' : 'customer';
  const [perfil, setPerfil] = useState<UserProfile>(() => perfilDoPonto(inicial.origem));
  const [origem, setOrigem] = useState<string>(inicial.origem);
  const [destino, setDestino] = useState<Destino | null>(inicial.destino);

  const ir = (t: Tela) => {
    haptics.light();
    setTela(t);
  };

  const escolherLoja = (c: StoreChoice) => {
    setDestino({ tipo: 'loja', unit: c.unit, nodeId: c.doorNodeId, nome: c.unit.name, metros: c.meters });
    ir('destino');
  };

  const urlAtual = `${window.location.origin}/?mall=${encodeURIComponent(activeShopping.id)}`;

  let conteudo: React.ReactNode;
  if (tela === 'entrada' || !origem) {
    conteudo = (
      <EntryScreen
        buildingMap={activeShopping}
        notice={inicial.aviso}
        onOtherMall={onOtherMall}
        onScanned={(id) => {
          setOrigem(id);
          setPerfil(perfilDoPonto(id));
          setDestino(null);
          ir('lojas');
        }}
      />
    );
  } else if (tela === 'lojas' || !destino) {
    conteudo = (
      <StoresScreen
        buildingMap={activeShopping}
        originId={origem}
        userProfile={perfil}
        onToggleProfile={setPerfil}
        onSelect={escolherLoja}
        onSelectExit={(exit) => {
          void primeSensors();
          setDestino({ tipo: 'saida', nodeId: exit.id, nome: exit.label || 'Saída' });
          ir('rota');
        }}
        onChangeOrigin={() => ir('entrada')}
      />
    );
  } else if (tela === 'destino' && destino.tipo === 'loja') {
    conteudo = (
      <DestinationScreen
        buildingMap={activeShopping}
        unit={destino.unit}
        meters={destino.metros}
        originId={origem}
        targetNodeId={destino.nodeId}
        userProfile={perfil}
        onBack={() => ir('lojas')}
        onStartRoute={() => ir('rota')}
      />
    );
  } else if (tela === 'chegada') {
    conteudo = (
      <ArrivedScreen
        buildingMap={activeShopping}
        hereNodeId={destino.nodeId}
        destName={destino.nome}
        unit={destino.tipo === 'loja' ? destino.unit : null}
        userProfile={perfil}
        onAnotherStore={() => {
          setOrigem(destino.nodeId); // a próxima rota parte de onde a pessoa está agora
          setDestino(null);
          ir('lojas');
        }}
        onGoToExit={(exit) => {
          setOrigem(destino.nodeId);
          setDestino({ tipo: 'saida', nodeId: exit.id, nome: exit.label || 'Saída' });
          ir('rota');
        }}
        onFinish={() => {
          setOrigem('');
          setDestino(null);
          ir('entrada');
        }}
      />
    );
  } else {
    conteudo = (
      <NavigationScreen
        key={`${origem}>${destino.nodeId}`}
        buildingMap={activeShopping}
        originId={origem}
        targetNodeId={destino.nodeId}
        destName={destino.nome}
        selectedUnitId={destino.tipo === 'loja' ? destino.unit.id : null}
        userProfile={perfil}
        devTools={isStaff || demo}
        onBack={() => ir(destino.tipo === 'loja' ? 'destino' : 'chegada')}
        onSteps={() => ir('passos')}
        onArrived={() => ir('chegada')}
        onReroute={(from) => setOrigem(from)}
      />
    );
    // O passo a passo abre por cima da navegação, que continua montada (não perde o progresso).
    if (tela === 'passos') {
      conteudo = (
        <>
          {conteudo}
          <div className="tela-entra absolute inset-0 z-40">
            <StepsScreen
              buildingMap={activeShopping}
              originId={origem}
              targetNodeId={destino.nodeId}
              destName={destino.nome}
              userProfile={perfil}
              onBack={() => ir('rota')}
              onArrived={() => ir('chegada')}
            />
          </div>
        </>
      );
    }
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-piso [overscroll-behavior:none]">
      {isStaff && (
        <div className="sobre-escuro flex shrink-0 items-center gap-3 bg-asfalto px-3 py-2 text-white">
          <button type="button" onClick={onOpenAdmin} className="btn btn-sm btn-escuro-contorno">
            <ArrowLeft size={14} /> Editor
          </button>
          <span className="min-w-0 flex-1 truncate text-[13px] text-white/70">
            {mapInfo?.source === 'draft' ? 'Pré-visualização do rascunho — ainda não publicado' : `Versão publicada ${mapInfo?.version ?? ''}`}
          </span>
          {shoppings.length > 1 && (
            <select
              value={activeShopping.id}
              onChange={(e) => onSwitchShopping(e.target.value)}
              aria-label="Shopping"
              className="h-8 max-w-[45%] rounded-[8px] border border-white/20 bg-asfalto-2 px-2 text-[13px] font-medium text-white"
            >
              {shoppings.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {demo && !isStaff && (
        <div role="status" className="flex shrink-0 items-center justify-center gap-2 bg-asfalto px-3 py-1.5 text-[13px] font-semibold text-faixa">
          Demonstração · a posição pode ser simulada
        </div>
      )}

      {mapInfo?.source === 'cache' && (
        <div role="status" className="flex shrink-0 items-center justify-center gap-2 bg-faixa px-3 py-1.5 text-[13px] font-semibold text-asfalto">
          <WifiOff size={14} />
          Sem internet · mapa de {new Date(mapInfo.fetchedAt).toLocaleDateString('pt-BR')}
        </div>
      )}

      <div className="flex min-h-0 flex-1 justify-center lg:items-center lg:gap-16 lg:px-10 lg:py-8">
        {/* No computador, o app é uma coluna de celular; ao lado, o convite para abrir no aparelho certo. */}
        <aside className="hidden max-w-[300px] lg:block">
          <Marca />
          <h2 className="titulo mt-8 text-[40px]">{activeShopping.name}</h2>
          <p className="mt-3 text-[16px] text-grafite">
            Rotas a pé da entrada até a loja. Feito para usar no celular, andando pelo shopping.
          </p>
          <div className="cartao mt-8 inline-flex items-center gap-4 p-4">
            <QrImage text={urlAtual} size={112} className="h-28 w-28" />
            <p className="max-w-[9rem] text-[14px] leading-snug text-grafite">
              Aponte a câmera do celular para <span className="font-semibold text-asfalto">abrir este mapa</span>.
            </p>
          </div>
        </aside>

        <main
          key={tela === 'passos' ? 'rota' : tela}
          className="tela-entra relative h-full w-full max-w-[440px] overflow-hidden bg-papel lg:max-h-[860px] lg:rounded-[24px] lg:shadow-[0_0_0_1px_var(--color-linha),0_24px_60px_-20px_rgb(22_24_28/0.25)]"
        >
          {conteudo}
        </main>
      </div>
    </div>
  );
}
