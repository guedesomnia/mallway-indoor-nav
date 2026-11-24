import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Baby,
  Bath,
  ConciergeBell,
  Dumbbell,
  Info,
  Landmark,
  Pill,
  Popcorn,
  Shirt,
  Smartphone,
  Sofa,
  Sparkles,
  SquareParking,
  Truck,
  Utensils,
} from 'lucide-react';
import { ArrowLeft, ArrowUp, ArrowUpRight, ChevronsUpDown, CornerUpLeft, CornerUpRight, Flag, Loader2, MapPin, TrendingUp, Undo2 } from 'lucide-react';
import type { CategoryType, RouteInstruction } from '../types/map';

/** Velocidade de caminhada usada em todo o app (a mesma do motor de rotas). */
const WALK_M_PER_MIN = 72;

export function walkMinutes(meters: number): number {
  return Math.max(1, Math.round(meters / WALK_M_PER_MIN));
}

/** Ordem = ordem do guia de categorias que o visitante vê. */
export const CATEGORY_LABEL: Record<CategoryType, string> = {
  food: 'Alimentação',
  apparel: 'Moda e calçados',
  beauty: 'Beleza',
  electronics: 'Eletrônicos',
  home: 'Casa e decoração',
  kids: 'Infantil',
  sports: 'Esportes',
  pharmacy: 'Farmácia e saúde',
  entertainment: 'Lazer e cinema',
  service: 'Serviços',
  bank: 'Bancos e caixas',
  restroom: 'Banheiros e fraldário',
  parking: 'Estacionamento',
  info: 'Informações',
  dock: 'Docas',
};

export const CATEGORY_ICON: Record<CategoryType, LucideIcon> = {
  food: Utensils,
  apparel: Shirt,
  beauty: Sparkles,
  electronics: Smartphone,
  home: Sofa,
  kids: Baby,
  sports: Dumbbell,
  pharmacy: Pill,
  entertainment: Popcorn,
  service: ConciergeBell,
  bank: Landmark,
  restroom: Bath,
  parking: SquareParking,
  info: Info,
  dock: Truck,
};

/** Categorias que só fazem sentido para entregador (o visitante não vê). */
export const COURIER_ONLY_CATEGORIES: ReadonlySet<CategoryType> = new Set(['dock']);

/** Marca "Por Aqui": o quadrado amarelo com a seta de placa de sinalização. */
export function Marca({ tom = 'claro', compacta = false }: { tom?: 'claro' | 'escuro'; compacta?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <span className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] bg-faixa text-asfalto">
        <ArrowUpRight size={16} strokeWidth={2.75} aria-hidden />
      </span>
      {!compacta && (
        <span className={`font-sign text-[17px] font-bold tracking-tight ${tom === 'escuro' ? 'text-white' : 'text-asfalto'}`}>
          Por Aqui
        </span>
      )}
    </span>
  );
}

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function readableOn(hex: string | undefined): string {
  const m = hex?.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? '#16181c' : '#fff';
}

/** Identidade da loja: monograma sobre a cor cadastrada (sem emoji, sem logotipo inventado). */
export function Monograma({ nome, cor, tamanho = 44 }: { nome: string; cor?: string; tamanho?: number }) {
  const bg = /^#?[0-9a-f]{6}$/i.test(cor ?? '') ? (cor as string) : '#25282e';
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center font-sign font-bold"
      style={{
        width: tamanho,
        height: tamanho,
        borderRadius: Math.round(tamanho * 0.24),
        background: bg,
        color: readableOn(bg),
        fontSize: Math.round(tamanho * 0.4),
        boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.1)',
      }}
    >
      {initials(nome)}
    </span>
  );
}

export type PictogramaTipo = RouteInstruction['iconType'] | 'left' | 'right' | 'back' | 'straight';

const ICON_BY_STEP: Record<PictogramaTipo, typeof ArrowUp> = {
  left: CornerUpLeft,
  right: CornerUpRight,
  back: Undo2,
  straight: ArrowUp,
  start: ArrowUp,
  walk: ArrowUp,
  qr: ArrowUp,
  elevator: ChevronsUpDown,
  escalator: TrendingUp,
  stairs: TrendingUp,
  dock: MapPin,
  destination: Flag,
};

/** A caixa amarela com o pictograma da manobra, como em placa de corredor. */
export function Pictograma({ tipo, tamanho = 52 }: { tipo: PictogramaTipo; tamanho?: number }) {
  const Icon = ICON_BY_STEP[tipo] ?? ArrowUp;
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center bg-faixa text-asfalto"
      style={{ width: tamanho, height: tamanho, borderRadius: Math.round(tamanho * 0.2) }}
    >
      <Icon size={Math.round(tamanho * 0.56)} strokeWidth={2.5} />
    </span>
  );
}

/** Cabeçalho de tela do app do entregador. */
export function BarraTopo({ titulo, subtitulo, onVoltar, direita }: { titulo: string; subtitulo?: string; onVoltar?: () => void; direita?: ReactNode }) {
  return (
    <header className="flex shrink-0 items-center gap-1 border-b border-linha bg-papel px-2 pb-2 pt-[calc(env(safe-area-inset-top)+8px)]">
      {onVoltar ? (
        <button type="button" onClick={onVoltar} className="btn-icone" aria-label="Voltar">
          <ArrowLeft size={22} />
        </button>
      ) : (
        <span className="w-3" />
      )}
      <div className="min-w-0 flex-1 px-1">
        <p className="truncate text-[16px] font-semibold leading-tight">{titulo}</p>
        {subtitulo && <p className="truncate text-[13px] text-concreto">{subtitulo}</p>}
      </div>
      {direita}
    </header>
  );
}

export function Carregando({ texto }: { texto: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm font-medium text-grafite" role="status">
      <Loader2 size={18} className="gira" aria-hidden />
      {texto}
    </span>
  );
}
