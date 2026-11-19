// O iPhone só libera acelerômetro e bússola se a permissão for pedida dentro de um toque.
// O toque em "Iniciar rota" chama primeSensors(); a tela de navegação já começa contando passos.

type Perm = 'unknown' | 'granted' | 'denied';
type PermCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

let motion: Perm = 'unknown';
let orientation: Perm = 'unknown';

async function ask(ctor: PermCtor | undefined): Promise<Perm> {
  if (!ctor) return 'denied';
  if (typeof ctor.requestPermission !== 'function') return 'granted'; // Android e demais: não pedem
  try {
    return (await ctor.requestPermission()) === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/** Chamar no clique do botão (antes de qualquer await). */
export function primeSensors(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const m = ask(typeof DeviceMotionEvent !== 'undefined' ? (DeviceMotionEvent as unknown as PermCtor) : undefined);
  const o = ask(typeof DeviceOrientationEvent !== 'undefined' ? (DeviceOrientationEvent as unknown as PermCtor) : undefined);
  return Promise.all([m, o]).then(([mm, oo]) => {
    motion = mm;
    orientation = oo;
  });
}

export const motionPermission = (): Perm => motion;
export const orientationPermission = (): Perm => orientation;
