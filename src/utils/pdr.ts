// Navegação estimada pelos passos ("pedestrian dead reckoning"), sem nenhum hardware no shopping:
// o acelerômetro conta os passos, a cadência estima o tamanho de cada passo e a bússola diz se a pessoa
// está andando no sentido da rota. O erro cresce com a distância, e é corrigido ao ler uma placa.

export interface StepEvent {
  /** Momento do passo (ms). */
  t: number;
  /** Tamanho estimado deste passo, em metros. */
  lengthM: number;
}

const MIN_STEP_MS = 280; // mais rápido que isso não é passo humano (é sacudida)
const MAX_STEP_MS = 2000; // intervalo maior que isso: a pessoa parou; a cadência recomeça
const DEFAULT_STEP_M = 0.7;

/** Tamanho do passo pela cadência: passo rápido é mais longo. 1,8 passo/s ≈ 0,71 m. */
export function stepLengthFromCadence(stepsPerSecond: number): number {
  if (!Number.isFinite(stepsPerSecond) || stepsPerSecond <= 0) return DEFAULT_STEP_M;
  return Math.min(0.9, Math.max(0.55, 0.36 * stepsPerSecond + 0.06));
}

/**
 * Detector de passos a partir do módulo da aceleração (com gravidade).
 * Filtra o sinal, separa a gravidade com um filtro lento e conta um passo a cada pico acima de um limiar
 * adaptativo, com histerese e intervalo mínimo. Ignora tremidas de mão e o celular parado.
 */
export class StepDetector {
  private fast: number | null = null;
  private gravity: number | null = null;
  private armed = true;
  private lastStepAt = -Infinity;
  private peakAvg = 1.6;
  private prev = 0;
  private rising = false;
  private candidate = 0;
  private intervals: number[] = [];

  /** Alimenta uma amostra (m/s², ms). Devolve o passo quando um é reconhecido. */
  feed(magnitude: number, t: number): StepEvent | null {
    if (!Number.isFinite(magnitude)) return null;
    this.fast = this.fast === null ? magnitude : this.fast + 0.25 * (magnitude - this.fast);
    this.gravity = this.gravity === null ? magnitude : this.gravity + 0.02 * (magnitude - this.gravity);
    const s = this.fast - this.gravity;

    const threshold = Math.max(0.9, 0.45 * this.peakAvg);
    let event: StepEvent | null = null;

    if (s > this.prev) {
      this.rising = true;
      this.candidate = s;
    } else if (this.rising && s < this.prev) {
      // passou de um pico
      this.rising = false;
      const peak = this.candidate;
      if (this.armed && peak > threshold && t - this.lastStepAt >= MIN_STEP_MS) {
        const dt = t - this.lastStepAt;
        if (dt <= MAX_STEP_MS) {
          this.intervals.push(dt);
          if (this.intervals.length > 4) this.intervals.shift();
        } else {
          this.intervals = [];
        }
        const mean = this.intervals.length ? this.intervals.reduce((a, b) => a + b, 0) / this.intervals.length : 0;
        event = { t, lengthM: mean ? stepLengthFromCadence(1000 / mean) : DEFAULT_STEP_M };
        this.lastStepAt = t;
        this.armed = false;
        this.peakAvg = 0.8 * this.peakAvg + 0.2 * Math.min(peak, 8);
      }
    }
    // histerese: só aceita o próximo passo depois que o sinal voltar perto da base
    if (!this.armed && s < 0.25 * threshold) this.armed = true;
    this.prev = s;
    return event;
  }
}

/** Margem de erro da posição: cresce ~8% da distância andada desde a última placa lida. */
export function positionUncertaintyM(metersSinceAnchor: number): number {
  return Math.round(3 + 0.08 * Math.max(0, metersSinceAnchor));
}

/**
 * Quanto do passo conta como avanço na rota, pela diferença entre para onde a pessoa anda (bússola)
 * e a direção do corredor. De costas para a rota, não avança.
 */
export function advanceAlongRoute(stepM: number, headingDiffDeg: number | null): number {
  if (headingDiffDeg === null) return stepM;
  const d = Math.abs(headingDiffDeg);
  if (d >= 100) return 0;
  // perto das curvas a pessoa já vira antes do vértice: aceita bem até ~60°
  return d <= 60 ? stepM : stepM * Math.cos(((d - 60) / 40) * (Math.PI / 2));
}
