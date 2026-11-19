import { useCallback, useEffect, useRef, useState } from 'react';
import { orientationPermission } from './sensorPermissions';

export type CompassStatus = 'idle' | 'ok' | 'denied' | 'unsupported';

type OrientationWithCompass = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };
type OrientationCtor = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * Bússola do aparelho em graus (0 = norte, sentido horário), suavizada.
 * iPhone: `webkitCompassHeading` e permissão pedida num toque. Android: `deviceorientationabsolute`.
 * O evento `deviceorientation` comum NÃO é usado: no Android ele é relativo à posição inicial, não ao norte.
 */
export function useCompass() {
  const [status, setStatus] = useState<CompassStatus>('idle');
  const [heading, setHeading] = useState<number | null>(null);
  const smoothRef = useRef<number | null>(null);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (!listening) return;
    let got = false;
    const push = (raw: number) => {
      if (!Number.isFinite(raw)) return;
      got = true;
      const prev = smoothRef.current;
      // média circular: evita a seta "girar a volta inteira" ao passar de 359° para 0°
      const next = prev === null ? raw : (prev + ((((raw - prev) % 360) + 540) % 360 - 180) * 0.25 + 360) % 360;
      smoothRef.current = next;
      setHeading(Math.round(next));
      setStatus('ok');
    };
    const onIos = (e: Event) => {
      const ev = e as OrientationWithCompass;
      if (typeof ev.webkitCompassHeading === 'number') push(ev.webkitCompassHeading);
    };
    const onAbsolute = (e: Event) => {
      const ev = e as DeviceOrientationEvent;
      if (ev.absolute && ev.alpha !== null) push((360 - ev.alpha) % 360);
    };
    window.addEventListener('deviceorientation', onIos);
    window.addEventListener('deviceorientationabsolute', onAbsolute);
    const t = window.setTimeout(() => {
      if (!got) setStatus('unsupported');
    }, 2500);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('deviceorientation', onIos);
      window.removeEventListener('deviceorientationabsolute', onAbsolute);
    };
  }, [listening]);

  /** Precisa ser chamado a partir de um toque (exigência do iPhone). */
  const start = useCallback(async () => {
    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      setStatus('unsupported');
      return;
    }
    const Ctor = DeviceOrientationEvent as OrientationCtor;
    if (orientationPermission() === 'denied') {
      setStatus('denied');
      return;
    }
    if (orientationPermission() !== 'granted' && typeof Ctor.requestPermission === 'function') {
      try {
        if ((await Ctor.requestPermission()) !== 'granted') {
          setStatus('denied');
          return;
        }
      } catch {
        setStatus('denied');
        return;
      }
    }
    setListening(true);
  }, []);

  const stop = useCallback(() => {
    setListening(false);
    smoothRef.current = null;
    setHeading(null);
    setStatus('idle');
  }, []);

  return { heading, status, start, stop };
}
