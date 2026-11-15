import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Ruler, X } from 'lucide-react';
import { adminApi, type Issue, type ValidationReport, type VersionRow } from '../api/admin';
import { ApiError } from '../api/http';
import type { BuildingMap, FloorLevel } from '../types/map';
import { calibrateFloor, computeScale, pixelDistance } from '../utils/calibration';
import { Carregando } from '../ui/kit';

interface PublishPanelProps {
  mall: BuildingMap;
  saveNow: () => Promise<boolean>;
  getRev: (id: string) => number;
  onMapChange: (map: BuildingMap) => void;
  onLiveVersionChange: (version: number) => void;
  onClose: () => void;
}

function ScaleCalibration({ floor, map, onApply }: { floor: FloorLevel; map: BuildingMap; onApply: (mpp: number) => void }) {
  const nodes = map.nodes.filter((n) => n.floorId === floor.id);
  const [aId, setAId] = useState('');
  const [bId, setBId] = useState('');
  const [meters, setMeters] = useState('');
  const a = nodes.find((n) => n.id === aId);
  const b = nodes.find((n) => n.id === bId);
  const check = computeScale(a, b, Number(meters.replace(',', '.')));

  const picker = (name: string, value: string, set: (v: string) => void) => (
    <label className="block">
      <span className="rotulo-campo">Ponto {name}</span>
      <select value={value} onChange={(e) => set(e.target.value)} className="campo campo-sm">
        <option value="">Escolher…</option>
        {nodes.map((n) => (
          <option key={n.id} value={n.id}>
            {n.label || n.id}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="mt-2 rounded-[12px] bg-piso p-4">
      <p className="flex items-start gap-2 text-[14px] text-grafite">
        <Ruler size={18} className="mt-0.5 shrink-0 text-asfalto" />
        <span>
          Calibre a escala de <strong className="text-asfalto">{floor.name}</strong>: escolha dois pontos do mapa cuja distância real você conhece
          (planta cotada ou trena).
        </span>
      </p>
      <div className="mt-3 grid grid-cols-[1fr_1fr_auto_auto] items-end gap-2">
        {picker('A', aId, setAId)}
        {picker('B', bId, setBId)}
        <label className="block w-28">
          <span className="rotulo-campo">Distância (m)</span>
          <input inputMode="decimal" value={meters} onChange={(e) => setMeters(e.target.value)} placeholder="0" className="campo campo-sm num" />
        </label>
        <button type="button" disabled={!check.ok} onClick={() => check.ok && onApply(check.metersPerPixel)} className="btn btn-sm btn-asfalto">
          Aplicar
        </button>
      </div>
      {a && b && (
        <p className="num mt-2 text-[13px] text-concreto">
          {Math.round(pixelDistance(a, b))} px no mapa{check.ok ? ` → ${check.metersPerPixel.toFixed(4)} m por px` : ''}
        </p>
      )}
      {!check.ok && meters && a && b && <p className="aviso mt-2">{check.reason}</p>}
    </div>
  );
}

function IssueList({ issues, tone }: { issues: Issue[]; tone: 'error' | 'warning' }) {
  if (!issues.length) return null;
  return (
    <ul className="space-y-1.5">
      {issues.map((i, idx) => (
        <li key={`${i.code}-${idx}`} className={`flex gap-2.5 ${tone === 'error' ? 'aviso' : 'nota'}`}>
          {tone === 'error' ? <X size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
          <span>{i.message}</span>
        </li>
      ))}
    </ul>
  );
}

export function PublishPanel({ mall, saveNow, getRev, onMapChange, onLiveVersionChange, onClose }: PublishPanelProps) {
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [busy, setBusy] = useState<'validating' | 'publishing' | 'rollback' | null>('validating');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const revalidate = useCallback(async () => {
    setBusy('validating');
    setError(null);
    try {
      if (!(await saveNow())) {
        setError('O rascunho ainda não foi salvo (conflito com outra pessoa ou falha de conexão). Resolva isso antes de publicar.');
        return;
      }
      setReport(await adminApi.validate(mall.id));
      setVersions(await adminApi.versions(mall.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível validar o mapa.');
    } finally {
      setBusy(null);
    }
  }, [mall.id, saveNow]);

  useEffect(() => {
    void revalidate();
    // roda uma vez ao abrir; revalidações seguintes são manuais
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const publish = async () => {
    setBusy('publishing');
    setError(null);
    try {
      const res = await adminApi.publish(mall.id, getRev(mall.id), note.trim() || undefined);
      setDone(res.version);
      onLiveVersionChange(res.version);
      setVersions(await adminApi.versions(mall.id));
      setNote('');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VALIDATION_FAILED') setReport(e.detail.report as ValidationReport);
      setError(e instanceof ApiError ? e.message : 'Falha ao publicar.');
    } finally {
      setBusy(null);
    }
  };

  const rollback = async (v: VersionRow) => {
    if (!confirm(`Voltar o app dos entregadores para a versão ${v.version}? A versão atual deixa de ser a ativa (continua no histórico).`)) return;
    setBusy('rollback');
    setError(null);
    try {
      const res = await adminApi.rollback(mall.id, v.version);
      onLiveVersionChange(res.liveVersion);
      setVersions(await adminApi.versions(mall.id));
      setDone(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Falha ao voltar a versão.');
    } finally {
      setBusy(null);
    }
  };

  const uncalibrated = (report?.errors ?? []).filter((e) => e.code === 'FLOOR_SCALE_UNCALIBRATED' && e.ref?.type === 'floor');
  const otherErrors = (report?.errors ?? []).filter((e) => e.code !== 'FLOOR_SCALE_UNCALIBRATED');

  return (
    <div className="modal-fundo">
      <div role="dialog" aria-label="Publicar mapa" className="modal max-w-[640px]">
        <header className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <p className="rotulo">Publicar</p>
            <h2 className="titulo mt-1 text-[28px]">{mall.name}</h2>
            <p className="mt-1 text-[14px] text-grafite">Os entregadores só veem o mapa depois de validado e publicado.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="btn-icone -mr-2 -mt-2">
            <X size={20} />
          </button>
        </header>

        <div className="space-y-4 px-6 py-5">
          {busy === 'validating' && <Carregando texto="Salvando e simulando todas as rotas…" />}
          {error && (
            <p role="alert" className="aviso">
              {error}
            </p>
          )}
          {done !== null && (
            <p role="status" className="flex items-center gap-2 rounded-[10px] bg-saida-clara px-3 py-2.5 text-[14px] font-medium text-saida">
              <Check size={18} strokeWidth={2.5} /> Versão {done} publicada. Os entregadores já recebem este mapa.
            </p>
          )}

          {report && (
            <>
              <div className={`flex items-center gap-3 rounded-[12px] px-4 py-3 ${report.ok ? 'bg-saida-clara text-saida' : 'bg-alerta-clara text-alerta'}`}>
                {report.ok ? <Check size={22} strokeWidth={2.5} /> : <X size={22} strokeWidth={2.5} />}
                <div>
                  <p className="text-[16px] font-semibold leading-tight">
                    {report.ok ? 'Pronto para publicar' : `${report.errors.length} ${report.errors.length === 1 ? 'problema impede' : 'problemas impedem'} a publicação`}
                  </p>
                  <p className="num text-[13px] opacity-80">
                    {report.stats.routes_checked ?? 0} rotas simuladas · {report.stats.units ?? 0} lojas · maior rota {report.stats.longest_courier_route_m ?? 0} m
                  </p>
                </div>
              </div>

              {uncalibrated.map((e) => {
                const floor = mall.floors.find((f) => f.id === e.ref?.id);
                return (
                  <div key={e.ref?.id}>
                    <IssueList issues={[e]} tone="error" />
                    {floor && (
                      <ScaleCalibration
                        floor={floor}
                        map={mall}
                        onApply={(mpp) => {
                          onMapChange(calibrateFloor(mall, floor.id, mpp));
                          setReport(null);
                          setTimeout(() => void revalidate(), 0);
                        }}
                      />
                    )}
                  </div>
                );
              })}
              <IssueList issues={otherErrors} tone="error" />
              {report.warnings.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-[14px] font-semibold text-grafite">
                    {report.warnings.length} {report.warnings.length === 1 ? 'aviso' : 'avisos'} que não bloqueiam
                  </summary>
                  <div className="mt-2">
                    <IssueList issues={report.warnings} tone="warning" />
                  </div>
                </details>
              )}

              <div className="flex items-end gap-2 border-t border-linha pt-4">
                <label className="block flex-1">
                  <span className="rotulo-campo">Nota da versão (opcional)</span>
                  <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="O que mudou?" className="campo" />
                </label>
                <button type="button" onClick={() => void revalidate()} disabled={busy !== null} className="btn btn-contorno">
                  Revalidar
                </button>
                <button type="button" onClick={publish} disabled={!report.ok || busy !== null} className="btn btn-sinal">
                  {busy === 'publishing' ? 'Publicando…' : 'Publicar'}
                </button>
              </div>
            </>
          )}
        </div>

        {versions.length > 0 && (
          <div className="border-t border-linha px-6 py-5">
            <h3 className="rotulo mb-2">Histórico</h3>
            <ul className="divide-y divide-linha">
              {versions.map((v) => (
                <li key={v.version} className="flex items-center gap-3 py-2.5">
                  <span className="num w-10 text-[20px] font-bold">v{v.version}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px]">
                      {v.publishedAt ? new Date(v.publishedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''}
                      <span className="text-concreto"> · {v.publishedBy ?? '—'}</span>
                    </p>
                    {v.note && <p className="truncate text-[13px] text-concreto">{v.note}</p>}
                  </div>
                  {v.isLive ? (
                    <span className="etiqueta etiqueta-saida">No ar</span>
                  ) : (
                    <button type="button" onClick={() => void rollback(v)} disabled={busy !== null} className="btn btn-sm btn-contorno">
                      Voltar para esta
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
