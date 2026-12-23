/* Regras de dados compartilhadas entre o Apps Script e o servidor local.
   Valores em dinheiro são sempre inteiros em centavos. */

var ESQUEMA = {
  pessoas: { id: 'texto', nome: 'texto', cor: 'int', ativo: 'bool' },
  rendas: { id: 'texto', pessoaId: 'texto', mes: 'texto', valor: 'int' },
  despesas: {
    id: 'texto', descricao: 'texto', categoria: 'texto', mes: 'texto', vencimento: 'texto', valor: 'int',
    tipo: 'texto', pessoaId: 'texto', participantes: 'json', divisao: 'texto', acerto: 'texto',
    pagadorId: 'texto', serieId: 'texto', parcela: 'texto', observacao: 'texto', partes: 'json'
  },
  pagamentos: { id: 'texto', despesaId: 'texto', pessoaId: 'texto', valor: 'int', data: 'texto', observacao: 'texto' },
  planos: { id: 'texto', nome: 'texto', mesInicio: 'texto', mesAlvo: 'texto', participantes: 'json', divisao: 'texto', itens: 'json', observacao: 'texto', percentuais: 'json' },
  aportes: { id: 'texto', planoId: 'texto', pessoaId: 'texto', mes: 'texto', valor: 'int', observacao: 'texto' }
};

function codificar(colecao, linha) {
  var saida = {};
  Object.keys(ESQUEMA[colecao]).forEach(function (campo) {
    var tipo = ESQUEMA[colecao][campo];
    var v = linha[campo];
    if (tipo === 'json') saida[campo] = JSON.stringify(v || []);
    else if (tipo === 'bool') saida[campo] = v ? '1' : '0';
    else saida[campo] = v === undefined || v === null ? '' : String(v);
  });
  return saida;
}

function decodificar(colecao, linha) {
  var saida = {};
  Object.keys(ESQUEMA[colecao]).forEach(function (campo) {
    var tipo = ESQUEMA[colecao][campo];
    var v = linha[campo] === undefined || linha[campo] === null ? '' : String(linha[campo]);
    if (tipo === 'json') saida[campo] = v ? JSON.parse(v) : [];
    else if (tipo === 'bool') saida[campo] = v === '1';
    else if (tipo === 'int') saida[campo] = Number(v) || 0;
    else saida[campo] = v;
  });
  return saida;
}

function novoId(prefixo) {
  return prefixo + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function exigir(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem);
}

function texto(v, limite) {
  return String(v === undefined || v === null ? '' : v).trim().slice(0, limite || 200);
}

function mesValido(v) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(v); }
function dataValida(v) { return v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v); }
function inteiroPositivo(v) { return Number.isInteger(v) && v > 0 && v <= 100000000000; }

function somarMeses(mes, n) {
  var p = mes.split('-');
  var total = Number(p[0]) * 12 + Number(p[1]) - 1 + n;
  return Math.floor(total / 12) + '-' + ('0' + ((total % 12) + 1)).slice(-2);
}

function mesesEntre(de, ate) {
  var a = de.split('-'), b = ate.split('-');
  return (Number(b[0]) - Number(a[0])) * 12 + Number(b[1]) - Number(a[1]);
}

function dataNoMes(data, mes) {
  var p = mes.split('-');
  var ultimo = new Date(Number(p[0]), Number(p[1]), 0).getDate();
  return mes + '-' + ('0' + Math.min(Number(data.slice(8, 10)), ultimo)).slice(-2);
}

function buscar(banco, colecao, id) {
  var achado = banco.listar(colecao).filter(function (l) { return l.id === id; })[0];
  exigir(achado, 'Registro não encontrado. Atualize a página.');
  return achado;
}

function exigirPessoas(banco, ids) {
  var existentes = banco.listar('pessoas').map(function (p) { return p.id; });
  exigir(Array.isArray(ids) && ids.length > 0, 'Selecione pelo menos uma pessoa.');
  ids.forEach(function (id) { exigir(existentes.indexOf(id) >= 0, 'Pessoa não encontrada.'); });
}

