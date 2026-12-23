'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const regras = require('../src/Regras.js');
const exemplo = require('./exemplo.js');

const raiz = path.join(__dirname, '..');
const demo = process.argv.includes('--demo');
const porta = Number(process.env.PORT) || 3000;

function abrirBanco(arquivo) {
  const db = new DatabaseSync(arquivo);
  for (const [colecao, esquema] of Object.entries(regras.ESQUEMA)) {
    const colunas = Object.keys(esquema).map(c => c === 'id' ? 'id TEXT PRIMARY KEY' : `${c} TEXT`);
    db.exec(`CREATE TABLE IF NOT EXISTS ${colecao} (${colunas.join(', ')})`);
    const existentes = db.prepare(`PRAGMA table_info(${colecao})`).all().map(c => c.name);
    for (const campo of Object.keys(esquema)) {
      if (!existentes.includes(campo)) db.exec(`ALTER TABLE ${colecao} ADD COLUMN ${campo} TEXT`);
    }
  }
  const campos = c => Object.keys(regras.ESQUEMA[c]);
  return {
    db,
    listar: c => db.prepare(`SELECT * FROM ${c} ORDER BY rowid`).all().map(l => regras.decodificar(c, l)),
    inserir(c, linhas) {
      const sql = db.prepare(`INSERT INTO ${c} (${campos(c)}) VALUES (${campos(c).map(() => '?')})`);
      for (const linha of linhas) {
        const cod = regras.codificar(c, linha);
        sql.run(...campos(c).map(k => cod[k]));
      }
    },
    atualizar(c, linha) {
      const cod = regras.codificar(c, linha);
      const outros = campos(c).filter(k => k !== 'id');
      db.prepare(`UPDATE ${c} SET ${outros.map(k => `${k} = ?`)} WHERE id = ?`).run(...outros.map(k => cod[k]), cod.id);
    },
    remover(c, ids) {
      const sql = db.prepare(`DELETE FROM ${c} WHERE id = ?`);
      ids.forEach(id => sql.run(id));
    }
  };
}

function executar(banco, acao, dados) {
  banco.db.exec('BEGIN');
  try {
    const resultado = regras.executarAcao(banco, acao, dados);
    banco.db.exec('COMMIT');
    return resultado;
  } catch (erro) {
    banco.db.exec('ROLLBACK');
    throw erro;
  }
}

function pagina() {
  const ler = nome => fs.readFileSync(path.join(raiz, 'src', nome + '.html'), 'utf8');
  return ler('Index')
    .replace(/<\?!=\s*incluir\('(\w+)'\);?\s*\?>/g, (_, nome) => ler(nome))
    .replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1"><title>MyFinance</title>');
}

function responder(res, status, tipo, corpo) {
  res.writeHead(status, { 'Content-Type': tipo + '; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(corpo);
}

fs.mkdirSync(path.join(raiz, 'dados'), { recursive: true });
const banco = abrirBanco(path.join(raiz, 'dados', demo ? 'exemplo.db' : 'planner.db'));
if (demo && banco.listar('pessoas').length === 0) exemplo(banco, executar);
if (!demo && banco.listar('pessoas').length === 0) {
  for (const nome of ['Rafael', 'Karol']) executar(banco, 'salvarPessoa', { nome });
}

http.createServer((req, res) => {
  const host = String(req.headers.host || '').split(':')[0];
  if (host !== 'localhost' && host !== '127.0.0.1') return responder(res, 403, 'text/plain', 'Acesso negado');
  if (req.method === 'GET' && req.url.split('?')[0] === '/') return responder(res, 200, 'text/html', pagina());
  if (req.method === 'POST' && req.url === '/api' && String(req.headers['content-type']).startsWith('application/json')) {
    const partes = [];
    let tamanho = 0;
    req.on('data', p => {
      tamanho += p.length;
      if (tamanho > 1e6) req.destroy();
      else partes.push(p);
    });
    req.on('end', () => {
      try {
        const { acao, dados } = JSON.parse(Buffer.concat(partes).toString('utf8'));
        responder(res, 200, 'application/json', JSON.stringify({ dados: executar(banco, acao, dados), demo }));
      } catch (erro) {
        responder(res, 400, 'application/json', JSON.stringify({ erro: erro.message }));
      }
    });
    return;
  }
  responder(res, 404, 'text/plain', 'Não encontrado');
}).listen(porta, '127.0.0.1', () => {
  console.log(`MyFinance em http://localhost:${porta}${demo ? ' (dados de exemplo)' : ''}`);
});
