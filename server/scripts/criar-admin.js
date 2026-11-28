// Cria (ou repõe) um administrador:  npm run criar-admin -- <utilizador> "<Nome>"
// A palavra-passe é gerada e mostrada uma vez; é obrigatório mudá-la no primeiro login.
import crypto from "node:crypto";
import { pool, q } from "../src/db.js";
import { hashPassword } from "../src/auth.js";

const [username, nome] = process.argv.slice(2);
if (!username || !nome) {
    console.error('Uso: npm run criar-admin -- <utilizador> "<Nome completo>"');
    process.exit(1);
}
const password = crypto.randomBytes(12).toString("base64url") + "7";
try {
    await q(
        `INSERT INTO utilizadores (username, nome, papel, password_hash, mudar_password) VALUES ($1,$2,'admin',$3,true)
         ON CONFLICT (username) DO UPDATE SET papel='admin', activo=true, password_hash=EXCLUDED.password_hash,
             mudar_password=true, tentativas_falhadas=0, bloqueado_ate=NULL`,
        [username, nome, await hashPassword(password)]
    );
    await q("DELETE FROM sessoes WHERE utilizador_id = (SELECT id FROM utilizadores WHERE username = $1)", [username]);
    console.log(`Administrador "${username}" pronto. Palavra-passe temporária: ${password}`);
} finally {
    await pool.end();
}
