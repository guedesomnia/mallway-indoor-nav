# Por Aqui — rotas dentro do shopping a partir do QR da placa

> Nome comercial **Por Aqui** (antes "Mallway Pro"). Nomes técnicos internos (pasta, serviço `mallway-api`,
> banco `mallway`, variáveis `MALLWAY_*`, chaves de cache) continuam `mallway` de propósito: trocar quebraria
> o cache offline de quem já usa e os arquivos de deploy.

Aplicativo web (PWA) que leva entregadores e visitantes da entrada de um shopping até a loja, sem instalar nada: o
QR Code da placa abre o app já posicionado, e a rota é calculada no próprio celular.

> **O que ele é e o que não é.** A posição do usuário é uma **estimativa**: ponto de partida confirmado pelo QR da
> placa + contagem de passos pelo acelerômetro, sempre ao longo da rota calculada. Não é GPS indoor, não usa beacons
> e não detecta desvio de rota. O modo câmera é um overlay simples sobre a imagem do celular, não realidade
> aumentada com rastreamento. Rotas e tempos só são confiáveis depois que a **escala da planta foi calibrada**.

**Como a pessoa se localiza:**
- **Mapa 2D**: rota sobre a planta, com escadas, escadas rolantes e elevadores desenhados e o da rota em destaque; botões de
  piso para ver o outro andar; placa com a próxima curva calculada pelo desenho da rota. O **modo leve** dispensa a
  imagem da planta (o mapa vetorial do pacote tem poucos KB) e liga sozinho com economia de dados ou rede 2G.
- **Modo imersivo**: câmera traseira com uma seta "no chão". Com a bússola do aparelho e o norte da planta medido no
  console, a seta gira e aponta para o caminho real; sem eles, mostra só a próxima manobra.
- **Confirmar posição**: ler a placa de QR mais próxima corrige a posição na rota (ou recalcula, se a pessoa saiu dela).
- **Só no shopping**: com a localização do shopping cadastrada, o mapa não abre para quem está, com certeza, fora do raio.
  GPS impreciso dentro do prédio não bloqueia ninguém.
- **Offline**: depois da primeira visita, o app, o mapa e as plantas abrem sem internet (service worker + cache).

Produto independente (co-irmão da Omnia): operação, venda e clientes próprios. Só a infraestrutura do servidor é
compartilhada, por economia.

## Como funciona

```
 Editor (equipe)            Servidor (FastAPI + Postgres)              App do entregador (PWA)
 ───────────────            ─────────────────────────────              ───────────────────────
 edita o rascunho  ──PUT──▶ rascunho com controle de revisão
 valida e publica  ─────────▶ validador (simula todas as rotas)
                             grava versão imutável vN
                             atualiza latest.json  ──── /p/{shopping}/latest.json ────▶ baixa o mapa
                                                                                        guarda cópia offline
                                                                                        calcula a rota no aparelho
```

- **Rascunho x publicado.** A equipe edita um rascunho no servidor. O entregador só enxerga o que foi **publicado**
  (versão numerada, imutável). Publicou errado? Rollback de um clique no painel de publicação.
- **Offline.** O mapa baixado fica no aparelho (por shopping). Sem sinal no corredor, o app usa a última cópia e avisa.
- **Placas.** Cada entrada tem um QR com `https://<site>/?mall=<shopping>&entrance=<entrada>`. O app só aceita QR do
  próprio site e nunca "adivinha" a entrada: código desconhecido é recusado.
- **Posição sem hardware no shopping.** Ao tocar em "Iniciar rota", o app liga o contador de passos (acelerômetro) e a
  bússola do celular. Cada passo detectado avança a pessoa na rota (tamanho do passo pela cadência); andando de costas
  para a rota, não avança e avisa "sentido contrário". A tela mostra a margem de erro (± 3 m + 8% do que foi andado desde
  a última confirmação) e diz "Você está chegando" quando o que falta cabe nessa margem. Ler uma placa no caminho zera a
  margem. Celular sem sensor (ou permissão negada): a posição só anda lendo placas.
- **Demonstração.** No console, o botão ▶ de um shopping publica uma cópia `<shopping>-demo` sem a trava de localização
  e mostra o link/QR `/?mall=<shopping>-demo&demo=1`, que abre com "Simular caminhada". O original continua travado.

## Estrutura

```
src/            PWA React 19 + TypeScript + Tailwind v4
  api/          cliente HTTP, sessão (login/refresh) e carregador do mapa publicado (cache offline)
  state/        useAdminCatalog: rascunhos, autosave e detecção de conflito
  screens/      telas do entregador (entrada → lojas → destino → navegação → passo a passo → chegada)
  ui/           peças do sistema visual "Sinalização" (ver .interface-design/system.md)
  components/   editor (AdminPanel, MapStudioEditor), painel de publicação, console da rede
  utils/        rotas (Dijkstra), regras de mapa, QR, calibração de escala
server/         API FastAPI
  app/          auth, rascunhos, validador, publicação, upload de planta
  scripts/      seed (importa os mapas do protótipo como rascunho) e create_admin
  tests/        71 testes (inclui fuzz contra entrada hostil)
test/           30 testes do frontend (QR, calibração, rotas, cache offline)
deploy/         Nginx, systemd, backup das plantas, script de deploy
```

## Rodando localmente

Pré-requisitos: Node 20+ e Python 3.11+.

