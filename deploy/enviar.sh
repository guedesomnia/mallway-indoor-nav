#!/usr/bin/env bash
# Atualiza o Por Aqui no servidor a partir deste computador (Git Bash, na raiz do projeto):  ./deploy/enviar.sh
# Envia só o que está COMMITADO (git archive). Não toca em nada da Omnia: pastas, serviço e site próprios.
# Primeira instalação: seção "Deploy" do README.
set -euo pipefail

HOST="${PORAQUI_HOST:-linuxuser@216.238.124.91}"
KEY="${PORAQUI_KEY:-$HOME/.ssh/omnia_vultr_clean}"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=no -o BatchMode=yes "$HOST")

echo "==> Testes"
npm test --silent
(cd server && ./.venv/Scripts/python -m pytest -q)

echo "==> Build"
npm run build --silent

echo "==> Enviando código ($(git rev-parse --short HEAD))"
git archive --format=tar HEAD server deploy | "${SSH[@]}" "sudo tar -xf - -C /opt/mallway && sudo chown -R root:root /opt/mallway/server /opt/mallway/deploy"

echo "==> Enviando app"
tar -cf - -C dist . | "${SSH[@]}" "sudo rm -rf /var/www/mallway/dist.new && sudo mkdir -p /var/www/mallway/dist.new && sudo tar -xf - -C /var/www/mallway/dist.new \
  && sudo rm -rf /var/www/mallway/dist.old && (sudo mv /var/www/mallway/dist /var/www/mallway/dist.old || true) && sudo mv /var/www/mallway/dist.new /var/www/mallway/dist"

echo "==> Dependências e reinício da API"
"${SSH[@]}" "cd /opt/mallway/server && sudo ./.venv/bin/pip install --quiet -r requirements.txt && sudo systemctl restart mallway-api && sleep 2 \
  && curl -fsS http://127.0.0.1:8091/api/health && echo"
echo "pronto: https://poraqui.omniasoftwares.com"
