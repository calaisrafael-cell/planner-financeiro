'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const regras = require('../src/Regras.js');

const ler = nome => fs.readFileSync(path.join(__dirname, '..', 'src', nome), 'utf8').replace(/<\/?script>/g, '');
const Calc = new Function(ler('Calculos.html') + '; return Calc;')();

function memoria() {
  const t = Object.fromEntries(Object.keys(regras.ESQUEMA).map(c => [c, []]));
  const copia = x => JSON.parse(JSON.stringify(x));
  return {
    listar: c => copia(t[c]),
    inserir: (c, l) => t[c].push(...copia(l)),
    atualizar: (c, l) => { t[c][t[c].findIndex(x => x.id === l.id)] = copia(l); },
    remover: (c, ids) => { t[c] = t[c].filter(x => !ids.includes(x.id)); }
  };
}

function preparar() {
  const banco = memoria();
  const fazer = (a, d) => regras.executarAcao(banco, a, d);
  fazer('salvarPessoa', { nome: 'A' });
  const [a, b] = fazer('salvarPessoa', { nome: 'B' }).pessoas.map(p => p.id);
  fazer('salvarRenda', { pessoaId: a, mes: '2026-01', valor: 600000 });
  fazer('salvarRenda', { pessoaId: b, mes: '2026-01', valor: 400000 });
  const gasto = extra => Object.assign({ descricao: 'Conta', mes: '2026-03', vencimento: '2026-03-31', valor: 100000,
    tipo: 'conjunta', participantes: [a, b] }, extra);
  return { fazer, gasto, a, b };
}

test('divide proporcionalmente ao ganho e não perde centavos', () => {
  const { fazer, gasto, a, b } = preparar();
  const dados = fazer('criarDespesa', gasto({ valor: 100001 }));
  const x = Calc.analisarDespesa(dados, dados.despesas[0]);
  assert.strictEqual(x.porPessoa[a].parte + x.porPessoa[b].parte, 100001);
  assert.strictEqual(x.porPessoa[a].parte, 60001);
});

test('mudança de ganho não altera meses anteriores', () => {
  const { fazer, a, b } = preparar();
  const dados = fazer('salvarRenda', { pessoaId: b, mes: '2026-05', valor: 600000 });
  assert.strictEqual(Calc.dividir(dados, 1000, [a, b], 'proporcional', '2026-04').partes[b], 400);
  assert.strictEqual(Calc.dividir(dados, 1000, [a, b], 'proporcional', '2026-05').partes[b], 500);
});

test('reembolso considera a parte de quem pagou como quitada', () => {
  const { fazer, gasto, a, b } = preparar();
  const dados = fazer('criarDespesa', gasto({ acerto: 'reembolso', pagadorId: a }));
  const x = Calc.analisarDespesa(dados, dados.despesas[0]);
  assert.strictEqual(x.porPessoa[a].falta, 0);
  assert.strictEqual(x.porPessoa[b].falta, 40000);
});

test('parcelas somam o total e vencimento respeita o fim do mês', () => {
  const { fazer, gasto } = preparar();
  const dados = fazer('criarDespesa', gasto({ mes: '2026-01', vencimento: '2026-01-31', repeticao: 'parcelada', vezes: 3 }));
  assert.strictEqual(Calc.soma(dados.despesas.map(d => d.valor)), 100000);
  assert.deepStrictEqual(dados.despesas.map(d => d.vencimento), ['2026-01-31', '2026-02-28', '2026-03-31']);
});

test('editar e excluir este e os próximos preserva os anteriores', () => {
  const { fazer, gasto } = preparar();
  let dados = fazer('criarDespesa', gasto({ repeticao: 'mensal', vezes: 3 }));
  const segundo = dados.despesas[1];
  dados = fazer('editarDespesa', Object.assign({}, segundo, { valor: 5000, escopo: 'proximas' }));
  assert.deepStrictEqual(dados.despesas.map(d => d.valor), [100000, 5000, 5000]);
  dados = fazer('excluirDespesa', { id: segundo.id, escopo: 'proximas' });
  assert.strictEqual(dados.despesas.length, 1);
});

test('plano calcula quanto cada um guarda por mês', () => {
  const { fazer, a, b } = preparar();
  const dados = fazer('salvarPlano', { nome: 'Viagem', mesInicio: '2026-12', mesAlvo: '2028-03', participantes: [a, b],
    itens: [{ nome: 'Total', valor: 1500000 }] });
  const p = Calc.analisarPlano(dados, dados.planos[0], '2026-12');
  assert.strictEqual(p.porPessoa[a].porMes, 60000);
  assert.strictEqual(p.porPessoa[b].porMes, 40000);
});

test('não exclui pessoa com lançamentos e recusa valor inválido', () => {
  const { fazer, gasto, a } = preparar();
  fazer('criarDespesa', gasto({}));
  assert.throws(() => fazer('excluir', { colecao: 'pessoas', id: a }), /Desative/);
  assert.throws(() => fazer('criarDespesa', gasto({ valor: 0 })), /maior que zero/);
});

test('divisão definida: exige soma exata e reparte as parcelas sem perder centavos', () => {
  const { fazer, gasto, a, b } = preparar();
  assert.throws(() => fazer('criarDespesa', gasto({ divisao: 'manual', partes: { [a]: 1, [b]: 2 } })), /soma das partes/);
  const dados = fazer('criarDespesa', gasto({ divisao: 'manual', partes: { [a]: 70001, [b]: 29999 }, repeticao: 'parcelada', vezes: 3 }));
  const analises = dados.despesas.map(d => Calc.analisarDespesa(dados, d));
  assert.strictEqual(Calc.soma(analises.map(x => x.porPessoa[a].parte)), 70001);
  assert.strictEqual(Calc.soma(analises.map(x => x.porPessoa[b].parte)), 29999);
  analises.forEach(x => assert.strictEqual(x.porPessoa[a].parte + x.porPessoa[b].parte, x.despesa.valor));
});

test('gasto individual não guarda forma de acerto', () => {
  const { fazer, gasto, a, b } = preparar();
  const dados = fazer('criarDespesa', gasto({ tipo: 'individual', pessoaId: a, acerto: 'reembolso', pagadorId: b }));
  assert.strictEqual(dados.despesas[0].acerto, 'deposito');
});

test('plano aceita divisão por item e padrão em percentual', () => {
  const { fazer, a, b } = preparar();
  const dados = fazer('salvarPlano', { nome: 'P', mesInicio: '2026-12', mesAlvo: '2027-10', participantes: [a, b],
    divisao: 'manual', percentuais: { [a]: 7000, [b]: 3000 },
    itens: [{ nome: 'x', valor: 100000 }, { nome: 'y', valor: 50000, divisao: 'manual', partes: { [a]: 0, [b]: 50000 } }, { nome: 'z', valor: 10000, divisao: 'proporcional' }] });
  const p = Calc.analisarPlano(dados, dados.planos[0], '2026-12');
  assert.strictEqual(p.porPessoa[a].parte, 76000);
  assert.strictEqual(p.porPessoa[b].parte, 84000);
});
