import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, Download, KeyRound, LogOut, Smartphone } from 'lucide-react';
import { ClientApp } from './ClientApp';
import { ChangePasswordDialog } from './components/ChangePasswordDialog';
import { GeoGate } from './components/GeoGate';
import { LoginScreen, MapErrorScreen, NoMallScreen, SetPasswordScreen, Splash } from './components/StateScreens';
import { adminApi, slugify, type MallSummary } from './api/admin';
import { ApiError } from './api/http';
import {
  getLastMallId,
  loadPublishedMap,
  MapUnavailableError,
  purgeLegacyStorage,
  type LoadedMap,
} from './api/mapPackage';
import { logout, restoreSession, useSession } from './api/session';
import { useAdminCatalog, type SaveState } from './state/useAdminCatalog';
import type { BuildingMap } from './types/map';
import { Marca } from './ui/kit';

// Código da equipe (editor, gráficos, publicação) só é baixado por quem faz login: o entregador baixa um app bem menor.
const AdminPanel = lazy(() => import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })));
const MasterTeamDashboard = lazy(() => import('./components/MasterTeamDashboard').then((m) => ({ default: m.MasterTeamDashboard })));
const PublishPanel = lazy(() => import('./components/PublishPanel').then((m) => ({ default: m.PublishPanel })));

export type AppSystemMode = 'master' | 'mall_admin' | 'client_app';

