-- 002 — Listas de referência próprias da plataforma.
-- Nota: os dados geográficos (pontos monitorados, estradas, detecções, DPA) NÃO são copiados para aqui:
-- são lidos ao vivo dos serviços ArcGIS, para que as actualizações feitas lá apareçam de imediato.

CREATE TABLE classificacoes (
    id     serial PRIMARY KEY,
    nome   text NOT NULL UNIQUE,
    ordem  integer NOT NULL DEFAULT 0,
    activo boolean NOT NULL DEFAULT true
);
INSERT INTO classificacoes (nome, ordem) VALUES
  ('Construção de Estradas', 1), ('Reabilitação de Estradas', 2), ('Asfaltagem', 3), ('Terraplanagem', 4),
  ('Construção de Pontes', 5), ('Manutenção Rodoviária', 6), ('Estudo e Projecto', 7);
