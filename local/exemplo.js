'use strict';

/* Dados fictícios, usados somente com "npm run demo". */
module.exports = function (banco, executar) {
  const agora = new Date();
  const mes = n => {
    const d = new Date(agora.getFullYear(), agora.getMonth() + n, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const fazer = (acao, dados) => executar(banco, acao, dados);

  fazer('salvarPessoa', { nome: 'Ana' });
  const dados = fazer('salvarPessoa', { nome: 'Bruno' });
  const [ana, bruno] = dados.pessoas.map(p => p.id);
  fazer('salvarRenda', { pessoaId: ana, mes: mes(-3), valor: 620000 });
  fazer('salvarRenda', { pessoaId: bruno, mes: mes(-3), valor: 410000 });

  const conjunta = { tipo: 'conjunta', participantes: [ana, bruno], divisao: 'proporcional', acerto: 'deposito' };
  const gasto = (descricao, categoria, valor, inicio, dia, extra) => fazer('criarDespesa', Object.assign(
    { descricao, categoria, valor, mes: mes(inicio), vencimento: `${mes(inicio)}-${dia}` }, extra));

  gasto('Aluguel', 'Moradia', 220000, -3, '05', { ...conjunta, repeticao: 'mensal', vezes: 15 });
  gasto('Energia', 'Contas da casa', 23000, -3, '12', { ...conjunta, repeticao: 'mensal', vezes: 4 });
  gasto('Internet', 'Contas da casa', 11990, -3, '15', { ...conjunta, repeticao: 'mensal', vezes: 15 });
  gasto('Supermercado', 'Alimentação', 135000, -1, '08', conjunta);
  gasto('Supermercado', 'Alimentação', 168000, 0, '08', { ...conjunta, acerto: 'reembolso', pagadorId: ana });
  gasto('Restaurante', 'Lazer', 26000, 0, '14', { ...conjunta, acerto: 'reembolso', pagadorId: bruno });
  gasto('Geladeira', 'Casa e móveis', 360000, 0, '20', { ...conjunta, repeticao: 'parcelada', vezes: 10 });
  gasto('Academia', 'Saúde', 12000, -2, '10', { tipo: 'individual', pessoaId: ana, repeticao: 'mensal', vezes: 14 });
  gasto('Curso de inglês', 'Educação', 32000, -2, '18', { tipo: 'individual', pessoaId: bruno, repeticao: 'mensal', vezes: 8 });
  gasto('Roupas', 'Compras', 41000, 0, '22', { tipo: 'individual', pessoaId: ana });

  const atual = fazer('carregar');
  const aluguel = atual.despesas.find(d => d.descricao === 'Aluguel' && d.mes === mes(0));
  fazer('salvarPagamento', { despesaId: aluguel.id, pessoaId: ana, valor: 132427, data: `${mes(0)}-04` });
  fazer('salvarPagamento', { despesaId: aluguel.id, pessoaId: bruno, valor: 50000, data: `${mes(0)}-05` });

  const comPlano = fazer('salvarPlano', {
    nome: 'Viagem de férias', mesInicio: mes(0), mesAlvo: mes(15), participantes: [ana, bruno], divisao: 'proporcional',
    itens: [{ nome: 'Passagens', valor: 480000 }, { nome: 'Hospedagem', valor: 520000 }, { nome: 'Alimentação e passeios', valor: 400000 }]
  });
  fazer('salvarAporte', { planoId: comPlano.planos[0].id, pessoaId: ana, mes: mes(0), valor: 56000 });
};
