/* Back-end do Apps Script. O banco de dados é uma planilha Google.
   Rode a função "configurar" uma vez pelo editor antes de publicar. */

var CHAVE_PLANILHA = 'PLANILHA_ID';

function configurar() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(CHAVE_PLANILHA);
  var planilha = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Planner financeiro - banco de dados');
  props.setProperty(CHAVE_PLANILHA, planilha.getId());

  Object.keys(ESQUEMA).forEach(function (colecao) {
    var aba = planilha.getSheetByName(colecao) || planilha.insertSheet(colecao);
    var campos = Object.keys(ESQUEMA[colecao]);
    aba.getRange(1, 1, aba.getMaxRows(), campos.length).setNumberFormat('@');
    aba.getRange(1, 1, 1, campos.length).setValues([campos]).setFontWeight('bold');
    aba.setFrozenRows(1);
  });
  planilha.getSheets().forEach(function (a) {
    if (!ESQUEMA[a.getName()] && a.getLastRow() === 0) planilha.deleteSheet(a);
  });
  Logger.log('Planilha pronta: ' + planilha.getUrl());
}

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Planner financeiro')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function incluir(nome) {
  return HtmlService.createHtmlOutputFromFile(nome).getContent();
}

/* O app roda como o próprio usuário: quem não tem acesso à planilha não abre o banco. */
function abrirPlanilha_() {
  var id = PropertiesService.getScriptProperties().getProperty(CHAVE_PLANILHA);
  if (!id) throw new Error('Banco não configurado. Rode a função "configurar" no editor.');
  try {
    return SpreadsheetApp.openById(id);
  } catch (e) {
    throw new Error('Sua conta não tem acesso à planilha do banco de dados.');
  }
}

function bancoPlanilha_(planilha) {
  var cache = {};
  function aba(colecao) { return planilha.getSheetByName(colecao); }
  function campos(colecao) { return Object.keys(ESQUEMA[colecao]); }
  function proteger(v) { return /^[=+\-@']/.test(v) ? "'" + v : v; }
  function paraLinha(colecao, obj) {
    var cod = codificar(colecao, obj);
    return campos(colecao).map(function (c) { return proteger(cod[c]); });
  }
  function ler(colecao) {
    if (!cache[colecao]) {
      var valores = aba(colecao).getDataRange().getDisplayValues();
      var cabecalho = valores.shift();
      cache[colecao] = valores.map(function (v, i) {
        var obj = {};
        cabecalho.forEach(function (c, j) { obj[c] = v[j]; });
        return { numero: i + 2, dados: decodificar(colecao, obj) };
      }).filter(function (l) { return l.dados.id; });
    }
    return cache[colecao];
  }
  function gravar(colecao, numero, linhas) {
    aba(colecao).getRange(numero, 1, linhas.length, campos(colecao).length)
      .setNumberFormat('@').setValues(linhas);
    delete cache[colecao];
  }
  return {
    listar: function (colecao) {
      return ler(colecao).map(function (l) { return JSON.parse(JSON.stringify(l.dados)); });
    },
    inserir: function (colecao, linhas) {
      var a = aba(colecao);
      var inicio = a.getLastRow() + 1;
      var falta = inicio + linhas.length - 1 - a.getMaxRows();
      if (falta > 0) a.insertRowsAfter(a.getMaxRows(), falta);
      gravar(colecao, inicio, linhas.map(function (l) { return paraLinha(colecao, l); }));
    },
    atualizar: function (colecao, obj) {
      var linha = ler(colecao).filter(function (l) { return l.dados.id === obj.id; })[0];
      gravar(colecao, linha.numero, [paraLinha(colecao, obj)]);
    },
    remover: function (colecao, ids) {
      ler(colecao).filter(function (l) { return ids.indexOf(l.dados.id) >= 0; })
        .map(function (l) { return l.numero; })
        .sort(function (a, b) { return b - a; })
        .forEach(function (n) {
          var a = aba(colecao);
          if (a.getMaxRows() <= 2) a.insertRowsAfter(a.getMaxRows(), 1);
          a.deleteRow(n);
        });
      delete cache[colecao];
    }
  };
}

function api(acao, dados) {
  var trava = LockService.getScriptLock();
  trava.waitLock(20000);
  try {
    var resultado = executarAcao(bancoPlanilha_(abrirPlanilha_()), acao, dados);
    SpreadsheetApp.flush();
    return { dados: resultado, demo: false };
  } finally {
    trava.releaseLock();
  }
}
