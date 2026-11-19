import { useState } from 'react';
import { Compass, LocateFixed } from 'lucide-react';
import type { BuildingMap, FloorLevel, MallLocation } from '../types/map';
import { useCompass } from '../utils/useCompass';
import { northFromMeasurement } from '../utils/maneuvers';

const DEFAULT_RADIUS = 400;

/** Onde fica o shopping: usado para recusar acesso de quem não está lá. */
export function LocationEditor({ map, onChange }: { map: BuildingMap; onChange: (location: MallLocation | undefined) => void }) {
  const loc = map.location;
  const [lat, setLat] = useState(loc ? String(loc.lat) : '');
  const [lng, setLng] = useState(loc ? String(loc.lng) : '');
  const [radius, setRadius] = useState(String(loc?.radiusM ?? DEFAULT_RADIUS));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const commit = (la: string, ln: string, r: string) => {
    if (!la.trim() && !ln.trim()) {
      onChange(undefined);
      setError(null);
      return;
    }
    const v = { lat: Number(la.replace(',', '.')), lng: Number(ln.replace(',', '.')), radiusM: Math.round(Number(r)) };
    if (!(Math.abs(v.lat) <= 90 && Math.abs(v.lng) <= 180 && v.radiusM >= 50 && v.radiusM <= 5000)) {
      setError('Confira: latitude entre -90 e 90, longitude entre -180 e 180, raio entre 50 e 5000 m.');
      return;
    }
    setError(null);
    onChange(v);
  };

  const useHere = () => {
    if (!navigator.geolocation) {
      setError('Este navegador não informa a localização.');
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(false);
        const la = p.coords.latitude.toFixed(6);
        const ln = p.coords.longitude.toFixed(6);
        setLat(la);
        setLng(ln);
        commit(la, ln, radius);
      },
      () => {
        setBusy(false);
        setError('Não foi possível obter a localização. Permita o acesso ou digite as coordenadas.');
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  return (
    <div className="space-y-4">
      <p className="text-[14px] text-grafite">
        O app só abre o mapa para quem estiver dentro deste raio. Pegue as coordenadas no centro do shopping (no Google Maps: toque e segure o
        ponto, os números aparecem no topo) ou use a sua localização estando lá.
      </p>
      <div className="grid grid-cols-[1fr_1fr_110px] gap-3">
        <label className="block">
          <span className="rotulo-campo">Latitude</span>
          <input inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} onBlur={() => commit(lat, lng, radius)} placeholder="-22.879600" className="campo num" />
        </label>
        <label className="block">
          <span className="rotulo-campo">Longitude</span>
          <input inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} onBlur={() => commit(lat, lng, radius)} placeholder="-43.465500" className="campo num" />
        </label>
        <label className="block">
          <span className="rotulo-campo">Raio (m)</span>
          <input inputMode="numeric" value={radius} onChange={(e) => setRadius(e.target.value)} onBlur={() => commit(lat, lng, radius)} className="campo num" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={useHere} disabled={busy} className="btn btn-sm btn-contorno">
          <LocateFixed size={15} /> {busy ? 'Localizando…' : 'Usar minha localização atual'}
        </button>
        {loc && (
          <a
            href={`https://www.openstreetmap.org/?mlat=${loc.lat}&mlon=${loc.lng}#map=17/${loc.lat}/${loc.lng}`}
            target="_blank"
            rel="noreferrer noopener"
            className="text-[13px] font-medium text-grafite underline underline-offset-4"
          >
            Conferir no mapa
          </a>
        )}
      </div>
      {error && <p className="aviso">{error}</p>}
      {!loc && <p className="nota">Sem localização, qualquer pessoa com o link consegue abrir o mapa, de qualquer lugar.</p>}
    </div>
  );
}

/** Direção do norte da planta: deixa a seta do modo imersivo apontar para o caminho real. */
export function FloorNorthEditor({ map, floor, onChange }: { map: BuildingMap; floor: FloorLevel; onChange: (northDeg: number | undefined) => void }) {
  const compass = useCompass();
  const [measuring, setMeasuring] = useState(false);
  const [aId, setAId] = useState('');
  const [bId, setBId] = useState('');
  const nodes = map.nodes.filter((n) => n.floorId === floor.id);
  const a = nodes.find((n) => n.id === aId);
  const b = nodes.find((n) => n.id === bId);

  return (
    <div className="mt-3 rounded-[10px] bg-piso p-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block w-36">
          <span className="rotulo-campo">Norte da planta (°)</span>
          <input
            inputMode="numeric"
            value={floor.northDeg ?? ''}
            onChange={(e) => {
              const v = e.target.value.trim();
              if (!v) return onChange(undefined);
              const n = Number(v);
              if (Number.isFinite(n)) onChange(((Math.round(n) % 360) + 360) % 360);
            }}
            placeholder="não medido"
            className="campo campo-sm num bg-papel"
          />
        </label>
        <button
          type="button"
          onClick={() => {
            setMeasuring(!measuring);
            if (!measuring) void compass.start();
            else compass.stop();
          }}
          className="btn btn-sm btn-contorno"
        >
          <Compass size={15} /> {measuring ? 'Cancelar medição' : 'Medir com o celular'}
        </button>
      </div>

      {measuring && (
        <div className="mt-3 space-y-3">
          <p className="text-[13px] text-grafite">
            No shopping, com este painel aberto no celular: fique no ponto A, aponte o topo do celular para o ponto B (ao longo de um corredor reto)
            e toque em “Usar esta direção”.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['A (onde você está)', aId, setAId],
                ['B (para onde aponta)', bId, setBId],
              ] as const
            ).map(([label, value, set]) => (
              <label key={label} className="block">
                <span className="rotulo-campo">{label}</span>
                <select value={value} onChange={(e) => set(e.target.value)} className="campo campo-sm bg-papel">
                  <option value="">Escolher…</option>
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label || n.id}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="num text-[15px] font-semibold">
              {compass.status === 'ok' && compass.heading !== null
                ? `Bússola: ${compass.heading}°`
                : compass.status === 'denied'
                  ? 'Bússola não autorizada'
                  : compass.status === 'unsupported'
                    ? 'Este aparelho não informa a bússola (use um celular)'
                    : 'Lendo a bússola…'}
            </span>
            <button
              type="button"
              disabled={!a || !b || a.id === b.id || compass.status !== 'ok' || compass.heading === null}
              onClick={() => {
                if (!a || !b || compass.heading === null) return;
                onChange(northFromMeasurement(compass.heading, a, b));
                setMeasuring(false);
                compass.stop();
              }}
              className="btn btn-sm btn-asfalto"
            >
              Usar esta direção
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
