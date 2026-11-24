# Sistema visual do Por Aqui — "Sinalização"

## Direção
O app fala como **placa de shopping/aeroporto**: bloco de asfalto com texto claro, pictograma em caixa amarela, numerais
grandes de metros e minutos. Quem usa está andando, com pressa e uma mão ocupada: contraste alto, alvo de toque grande,
uma ação principal por tela.

Não usar: degradês, brilho/neon, moldura de celular "simulador", barra de status falsa, emoji como logotipo, HUD escuro
com ciano. Nenhum número ou texto que não venha de dado real.

## Tokens (em `src/index.css`, `@theme`)
| Token | Valor | Uso |
|---|---|---|
| `asfalto` | #16181c | tinta: texto, placas, botão secundário forte |
| `grafite` / `concreto` | #4b5058 / #848992 | texto secundário / apoio |
| `piso` | #f4f3ef | fundo da página |
| `papel` | #ffffff | superfícies |
| `trilho` | #e9e7e1 | campos (rebaixados), trilhas, fundo do mapa |
| `linha` / `linha-forte` | asfalto 10% / 20% | bordas |
| `faixa` | #ffc21a | **único acento**: ação principal, pictograma, rota, "você está aqui" |
| `saida` | #0e7a45 | só para "chegou" / "no ar" |
| `alerta` | #c2410c | só para problema que pede ação |

## Tipo
- Texto: **Barlow** 400/500/600/700 (embutida via @fontsource, funciona offline). Corpo 15px, campos 16px (evita zoom no iPhone).
- Títulos e numerais: **Barlow Semi Condensed** 600/700 (`.titulo`, `.num`), tracking −0.01em, numerais tabulares.
- Escala: 11 (rótulo, caixa alta, tracking .08em) · 13 · 15 · 17 · 22 · 28 · 36 · 48.

## Profundidade, raio, espaço
- Bordas finas (anel de 1px), sem sombras decorativas. Sombra só em folha/diálogo.
- Raio: 8 controles pequenos · 10 botões/campos · 14 cartões/placa · 20 folhas e diálogos.
- Base 4px. Margem lateral do app 20px; linhas de lista ≥ 60px; botões 48px (56px o principal); ícone-botão 44px.

## Componentes (classes)
- `.btn` + `.btn-sinal` (ação principal, 1 por tela) · `.btn-asfalto` · `.btn-contorno` · `.btn-fantasma` · `.btn-sm` · `.btn-lg` · `.btn-icone`
- `.placa` — bloco de asfalto; com `<Pictograma>` é a assinatura (manobra da navegação, passo atual, balcão de retirada)
- `.cartao`, `.campo` (+ `.campo-sm`), `.rotulo`, `.rotulo-campo`, `.etiqueta` (+ `-saida`, `-alerta`, `-faixa`)
- `.aviso` (problema) · `.nota` (informação) · `.segmentado` · `.modal-fundo` + `.modal`
- React (`src/ui/kit.tsx`): `Marca`, `Monograma` (identidade da loja: iniciais sobre a cor cadastrada), `Pictograma`, `BarraTopo`, `Carregando`

## Mapa
Piso branco sobre `trilho`; rota = faixa de asfalto 10px com tracejado `faixa` animado; destino = loja preenchida de
`faixa` + pino; usuário = disco `faixa` com seta. Grafo (pontos e ligações) só no editor.

## Movimento
Só opacidade/transform, ≤ 200ms, `cubic-bezier(0.23, 1, 0.32, 1)`; `:active` com `scale(0.97)`; respeita `prefers-reduced-motion`.