```bash
# 1) Backend (porta 8000, SQLite local, nada de produção)
cd server
python -m venv .venv && ./.venv/Scripts/pip install -r requirements-dev.txt    # Linux/Mac: .venv/bin/pip
./.venv/Scripts/python -m scripts.seed          # importa Bangu/Barra/Norte como rascunhos e mostra o que falta corrigir
./.venv/Scripts/python -m scripts.create_admin voce@exemplo.com --role master   # pede a senha no terminal
./.venv/Scripts/python dev.py

# 2) Frontend (porta 5174; o Vite repassa /api, /auth e /p para o backend)
cd .. && npm install && npm run dev
```

Abra `http://localhost:5174/?mode=master` e entre. Para ver o app do entregador, publique um shopping e abra
`http://localhost:5174/?mall=<id-do-shopping>`.

Testes: `npm test` (frontend), `npm run test:server` (backend), `npm run check:paths` (paridade do motor de rotas com a
versão original do protótipo).

## Regras de publicação

O servidor simula **toda entrada × toda loja × cada perfil** (entregador, cliente, cliente acessível) antes de publicar.
Bloqueiam a publicação:

| Regra | Por quê |
|---|---|
| Piso sem **escala calibrada** | sem ela toda distância e tempo estimado ficam errados |
| Loja sem nó de porta ligado ao corredor | a rota levaria a outro lugar |
| Loja inalcançável por entregador | o app não conseguiria guiar até lá |
| Entrada sem nenhuma conexão, ou mapa sem entradas | não há ponto de partida |
| IDs duplicados, referências quebradas, aresta entre pisos, distância ≤ 0 | grafo inconsistente |
| Planta que não é caminho local (data URL, link externo) | pacote gigante / conteúdo de terceiros |
| Pacote acima de 2 MB | ruim para rede de shopping |

Avisos (não bloqueiam): ponto fora da tela, ponto órfão, distância divergente da geometria, loja inalcançável para
cliente/cadeirante, rota de entregador acima de 1200 m (sinal de escala errada).

## Segurança e operação

- Senhas com scrypt; sessões JWT com revogação imediata (usuário desativado ou senha trocada perde acesso na hora);
  limite de tentativas de login por IP e por e-mail; mensagem idêntica para e-mail inexistente e senha errada.
- Quem administra um shopping só enxerga esse shopping (os outros respondem 404, não 403).
- Dois admins no mesmo mapa: o segundo a salvar recebe aviso de conflito e **nada é sobrescrito** (revisão por
  compare-and-swap no banco).
- Plantas: validadas, convertidas para WebP, com nome pelo hash do conteúdo (nunca o nome enviado).
- Erros do app chegam em `POST /api/beacon` e viram linha de log (journald), sem dado pessoal.
- `GET /api/health` (banco responde + pasta pública gravável) — adicione ao `omnia-health`.
- Esquema do banco hoje é criado por `create_all`. **Antes de alterar qualquer coluna existente (ex.: tabela de
  telemetria da Fase 2), introduza Alembic.**

## Deploy (mesmo VPS da Omnia, isolado dela)

No ar em `https://poraqui.omniasoftwares.com`. Nada da Omnia é alterado: usuário, pastas, serviço, site do Nginx,
certificado e banco são próprios.

| Peça | Onde | Observação |
|---|---|---|
| Código da API | `/opt/mallway/server` (+ `.venv`) | dono root |
| Dados | `/var/lib/mallway/db/poraqui.db` (SQLite), `/var/lib/mallway/public` (mapas e plantas) | dono `mallway`; isolado do Postgres da Omnia |
| App | `/var/www/mallway/dist` | build do Vite |
| Config | `/etc/mallway/mallway.env` (640, root:mallway) | ver `deploy/mallway.env.example` |
| Serviço | `mallway-api` em `127.0.0.1:8091` | a 8000 é da Omnia; `MemoryMax=400M` |
| Nginx | `sites-available/poraqui` + `snippets/poraqui-app.conf` | `nginx -t` antes de todo reload |
| Certificado | `certbot certonly --webroot` com nome próprio | não edita arquivos do Nginx nem o certificado da Omnia |
| DNS | Cloudflare: `A poraqui → IP do VPS`, **DNS only** | |

- **Atualizar:** `./deploy/enviar.sh` (Git Bash, na raiz). Roda os testes, envia só o que está commitado e reinicia a API.
- **Carga inicial:** `python -m scripts.import_published pacote.json pasta_de_plantas` e
  `python -m scripts.create_admin email --role master` (no servidor, com o `.env` carregado).
- **Contas:** `python -m scripts.create_admin email --role master --sem-senha` cria a conta sem senha; a pessoa
  define a senha pelo "Primeiro acesso ou esqueci a senha" da tela de entrar (link por e-mail, 1 h, uso único).
  Dentro do painel, o ícone de chave troca a senha.
- **Backup:** o `poraqui.db` e `/var/lib/mallway/public` ainda não entram no backup diário da Omnia — incluir.

## O que ainda não existe

Coleta de rotas e métricas reais (o painel de BI mostra **dados de exemplo**, avisado na tela), QR no balcão para medir o
tempo cancela→balcão, gerador de placas em PDF, fotos de referência nas instruções, importação de lojas por planilha e
cobrança. Roteiro completo em [`PLANO-COMERCIAL-3-FASES.md`](PLANO-COMERCIAL-3-FASES.md).

---

Propriedade de **Jean Guedes / Omnia Softwares**. Todos os direitos reservados.
