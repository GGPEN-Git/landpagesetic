# Tech-Gest SIGPIP — Monitoramento de Projectos de Investimento Público

Landing page SETIC-FP + plataforma webGIS de monitorização de estradas (React 18, Vite 5, Tailwind 3, ArcGIS Maps SDK 5.2).

## Arquitectura
```
Browser ──► API Node/Express (server/, :3001) ──► PostgreSQL 16 + PostGIS (Docker, :5433)
   │            └─ serve também o frontend compilado (dist/)
   └──────────► ArcGIS Online — lido AO VIVO (pontos monitorados, estradas, detecções/alertas, províncias, imagens) + Esri Wayback
```

**O que está onde**
- **ArcGIS (fonte de verdade, lido ao vivo)**: pontos monitorados, atributos e traçados das estradas, detecções e alertas, DPA.
  As camadas relêem o serviço a cada 2 minutos; o que for editado no ArcGIS aparece sem recarregar a página.
- **Base de dados da plataforma**: utilizadores, sessões, auditoria, projectos cadastrados na plataforma,
  catálogo de configuração (que camadas e que imagens pertencem a cada estrada) e lista de classificações.

## Instalação (1.ª vez)
```bash
npm install
npm run setup      # instala a API, arranca o PostGIS, cria o esquema e a configuração inicial
```
O `setup` mostra **uma vez** a palavra-passe temporária do utilizador `admin` (é obrigatório mudá-la no 1.º login).
Se a perder: `npm --prefix server run criar-admin -- admin "Suporte Aplicações"`.

## Correr
```bash
npm run db:up      # base de dados (se não estiver a correr)
npm run api        # API em http://127.0.0.1:3001
npm run dev        # frontend em desenvolvimento (http://localhost:5173, reencaminha /api)
# ou, como em produção:
npm run build && npm run api   # a API serve a aplicação em http://127.0.0.1:3001
```

## Segurança
- Palavras-passe com bcrypt (custo 12); mínimo 10 caracteres com letras e números.
- Sessões opacas em cookie `httpOnly` + `SameSite=Strict` (8 h), guardadas como hash na BD; logout e redefinição revogam-nas.
- Bloqueio de 15 min após 5 tentativas falhadas; limite de tentativas por IP.
- Perfis: **leitor** (consulta), **editor** (projectos e imagens), **admin** (tudo + utilizadores + auditoria).
- Auditoria de logins, falhas, criações, edições e eliminações.
- Em produção: `NODE_ENV=production` (cookie só por HTTPS) e `TRUST_PROXY=1` atrás de nginx/cloudflared.
- `server/.env` contém a palavra-passe da BD — não o partilhe nem o coloque no Git.

## Rotas
| Rota | Conteúdo |
|---|---|
| `/` | Landing page SETIC original (Explorar / Login / Acessar abrem `/login`) |
| `/login` | Entrada com utilizador/palavra-passe da base de dados; troca obrigatória no 1.º acesso |
| `/app` | Visão Geral: 21 províncias, pontos monitorados por estado, filtros Província/Município/Projecto, KPIs |
| `/app/analise` | Análise de Mudanças: 14 estradas, atributos, swipe Antes/Depois **com as datas junto ao divisor** |
| `/app/localizacao` | Pesquisa, coordenadas → ponto/distância/perímetro (área), desenho e conversão de coordenadas |
| `/app/alertas` | Detecção por satélite (Cacuaco): classes, medido vs reportado, alertas, relatório de fiscalização |
| `/app/repositorio` | Imagens de satélite GGPEN com data |
| `/app/cadastro` | Cadastro de novos projectos (ponto + traçado, DPA oficial, exportação GeoJSON/CSV) |
| `/app/guia` | Guia do Utilizador |
| `/app/utilizadores` | Administração: utilizadores, perfis, redefinição de palavra-passe, auditoria (só admin) |

## Configuração
Serviços ArcGIS e cores dos estados: `src/platform/config.ts`. Estradas e imagens estão na BD (tabelas `estradas`, `imagens`);
as imagens novas adicionam-se no Repositório (perfil editor/admin). Esquema: `server/db/001_init.sql`.

## Notas
- Imagens "antes/depois": as imagens GGPEN do projecto + Esri World Imagery Wayback (data real de captura lida dos metadados).
- O serviço `VIANA_18_12_2026` tem uma data futura no nome; está tratado como 18/12/2025 (ver `config.ts`).
- Os projectos cadastrados na plataforma ficam na BD, porque o serviço `pontos_monitorados_setic` é só de leitura. Se for criada uma camada ArcGIS editável, o cadastro pode passar a gravar directamente no ArcGIS.
- Alojamento estático com rotas: `public/_redirects` (Netlify). Noutros servidores, redireccionar tudo para `index.html`.

## Publicar no Render

O ficheiro [render.yaml](render.yaml) cria tudo de uma vez: a base de dados PostgreSQL (com PostGIS) e o serviço web, que serve a API e o frontend no mesmo endereço.

1. Enviar o projecto para um repositório GitHub/GitLab (o `.env` fica de fora pelo `.gitignore`).
2. No Render: **New → Blueprint**, escolher o repositório e confirmar.
3. No 1.º deploy, o arranque aplica as migrações, carrega o catálogo de estradas/imagens e cria o administrador. A palavra-passe temporária aparece **uma vez** nos *Logs* do serviço `sigpip` (procurar "Administrador criado"). Em alternativa, defina `ADMIN_PASSWORD` nas variáveis do serviço antes do 1.º deploy.
4. Entrar em `https://<serviço>.onrender.com/login` e definir a palavra-passe definitiva.

Notas:
- **Planos** (os pagos mais baixos): serviço web `starter` (512 MB, sempre ligado) e base de dados `basic-256mb` com 1 GB de disco (sem expiração, cópias de segurança diárias). Podem ser aumentados no painel sem perder dados.
- O build (Vite + ArcGIS) precisa de ~3 GB de memória. Se falhar com *heap out of memory*, active o *Performance build pipeline* nas definições da conta do Render.
- A base de dados só aceita ligações da rede interna do Render (`ipAllowList: []`). Para ligar de fora, adicione o seu IP no painel e use `PGSSL=require`.
- Os dados geográficos continuam a vir ao vivo do ArcGIS. Não é preciso configurar nada para isso.
