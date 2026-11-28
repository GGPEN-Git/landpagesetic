// Carrega a configuração inicial da plataforma:
//  - 14 estradas do módulo Análise e as respectivas camadas vectoriais (URLs dos serviços ArcGIS)
//  - registo das imagens de satélite GGPEN (ImageServer + data de aquisição)
//  - primeiro administrador (só se ainda não houver nenhum)
// Os dados geográficos e atributos (pontos, estradas, detecções) NÃO são copiados: a plataforma lê-os
// ao vivo do ArcGIS.
// Pode ser corrido várias vezes: não duplica dados.
import crypto from "node:crypto";
import { pool, q } from "../src/db.js";
import { hashPassword } from "../src/auth.js";

const FS = "https://services-eu1.arcgis.com/7r9gTPdSG9MPi1LZ/arcgis/rest/services";
const IS = "https://tiledimageservices-eu1.arcgis.com/7r9gTPdSG9MPi1LZ/arcgis/rest/services";
const L = (s) => `${FS}/${s}/FeatureServer/0`;

const ESTRADAS = [
    ["camama-viana", "Estrada de Camama Viana", [L("Troco_Camama_Viana"), L("ESTRADA_DE_CAMAMA_VIANA_UTM")], {}],
    ["aeroporto-zango", "Estrada do Novo Aeroporto - Zango - Via Express", [L("Vector_Estradas_Zango_Novo_Aeroporto")], { Provincia: "Icolo e Bengo" }],
    ["cacuaco", "Estrada Nacional de Cacuaco", [L("Estrada_Nacional_de_Cacuaco")], {}],
    ["viana-park", "Estrada de Viana Park", [L("Estrada_Viana_Park")], {}],
    ["aeroporto-muxima", "Estrada do Novo Aeroporto Muxima", [L("Estrada_Novo_Aeroporto_Muxima_UTM")], {}],
    ["ponte25", "Estrada Ponte 25 Praça do 30", [L("Estrada_Ponte25_Praca30")], {}],
    ["miguel-angelo", "Miguel Ângelo", [L("Estrada_Miguel_Angelo")], {}],
    ["quirima", "Quirima Luquembo", [L("Quirima_Luquembo")], { Provincia: "Malanje" }],
    ["mussende-andulo", "Reabilitação da EN 140295 Troco Mussende Andulo", [L("Reabilitação_da_EN_140295_Troco_Mussende_Andulo")], { Provincia: "Cuanza-Sul e Bié", Comprimento: "168 km" }],
    ["terraplanagem-83", "Terraplanagem e Reabilitação De 83 Km De Estrada e Quatro Pontes", [L("Terraplanagem_E_Reabilitacao_De_83_Km_De_Estrada_e_Quatro_Pontes")], {}],
    ["sao-francisco", "Asfaltagem Da Estrada São Francisco Aeroporto", [L("Estrada_Sao_Francisco_Aeroporto")], {}],
    ["dande-7km", "Asfaltagem e Lancilagem de 7 Km de Estrada no Municipio do Dande", [L("7Km_de_Estrada_Dande")], { Provincia: "Bengo", Municipio: "Dande" }],
    ["bibala-lola", "Estudo e Reabilitação da Estrada EC-104 Troco Bibala Lola", [L("Estrada_EC_104_Troco_Bibala_Lola")], { Provincia: "Namibe" }],
    ["kimpa-vita", "Kimpa Vita", [L("Kimpa_Vita")], {}],
];

const IMAGENS = [
    ["VIANA_18_12_2026", "camama-viana", "Camama - Viana", "2025-12-18", "O nome do serviço indica 18/12/2026; assumido 18/12/2025."],
    ["VIANA_03_02_2026", "camama-viana", "Camama - Viana", "2026-02-03", null],
    ["CAMAMA_VIANA_MOSAICO_03022026", "camama-viana", "Camama - Viana (mosaico completo)", "2026-02-03", null],
    ["VIANA_02_03_2026", "camama-viana", "Camama - Viana", "2026-03-02", null],
    ["VIANA_26_05_2026", "camama-viana", "Camama - Viana", "2026-05-26", null],
    ["Aeroporto_01_03_2025", "aeroporto-zango", "Novo Aeroporto", "2025-03-01", null],
];

async function catalogo() {
    console.log("→ estradas e imagens…");
    for (const [i, [id, nome, camadas, extra]] of ESTRADAS.entries()) {
        await q(
            `INSERT INTO estradas (id, nome, ordem, camadas, extra) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (id) DO UPDATE SET nome=EXCLUDED.nome, ordem=EXCLUDED.ordem, camadas=EXCLUDED.camadas, extra=EXCLUDED.extra`,
            [id, nome, i + 1, camadas, extra]
        );
    }
    for (const [id, estrada, rotulo, data, nota] of IMAGENS) {
        await q(
            `INSERT INTO imagens (id, estrada_id, rotulo, data_aquisicao, url, nota) VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (id) DO NOTHING`,
            [id, estrada, rotulo, data, `${IS}/${id}/ImageServer`, nota]
        );
    }
    console.log(`   ${ESTRADAS.length} estradas, ${IMAGENS.length} imagens.`);
}

async function admin() {
    const { rows } = await q("SELECT count(*)::int AS n FROM utilizadores WHERE papel = 'admin'");
    if (rows[0].n > 0) return console.log("→ administrador já existe (não alterado).");
    const username = process.env.ADMIN_USER || "admin";
    const nome = process.env.ADMIN_NOME || "Suporte Aplicações";
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(12).toString("base64url") + "7";
    await q(
        `INSERT INTO utilizadores (username, nome, papel, password_hash, mudar_password) VALUES ($1,$2,'admin',$3,true)`,
        [username, nome, await hashPassword(password)]
    );
    console.log("\n=============================================================");
    console.log(" Administrador criado");
    console.log(`   utilizador:    ${username}`);
    if (!process.env.ADMIN_PASSWORD) console.log(`   palavra-passe: ${password}`);
    console.log(" Será pedida uma nova palavra-passe no primeiro login.");
    console.log("=============================================================\n");
}

try {
    await catalogo();
    await admin();
} catch (e) {
    console.error("ERRO:", e.message);
    process.exitCode = 1;
} finally {
    await pool.end();
}
