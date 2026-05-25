# 🕯 Detetive — Mansão do Crime (Multiplayer Online)

Jogo de detetive estilo Cluedo com multiplayer online em tempo real via WebSockets.

## 🚀 Como publicar no Railway (via GitHub)

### Passo 1 — Criar repositório no GitHub

1. Acesse [github.com/new](https://github.com/new)
2. Nome: `cluedo-online`
3. Marque **Private** (opcional)
4. Clique em **Create repository**
5. Suba os arquivos:

```bash
git init
git add .
git commit -m "Detetive online - primeiro deploy"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/cluedo-online.git
git push -u origin main
```

> Se não tiver Git instalado: baixe em [git-scm.com](https://git-scm.com)

### Passo 2 — Deploy no Railway

1. Acesse [railway.app](https://railway.app) e faça login com sua conta GitHub
2. Clique em **New Project** → **Deploy from GitHub repo**
3. Selecione o repositório `cluedo-online`
4. Railway detecta automaticamente o Node.js e faz o deploy
5. Após o deploy, clique em **Settings** → **Networking** → **Generate Domain**
6. Pronto! Você terá uma URL tipo `cluedo-online.railway.app`

### Passo 3 — Jogar

- Compartilhe o link com os amigos
- Um jogador clica em **Criar Sala** e compartilha o código de 5 letras
- Os outros entram com o código
- O host inicia quando todos escolherem um personagem

---

## 📁 Estrutura do projeto

```
cluedo-online/
├── server.js          ← Servidor Node.js + Socket.io (lógica do jogo)
├── package.json       ← Dependências
├── .gitignore
└── public/
    └── index.html     ← Frontend completo (mapa, cartas, notebook, clima)
```

## 🎮 Funcionalidades

- **Multiplayer em tempo real** — até 6 jogadores por sala
- **Código de sala** — 5 letras geradas automaticamente
- **Chat integrado** — durante a espera e durante o jogo
- **Mapa interativo** com fotos reais das salas
- **Caderno de notas** com auto-marcação quando uma carta é revelada
- **Clima real** (OpenWeather API) influencia a atmosfera da mansão
- **Música de fundo** com controle de volume
- **Refutação privada** — só o jogador que perguntou vê qual carta foi mostrada

## 🛠 Rodar localmente (opcional)

```bash
npm install
npm start
# Acesse: http://localhost:3000
```

## 🔧 Variáveis de ambiente

Nenhuma obrigatória — a chave do OpenWeather está embutida no cliente.
O Railway define `PORT` automaticamente.

---

Desenvolvido com Node.js + Express + Socket.io