function conferirPartes(partes, participantes, total, mensagem) {
  var saida = {};
  var soma = 0;
  participantes.forEach(function (id) {
    var v = partes ? partes[id] : undefined;
    exigir(Number.isInteger(v) && v >= 0, mensagem);
    saida[id] = v;
    soma += v;
  });
  exigir(soma === total, mensagem);
  return saida;
}

function prepararDespesa(banco, d) {
  var r = {
    descricao: texto(d.descricao, 120), categoria: texto(d.categoria, 40) || 'Outros',
    mes: texto(d.mes), vencimento: texto(d.vencimento), valor: d.valor,
    tipo: d.tipo === 'conjunta' ? 'conjunta' : 'individual',
    divisao: ['igual', 'manual'].indexOf(d.divisao) >= 0 ? d.divisao : 'proporcional',
    acerto: d.acerto === 'reembolso' && d.tipo === 'conjunta' ? 'reembolso' : 'deposito',
    observacao: texto(d.observacao, 500)
  };
  exigir(r.descricao, 'Informe a descrição.');
  exigir(mesValido(r.mes), 'Mês inválido.');
  exigir(dataValida(r.vencimento), 'Vencimento inválido.');
  exigir(inteiroPositivo(r.valor), 'Informe um valor maior que zero.');
  if (r.tipo === 'conjunta') {
    exigirPessoas(banco, d.participantes);
    exigir(d.participantes.length > 1, 'Um gasto conjunto precisa de pelo menos duas pessoas.');
    r.participantes = d.participantes.slice();
    r.pessoaId = '';
    r.partes = r.divisao === 'manual' ? conferirPartes(d.partes, r.participantes, r.valor, 'A soma das partes precisa ser igual ao valor do gasto.') : [];
  } else {
    exigirPessoas(banco, [d.pessoaId]);
    r.pessoaId = d.pessoaId;
    r.participantes = [];
    r.divisao = 'proporcional';
    r.partes = [];
  }
  if (r.acerto === 'reembolso') {
    exigirPessoas(banco, [d.pagadorId]);
    r.pagadorId = d.pagadorId;
  } else {
    r.pagadorId = '';
  }
  return r;
}

