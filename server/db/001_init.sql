-- Tech-Gest SIGPIP — esquema inicial (PostgreSQL 16 + PostGIS 3.4)

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;     -- username/email sem distinção de maiúsculas

-- ------------------------------------------------------------------
-- Utilizadores e sessões
-- ------------------------------------------------------------------
CREATE TYPE papel AS ENUM ('admin', 'editor', 'leitor');

CREATE TABLE utilizadores (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username            citext NOT NULL UNIQUE CHECK (username ~ '^[a-zA-Z0-9._-]{3,40}$'),
    nome                text   NOT NULL CHECK (length(trim(nome)) > 0),
    email               citext UNIQUE,
    instituicao         text,
    password_hash       text   NOT NULL,
    papel               papel  NOT NULL DEFAULT 'leitor',
    activo              boolean NOT NULL DEFAULT true,
    mudar_password      boolean NOT NULL DEFAULT false,  -- obriga a mudar no próximo login
    tentativas_falhadas integer NOT NULL DEFAULT 0,
    bloqueado_ate       timestamptz,
    ultimo_login        timestamptz,
    criado_em           timestamptz NOT NULL DEFAULT now(),
    actualizado_em      timestamptz NOT NULL DEFAULT now()
);

-- Sessões opacas (só o hash do token é guardado) — revogáveis no logout
CREATE TABLE sessoes (
    token_hash     text PRIMARY KEY,
    utilizador_id  uuid NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
    criada_em      timestamptz NOT NULL DEFAULT now(),
    expira_em      timestamptz NOT NULL,
    ip             inet,
    user_agent     text
);
CREATE INDEX sessoes_utilizador_idx ON sessoes (utilizador_id);
CREATE INDEX sessoes_expira_idx ON sessoes (expira_em);

-- ------------------------------------------------------------------
-- Projectos de investimento público
-- ------------------------------------------------------------------
CREATE TYPE estado_execucao AS ENUM
    ('EM_CARACTERIZACAO', 'AGUARDA_CONTRATO', 'EM_EXECUCAO', 'CONCLUIDO', 'SUSPENSO', 'OUTRO');

CREATE TABLE projectos (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nome             text NOT NULL CHECK (length(trim(nome)) > 0),
    descricao        text,
    classificacao    text,
    natureza         text,
    provincia        text,
    municipio        text,
    comuna           text,
    abrangencia      text,
    estado           estado_execucao NOT NULL DEFAULT 'EM_CARACTERIZACAO',
    custo            numeric(20,2) CHECK (custo IS NULL OR custo >= 0),
    moeda            char(3) NOT NULL DEFAULT 'AOA',
    data_inicio      date,
    data_fim         date,
    extensao_km      numeric(12,3) CHECK (extensao_km IS NULL OR extensao_km >= 0),
    empreiteiro      text,
    fiscalizacao     text,
    relatorio_url    text,
    geom             geometry(Point, 4326) NOT NULL,
    tracado          geometry(LineString, 4326),
    -- origem dos dados: importado do serviço ArcGIS ou cadastrado na plataforma
    origem           text NOT NULL DEFAULT 'cadastro' CHECK (origem IN ('arcgis', 'cadastro')),
    arcgis_globalid  text UNIQUE,
    sigpip_id        text,            -- id do projecto no SIGPIP (Data_id)
    criado_por       uuid REFERENCES utilizadores(id) ON DELETE SET NULL,
    criado_em        timestamptz NOT NULL DEFAULT now(),
    actualizado_por  uuid REFERENCES utilizadores(id) ON DELETE SET NULL,
    actualizado_em   timestamptz NOT NULL DEFAULT now(),
    CHECK (data_fim IS NULL OR data_inicio IS NULL OR data_fim >= data_inicio)
);
CREATE INDEX projectos_geom_idx ON projectos USING gist (geom);
CREATE INDEX projectos_prov_idx ON projectos (provincia, municipio);
CREATE INDEX projectos_estado_idx ON projectos (estado);

-- ------------------------------------------------------------------
-- Estradas monitorizadas (módulo Análise) e imagens de satélite
-- ------------------------------------------------------------------
CREATE TABLE estradas (
    id           text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),
    nome         text NOT NULL,
    ordem        integer NOT NULL DEFAULT 0,
    camadas      text[] NOT NULL DEFAULT '{}',   -- URLs de FeatureServer/0
    extra        jsonb  NOT NULL DEFAULT '{}',   -- atributos em falta nos serviços
    projecto_id  uuid REFERENCES projectos(id) ON DELETE SET NULL,
    activo       boolean NOT NULL DEFAULT true,
    criado_em    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE imagens (
    id              text PRIMARY KEY,            -- nome do serviço
    estrada_id      text REFERENCES estradas(id) ON DELETE SET NULL,
    rotulo          text NOT NULL,
    data_aquisicao  date NOT NULL,
    url             text NOT NULL,
    fornecedor      text,
    resolucao_m     numeric(6,3),
    nota            text,
    criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX imagens_estrada_idx ON imagens (estrada_id, data_aquisicao);

-- ------------------------------------------------------------------
-- Auditoria
-- ------------------------------------------------------------------
CREATE TABLE auditoria (
    id             bigserial PRIMARY KEY,
    em             timestamptz NOT NULL DEFAULT now(),
    utilizador_id  uuid REFERENCES utilizadores(id) ON DELETE SET NULL,
    username       text,
    accao          text NOT NULL,      -- login, login_falhado, criar, editar, eliminar, ...
    entidade       text,
    entidade_id    text,
    detalhes       jsonb,
    ip             inet
);
CREATE INDEX auditoria_em_idx ON auditoria (em DESC);

-- Controlo de versões do esquema
CREATE TABLE IF NOT EXISTS schema_migrations (
    versao     text PRIMARY KEY,
    aplicada_em timestamptz NOT NULL DEFAULT now()
);
