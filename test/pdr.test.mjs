import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLoader } from './helpers/ts-loader.mjs';

const load = createLoader();
const { StepDetector, stepLengthFromCadence, positionUncertaintyM, advanceAlongRoute } = load('src/utils/pdr.ts');

// Gera um sinal de acelerômetro: gravidade + oscilação da passada + ruído determinístico
function simulate({ seconds, stepsPerSecond, amplitude, noise = 0.15, hz = 60, seed = 7 }) {
  const det = new StepDetector();
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 2;
  const steps = [];
  for (let i = 0; i < seconds * hz; i++) {
    const t = (i * 1000) / hz;
    const mag = 9.81 + amplitude * Math.sin(2 * Math.PI * stepsPerSecond * (t / 1000)) + noise * rnd();
    const ev = det.feed(mag, t);
    if (ev) steps.push(ev);
  }
  return steps;
}

test('passos: caminhada normal (1,8 passo/s por 10 s) conta ~18 passos de ~0,7 m', () => {
  const steps = simulate({ seconds: 10, stepsPerSecond: 1.8, amplitude: 2.5 });
  assert.ok(steps.length >= 16 && steps.length <= 19, `contou ${steps.length}`);
  const avg = steps.slice(3).reduce((a, s) => a + s.lengthM, 0) / (steps.length - 3);
  assert.ok(avg > 0.65 && avg < 0.76, `passo médio ${avg}`);
});

test('passos: passo apressado é mais longo que passo lento', () => {
  const lento = simulate({ seconds: 10, stepsPerSecond: 1.4, amplitude: 2 });
  const rapido = simulate({ seconds: 10, stepsPerSecond: 2.3, amplitude: 3.5 });
  const media = (s) => s.slice(3).reduce((a, x) => a + x.lengthM, 0) / (s.length - 3);
  assert.ok(media(rapido) > media(lento));
  assert.ok(rapido.length > lento.length);
});

test('passos: celular parado na mão ou na mesa não conta passo', () => {
  assert.equal(simulate({ seconds: 10, stepsPerSecond: 1.8, amplitude: 0, noise: 0.2 }).length, 0);
});

test('passos: tremida de mão (fraca e rápida) não vira passo', () => {
  assert.equal(simulate({ seconds: 10, stepsPerSecond: 8, amplitude: 0.35, noise: 0.1 }).length, 0);
});

test('passos: nunca mais que ~3,6 por segundo (intervalo mínimo)', () => {
  const steps = simulate({ seconds: 5, stepsPerSecond: 6, amplitude: 3 });
  assert.ok(steps.length <= 18, `contou ${steps.length}`);
});

test('tamanho do passo e margem de erro', () => {
  assert.equal(stepLengthFromCadence(0), 0.7);
  assert.ok(Math.abs(stepLengthFromCadence(1.8) - 0.708) < 1e-9);
  assert.equal(stepLengthFromCadence(10), 0.9);
  assert.equal(positionUncertaintyM(0), 3);
  assert.equal(positionUncertaintyM(100), 11);
});

test('avanço na rota pela bússola: de frente avança, de costas não', () => {
  assert.equal(advanceAlongRoute(0.7, null), 0.7);
  assert.equal(advanceAlongRoute(0.7, 10), 0.7);
  assert.equal(advanceAlongRoute(0.7, -45), 0.7);
  assert.ok(advanceAlongRoute(0.7, 80) > 0 && advanceAlongRoute(0.7, 80) < 0.7);
  assert.equal(advanceAlongRoute(0.7, 150), 0);
  assert.equal(advanceAlongRoute(0.7, -100), 0);
});