var ACOES = {
  salvarPessoa: function (banco, d) {
    var nome = texto(d.nome, 60);
    exigir(nome, 'Informe o nome.');
    if (d.id) {
      var p = buscar(banco, 'pessoas', d.id);
      p.nome = nome;
      p.ativo = d.ativo !== false;
      banco.atualizar('pessoas', p);
    } else {
      banco.inserir('pessoas', [{ id: novoId('p'), nome: nome, cor: banco.listar('pessoas').length % 8, ativo: true }]);
    }
  },

  salvarRenda: function (banco, d) {
    exigirPessoas(banco, [d.pessoaId]);
    exigir(mesValido(d.mes), 'Mês inválido.');
    exigir(Number.isInteger(d.valor) && d.valor >= 0, 'Valor inválido.');
    var rendas = banco.listar('rendas');
    var doMes = rendas.filter(function (r) { return r.pessoaId === d.pessoaId && r.mes === d.mes; })[0];
    var atual = d.id ? buscar(banco, 'rendas', d.id) : doMes;
    exigir(!d.id || !doMes || doMes.id === d.id, 'Essa pessoa já tem um ganho registrado nesse mês.');
    if (atual) {
      atual.mes = d.mes;
      atual.valor = d.valor;
      banco.atualizar('rendas', atual);
    } else {
      banco.inserir('rendas', [{ id: novoId('r'), pessoaId: d.pessoaId, mes: d.mes, valor: d.valor }]);
    }
  },

  criarDespesa: function (banco, d) {
    var base = prepararDespesa(banco, d);
    var tipo = d.repeticao || 'unica';
    var vezes = tipo === 'unica' ? 1 : Number(d.vezes);
    exigir(Number.isInteger(vezes) && vezes >= 1 && vezes <= 120, 'Informe entre 1 e 120 meses ou parcelas.');
    exigir(tipo !== 'parcelada' || base.valor >= vezes, 'Valor muito baixo para essa quantidade de parcelas.');
    var serie = vezes > 1 ? novoId('s') : '';
    var linhas = [];
    var restante = base.divisao === 'manual' ? JSON.parse(JSON.stringify(base.partes)) : null;
    var falta = base.valor;
    for (var i = 0; i < vezes; i++) {
      var linha = JSON.parse(JSON.stringify(base));
      linha.id = novoId('d') + i;
      linha.serieId = serie;
      linha.mes = somarMeses(base.mes, i);
      linha.vencimento = base.vencimento ? dataNoMes(base.vencimento, somarMeses(base.vencimento.slice(0, 7), i)) : '';
      linha.parcela = '';
      if (tipo === 'parcelada') {
        linha.valor = Math.floor(base.valor / vezes) + (i < base.valor % vezes ? 1 : 0);
        linha.parcela = (i + 1) + '/' + vezes;
        if (restante) {
          var acumulado = 0, usado = 0;
          base.participantes.forEach(function (id) {
            acumulado += restante[id];
            var parte = Math.round(linha.valor * acumulado / falta) - usado;
            usado += parte;
            linha.partes[id] = parte;
          });
          base.participantes.forEach(function (id) { restante[id] -= linha.partes[id]; });
          falta -= linha.valor;
        }
      }
      linhas.push(linha);
    }
    banco.inserir('despesas', linhas);
  },

  editarDespesa: function (banco, d) {
    var atual = buscar(banco, 'despesas', d.id);
    var novo = prepararDespesa(banco, d);
    var alvos = [atual];
    if (d.escopo === 'proximas' && atual.serieId) {
      alvos = banco.listar('despesas').filter(function (x) {
        return x.serieId === atual.serieId && x.mes >= atual.mes;
      });
    }
    var mesOriginal = atual.mes;
    var deslocamento = mesesEntre(mesOriginal, novo.mes);
    alvos.forEach(function (alvo) {
      var distancia = mesesEntre(mesOriginal, alvo.mes);
      var mes = somarMeses(alvo.mes, deslocamento);
      var vencimento = novo.vencimento
        ? dataNoMes(novo.vencimento, somarMeses(novo.vencimento.slice(0, 7), distancia)) : '';
      Object.keys(novo).forEach(function (k) { alvo[k] = novo[k]; });
      alvo.mes = mes;
      alvo.vencimento = vencimento;
      banco.atualizar('despesas', alvo);
    });
  },

  excluirDespesa: function (banco, d) {
    var atual = buscar(banco, 'despesas', d.id);
    var ids = [atual.id];
    if (d.escopo === 'proximas' && atual.serieId) {
      ids = banco.listar('despesas').filter(function (x) {
        return x.serieId === atual.serieId && x.mes >= atual.mes;
      }).map(function (x) { return x.id; });
    }
    banco.remover('pagamentos', banco.listar('pagamentos').filter(function (p) {
      return ids.indexOf(p.despesaId) >= 0;
    }).map(function (p) { return p.id; }));
    banco.remover('despesas', ids);
  },

  salvarPagamento: function (banco, d) {
    buscar(banco, 'despesas', d.despesaId);
    exigirPessoas(banco, [d.pessoaId]);
    exigir(inteiroPositivo(d.valor), 'Informe um valor maior que zero.');
    var data = texto(d.data);
    exigir(data && dataValida(data), 'Informe a data.');
    var linha = { despesaId: d.despesaId, pessoaId: d.pessoaId, valor: d.valor, data: data, observacao: texto(d.observacao, 200) };
    if (d.id) {
      linha.id = buscar(banco, 'pagamentos', d.id).id;
      banco.atualizar('pagamentos', linha);
    } else {
      linha.id = novoId('g');
      banco.inserir('pagamentos', [linha]);
    }
  },

  salvarPlano: function (banco, d) {
    var linha = {
      nome: texto(d.nome, 80), mesInicio: texto(d.mesInicio), mesAlvo: texto(d.mesAlvo),
      participantes: d.participantes, divisao: ['igual', 'manual'].indexOf(d.divisao) >= 0 ? d.divisao : 'proporcional',
      observacao: texto(d.observacao, 500), percentuais: []
    };
    exigir(linha.nome, 'Informe o nome do plano.');
    exigir(mesValido(linha.mesInicio) && mesValido(linha.mesAlvo), 'Mês inválido.');
    exigir(linha.mesAlvo >= linha.mesInicio, 'O mês da meta deve ser igual ou posterior ao início.');
    exigirPessoas(banco, linha.participantes);
    if (linha.divisao === 'manual') {
      linha.percentuais = conferirPartes(d.percentuais, linha.participantes, 10000, 'Os percentuais da divisão padrão precisam somar 100%.');
    }
    var itens = d.itens || [];
    exigir(itens.length > 0, 'Adicione pelo menos um item de custo.');
    linha.itens = itens.map(function (i) {
      var item = { nome: texto(i.nome, 80), valor: i.valor, divisao: ['proporcional', 'igual', 'manual'].indexOf(i.divisao) >= 0 ? i.divisao : 'padrao' };
      exigir(item.nome && inteiroPositivo(item.valor), 'Cada item precisa de nome e valor.');
      if (item.divisao === 'manual') {
        item.partes = conferirPartes(i.partes, linha.participantes, item.valor, 'Em "' + item.nome + '", a soma das partes precisa ser igual ao valor.');
      }
      return item;
    });
    if (d.id) {
      linha.id = buscar(banco, 'planos', d.id).id;
      banco.atualizar('planos', linha);
    } else {
      linha.id = novoId('m');
      banco.inserir('planos', [linha]);
    }
  },

  salvarAporte: function (banco, d) {
    buscar(banco, 'planos', d.planoId);
    exigirPessoas(banco, [d.pessoaId]);
    exigir(mesValido(d.mes), 'Mês inválido.');
    exigir(inteiroPositivo(d.valor), 'Informe um valor maior que zero.');
    var linha = { planoId: d.planoId, pessoaId: d.pessoaId, mes: d.mes, valor: d.valor, observacao: texto(d.observacao, 200) };
    if (d.id) {
      linha.id = buscar(banco, 'aportes', d.id).id;
      banco.atualizar('aportes', linha);
    } else {
      linha.id = novoId('a');
      banco.inserir('aportes', [linha]);
    }
  },

  excluir: function (banco, d) {
    var permitidas = ['pessoas', 'rendas', 'pagamentos', 'planos', 'aportes'];
    exigir(permitidas.indexOf(d.colecao) >= 0, 'Operação inválida.');
    buscar(banco, d.colecao, d.id);
    if (d.colecao === 'pessoas') {
      var usada = banco.listar('despesas').some(function (x) {
        return x.pessoaId === d.id || x.pagadorId === d.id || x.participantes.indexOf(d.id) >= 0;
      }) || banco.listar('planos').some(function (x) { return x.participantes.indexOf(d.id) >= 0; }) ||
        banco.listar('pagamentos').concat(banco.listar('aportes')).some(function (x) { return x.pessoaId === d.id; });
      exigir(!usada, 'Essa pessoa tem lançamentos. Desative em vez de excluir, para manter o histórico.');
      banco.remover('rendas', banco.listar('rendas').filter(function (r) { return r.pessoaId === d.id; }).map(function (r) { return r.id; }));
    }
    if (d.colecao === 'planos') {
      banco.remover('aportes', banco.listar('aportes').filter(function (a) { return a.planoId === d.id; }).map(function (a) { return a.id; }));
    }
    banco.remover(d.colecao, [d.id]);
  }
};

/* banco: { listar(colecao), inserir(colecao, linhas), atualizar(colecao, linha), remover(colecao, ids) } */
function executarAcao(banco, acao, dados) {
  if (acao !== 'carregar') {
    exigir(Object.prototype.hasOwnProperty.call(ACOES, acao), 'Ação desconhecida.');
    ACOES[acao](banco, dados || {});
  }
  var tudo = {};
  Object.keys(ESQUEMA).forEach(function (c) { tudo[c] = banco.listar(c); });
  return tudo;
}

if (typeof module !== 'undefined') {
  module.exports = { ESQUEMA: ESQUEMA, codificar: codificar, decodificar: decodificar, executarAcao: executarAcao };
}