/** Token do link "definir senha" (vem no fragmento #definir-senha=...). Tirado da barra de endereço na hora. */
function takeResetToken(): string | null {
  const m = /(?:^#|&)definir-senha=([A-Za-z0-9_-]{20,200})/.exec(window.location.hash);
  if (!m) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return m[1];
}

function initialMode(): AppSystemMode {
  const params = new URLSearchParams(window.location.search);
  const urlMode = params.get('mode');
  if (urlMode === 'master' || urlMode === 'mall_admin' || urlMode === 'client_app') return urlMode;
  // Celular, ou qualquer link vindo de placa (QR), abre direto o app de navegação.
  if (window.innerWidth < 768 || params.get('mall') || params.get('entrance') || params.get('qr') || params.get('app')) {
    return 'client_app';
  }
  return 'master';
}

const SAVE_LABEL: Record<SaveState, { text: string; tone: string }> = {
  idle: { text: 'Tudo salvo', tone: 'text-concreto' },
  dirty: { text: 'Alterações não salvas…', tone: 'text-grafite' },
  saving: { text: 'Salvando…', tone: 'text-grafite' },
  saved: { text: 'Tudo salvo', tone: 'text-saida' },
  conflict: { text: 'Conflito: recarregue', tone: 'text-alerta' },
  error: { text: 'Falha ao salvar', tone: 'text-alerta' },
};

function downloadJson(map: BuildingMap): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(map, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${map.id}-minha-versao.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function App() {
  const session = useSession();
  const [systemMode, setSystemMode] = useState<AppSystemMode>(initialMode);
  const [adminMallId, setAdminMallId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('mall'));
  const [clientMallId, setClientMallId] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('mall') ?? getLastMallId(),
  );
  const [previewDraft, setPreviewDraft] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [senhaOpen, setSenhaOpen] = useState(false);
  const [resetToken, setResetToken] = useState<string | null>(takeResetToken);
  // Link aberto com o app já carregado nesta aba: só o "#" muda, a página não recarrega
  useEffect(() => {
    const onHash = () => {
      const t = takeResetToken();
      if (t) setResetToken(t);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  type ClientState = { status: 'loading' } | { status: 'ready'; loaded: LoadedMap } | { status: 'error'; error: MapUnavailableError };
  // O resultado guarda a chave (shopping + tentativa) que o gerou: chave diferente = ainda carregando.
  const [clientResult, setClientResult] = useState<{ key: string; value: ClientState } | null>(null);

  useEffect(() => {
    purgeLegacyStorage();
    void restoreSession();
  }, []);

  const isStaff = session.status === 'authed';
  // Quem administra um único shopping nunca vê o console da rede inteira.
  const mode: AppSystemMode = session.user?.role === 'mall_admin' && systemMode === 'master' ? 'mall_admin' : systemMode;
  const catalog = useAdminCatalog(isStaff && (mode !== 'client_app' || previewDraft));

  const activeAdminId =
    (adminMallId && catalog.entries[adminMallId] ? adminMallId : null) ??
    (session.user?.mallId && catalog.entries[session.user.mallId] ? session.user.mallId : null) ??
    catalog.maps[0]?.id ??
    null;
  const adminMap = activeAdminId ? catalog.entries[activeAdminId]?.map : undefined;

  // ---- App do cliente: mapa publicado (ou rascunho, só na pré-visualização da equipe) ----
  const draftPreviewMap = previewDraft && clientMallId ? catalog.entries[clientMallId]?.map : undefined;
  const clientKey = `${clientMallId ?? ''}:${reloadKey}`;
  useEffect(() => {
    if (mode !== 'client_app' || previewDraft || !clientMallId) return;
    let alive = true;
    loadPublishedMap(clientMallId)
      .then((loaded) => alive && setClientResult({ key: clientKey, value: { status: 'ready', loaded } }))
      .catch((e: unknown) => {
        if (!alive) return;
        const error = e instanceof MapUnavailableError ? e : new MapUnavailableError('offline', 'Não foi possível carregar o mapa.');
        setClientResult({ key: clientKey, value: { status: 'error', error } });
      });
    return () => {
      alive = false;
    };
  }, [mode, previewDraft, clientMallId, clientKey]);
  const clientState: ClientState = clientResult?.key === clientKey ? clientResult.value : { status: 'loading' };

  const openClient = useCallback((mallId: string) => {
    setClientMallId(mallId);
    setPreviewDraft(true);
    setSystemMode('client_app');
  }, []);

  const goAdmin = useCallback((next: AppSystemMode) => {
    setPreviewDraft(false);
    setSystemMode(next);
  }, []);

  const handleCreate = async (draft: BuildingMap, image: File | null): Promise<string | null> => {
    const base = slugify(draft.name);
    let slug = base;
    let created: MallSummary | null = null;
    for (let i = 0; i < 4 && !created; i++) {
      try {
        created = await adminApi.createMall(slug, draft.name, draft.address);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'MALL_EXISTS') {
          slug = `${base}-${i + 2}`.slice(0, 50);
          continue;
        }
        return e instanceof ApiError ? e.message : 'Falha ao criar o shopping.';
      }
    }
    if (!created) return 'Já existe um shopping com nome muito parecido. Use outro nome.';
    try {
      const rev0 = (await adminApi.getDraft(slug)).rev;
      let floors = draft.floors;
      if (image) {
        const planFile = await import('./utils/planFile');
        const up = await adminApi.uploadImage(slug, planFile.isPdf(image) ? await planFile.renderPdfPage(image, 1) : image);
        const scale = 1000 / Math.max(up.width, up.height);
        floors = floors.map((f, i) =>
          i === 0 ? { ...f, backgroundImage: up.url, width: Math.round(up.width * scale), height: Math.round(up.height * scale) } : f,
        );
      }
      const map: BuildingMap = { ...draft, id: slug, floors };
      const res = await adminApi.saveDraft(slug, rev0, map);
      catalog.addMall(created, { map, rev: res.rev, liveVersion: null, updatedBy: session.user?.email ?? null });
      setAdminMallId(slug);
      goAdmin('mall_admin');
      return null;
    } catch (e) {
      void catalog.load();
      return `O shopping foi criado, mas a planta não pôde ser salva (${e instanceof ApiError ? e.message : 'erro de conexão'}). Abra-o na lista e envie a planta de novo.`;
    }
  };

  if (resetToken) {
    return (
      <SetPasswordScreen
        token={resetToken}
        onDone={() => {
          setResetToken(null);
          goAdmin('master');
        }}
      />
    );
  }

  // ================= CLIENTE =================
  if (mode === 'client_app') {
    const staffLogin = () => goAdmin('master');
    if (previewDraft) {
      if (catalog.loading || !draftPreviewMap) return <Splash label="Carregando rascunho…" />;
      return (
        <ClientApp
          key={draftPreviewMap.id}
          shoppings={catalog.maps}
          activeShopping={draftPreviewMap}
          mapInfo={{ source: 'draft', version: 0, fetchedAt: 0 }}
          isStaff={isStaff}
          onSwitchShopping={(id) => setClientMallId(id)}
          onOpenAdmin={() => {
            setAdminMallId(draftPreviewMap.id);
            goAdmin('mall_admin');
          }}
          onOtherMall={(url) => window.location.assign(url)}
        />
      );
    }
    if (!clientMallId) return <NoMallScreen onStaffLogin={staffLogin} />;
    if (clientState.status === 'loading') return <Splash label="Baixando o mapa do shopping…" />;
    if (clientState.status === 'error') {
      return (
        <MapErrorScreen
          reason={clientState.error.reason}
          message={clientState.error.message}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      );
    }
    const { loaded } = clientState;
    return (
      <GeoGate mallId={loaded.map.id} mallName={loaded.map.name} location={loaded.map.location} bypass={isStaff}>
        <ClientApp
          key={loaded.map.id}
          shoppings={[loaded.map]}
          activeShopping={loaded.map}
          mapInfo={{ source: loaded.source, version: loaded.version, fetchedAt: loaded.fetchedAt }}
          isStaff={isStaff}
          onSwitchShopping={() => undefined}
          onOpenAdmin={() => {
            setAdminMallId(loaded.map.id);
            goAdmin('mall_admin');
          }}
          onOtherMall={(url) => window.location.assign(url)}
        />
      </GeoGate>
    );
  }

  // ================= EQUIPE / ADMIN DO SHOPPING =================
  if (session.status === 'unknown') return <Splash label="Verificando sessão…" />;
  if (!isStaff) return <LoginScreen onBackToApp={clientMallId ? () => goAdmin('client_app') : undefined} />;
  if (catalog.loading && catalog.maps.length === 0) return <Splash label="Carregando shoppings…" />;
  if (catalog.loadError) {
    return <MapErrorScreen reason="offline" message={catalog.loadError} onRetry={() => void catalog.load()} />;
  }

  const saveInfo = SAVE_LABEL[catalog.saveState];
  const isMaster = session.user?.role === 'master';

  const conta = (
    <div className="flex items-center gap-1 pl-2">
      <span className="hidden max-w-[180px] truncate text-[13px] text-concreto xl:inline">{session.user?.email}</span>
      <button type="button" onClick={() => setSenhaOpen(true)} className="btn-icone" aria-label="Trocar senha" title="Trocar senha">
        <KeyRound size={18} />
      </button>
      <button type="button" onClick={logout} className="btn-icone" aria-label="Sair" title="Sair">
        <LogOut size={18} />
      </button>
      {senhaOpen && <ChangePasswordDialog email={session.user?.email ?? ''} onClose={() => setSenhaOpen(false)} />}
    </div>
  );

  const estadoSalvar = (
    <span className={`flex items-center gap-1.5 text-[13px] font-medium ${saveInfo.tone}`} aria-live="polite">
      {catalog.saveState === 'saved' && <Check size={14} strokeWidth={2.5} />}
      {(catalog.saveState === 'conflict' || catalog.saveState === 'error') && <AlertTriangle size={14} />}
      {catalog.saveState === 'error' && catalog.saveError ? catalog.saveError : saveInfo.text}
    </span>
  );

  const conflictBanner = catalog.conflict && (
    <div role="alert" className="flex shrink-0 flex-wrap items-center gap-3 bg-alerta px-6 py-2.5 text-[14px] text-white">
      <AlertTriangle size={16} className="shrink-0" />
      <span className="min-w-[16rem] flex-1">
        {catalog.conflict.updatedBy ?? 'Outra pessoa'} salvou alterações neste mapa antes de você. As suas últimas alterações
        <strong> não foram gravadas</strong> e nada foi sobrescrito.
      </span>
      {adminMap && (
        <button type="button" onClick={() => downloadJson(adminMap)} className="btn btn-sm btn-escuro-contorno">
          <Download size={14} /> Baixar minha versão
        </button>
      )}
      <button type="button" onClick={() => void catalog.load()} className="btn btn-sm bg-white text-alerta">
        Recarregar do servidor
      </button>
    </div>
  );

  if (mode === 'master') {
    return (
      <div className="flex min-h-dvh flex-col bg-piso">
        <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-linha bg-piso/95 px-6 backdrop-blur">
          <Marca />
          <div className="flex items-center gap-3">
            {estadoSalvar}
            {conta}
          </div>
        </header>
        {conflictBanner}
        <main className="flex-1">
          <Suspense fallback={<Splash label="Carregando…" />}>
            <MasterTeamDashboard
              shoppings={catalog.maps}
              liveVersions={Object.fromEntries(catalog.maps.map((m) => [m.id, catalog.entries[m.id]?.liveVersion ?? null]))}
              onSelectShoppingForAdmin={(id) => {
                setAdminMallId(id);
                goAdmin('mall_admin');
              }}
              onSelectShoppingForApp={openClient}
              onCreateShopping={handleCreate}
              onDemoPublished={() => void catalog.load()}
            />
          </Suspense>
        </main>
      </div>
    );
  }

  if (!adminMap || !activeAdminId) {
    return (
      <MapErrorScreen
        reason="not_found"
        message={isMaster ? 'Nenhum shopping cadastrado ainda.' : 'Sua conta ainda não está ligada a nenhum shopping. Fale com a equipe do Por Aqui.'}
        onRetry={() => (isMaster ? goAdmin('master') : void catalog.load())}
      />
    );
  }

  const entry = catalog.entries[activeAdminId];
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-piso">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-linha px-4">
        {isMaster ? (
          <button type="button" onClick={() => goAdmin('master')} className="btn btn-sm btn-fantasma -ml-1">
            <ArrowLeft size={16} /> Shoppings
          </button>
        ) : (
          <Marca compacta />
        )}
        <span className="h-5 w-px bg-linha-forte" />
        {catalog.maps.length > 1 ? (
          <select
            value={activeAdminId}
            onChange={(e) => setAdminMallId(e.target.value)}
            aria-label="Shopping em edição"
            className="h-9 max-w-[260px] rounded-[8px] border-0 bg-transparent pr-1 text-[16px] font-semibold outline-none hover:bg-linha"
          >
            {catalog.maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="truncate text-[16px] font-semibold">{adminMap.name}</span>
        )}
        <span className={`etiqueta ${entry?.liveVersion ? 'etiqueta-saida' : ''}`}>{entry?.liveVersion ? `No ar · v${entry.liveVersion}` : 'Nunca publicado'}</span>

        <div className="ml-auto flex items-center gap-2">
          {estadoSalvar}
          <button type="button" onClick={() => openClient(activeAdminId)} className="btn btn-sm btn-contorno" title="Ver o rascunho como o entregador verá">
            <Smartphone size={15} /> <span className="hidden md:inline">Pré-visualizar</span>
          </button>
          <button type="button" onClick={() => setPublishOpen(true)} className="btn btn-sm btn-sinal">
            Validar e publicar
          </button>
          {conta}
        </div>
      </header>
      {conflictBanner}

      <div className="min-h-0 flex-1">
        <Suspense fallback={<Splash label="Carregando editor…" />}>
          <AdminPanel
            key={activeAdminId}
            buildingMap={adminMap}
            onUpdateMap={catalog.updateMap}
            onResetMap={() => {
              if (confirm('Descartar as alterações não salvas e recarregar o mapa do servidor?')) void catalog.load();
            }}
          />
        </Suspense>
      </div>

      {publishOpen && (
        <Suspense fallback={null}>
          <PublishPanel
            mall={adminMap}
            saveNow={catalog.saveNow}
            getRev={catalog.getRev}
            onMapChange={catalog.updateMap}
            onLiveVersionChange={(v) => {
              catalog.setLiveVersion(activeAdminId, v);
              void catalog.refreshSummaries();
            }}
            onClose={() => setPublishOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
