'use strict';
/* Gera dados/importar.sql com o que foi lançado neste computador. O arquivo não vai para o GitHub. */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const regras = require('../src/Regras.js');

const pasta = path.join(__dirname, '..', 'dados');
const db = new DatabaseSync(path.join(pasta, 'planner.db'), { readOnly: true });
const aspas = v => "'" + String(v).replace(/'/g, "''") + "'";
const linhas = ['-- Importa os lançamentos feitos no computador. Rode no SQL Editor depois do esquema.sql.', 'begin;'];
let total = 0;

for (const [colecao, esquema] of Object.entries(regras.ESQUEMA)) {
  const campos = Object.keys(esquema);
  for (const bruta of db.prepare(`SELECT * FROM ${colecao} ORDER BY rowid`).all()) {
    const linha = regras.codificar(colecao, regras.decodificar(colecao, bruta));
    linhas.push(`insert into public.${colecao} (${campos.map(c => `"${c}"`).join(', ')}) values (${campos.map(c => aspas(linha[c])).join(', ')}) on conflict (id) do nothing;`);
    total++;
  }
}
linhas.push('commit;');
fs.writeFileSync(path.join(pasta, 'importar.sql'), linhas.join('\n') + '\n');
console.log(`${total} registros exportados para dados/importar.sql`);
