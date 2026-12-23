/* Versão web: login e dados no Supabase. As regras de validação continuam em src/Regras.js. */
(function () {
  var cfg = window.CONFIG || {};
  var CHAVE_SESSAO = 'planner-sessao';
  var TAMANHO_PAGINA = 1000;
  var sessao = null;
  try { sessao = JSON.parse(localStorage.getItem(CHAVE_SESSAO)); } catch (e) { sessao = null; }

  function guardar(nova) {
    sessao = nova;
    try {
      if (nova) localStorage.setItem(CHAVE_SESSAO, JSON.stringify(nova));
      else localStorage.removeItem(CHAVE_SESSAO);
    } catch (e) { return; }
  }

  function pedir(caminho, opcoes, token) {
    var cabecalhos = { apikey: cfg.chave, 'Content-Type': 'application/json' };
    if (token) cabecalhos.Authorization = 'Bearer ' + token;
    return fetch(cfg.url + caminho, { method: opcoes.method || 'GET', headers: cabecalhos, body: opcoes.body })
      .then(function (r) {
        return r.text().then(function (t) {
          var corpo = null;
          try { corpo = t ? JSON.parse(t) : null; } catch (e) { corpo = null; }
          if (r.ok) return corpo;
          var mensagem = (corpo && (corpo.message || corpo.error_description || corpo.msg)) || 'Falha na comunicação com o banco (' + r.status + ').';
          if (/row-level security/i.test(mensagem)) mensagem = 'Você não tem permissão para gravar isso.';
          var erro = new Error(mensagem);
          erro.status = r.status;
          throw erro;
        });
      }, function () { throw new Error('Sem conexão. Verifique a internet e tente de novo.'); });
  }

  function receber(r) {
    guardar({ token: r.access_token, renovar: r.refresh_token, vence: Date.now() + (r.expires_in - 60) * 1000 });
    return sessao.token;
  }

  function token() {
    if (!sessao) return Promise.reject(new Error('Entre com seu e-mail e senha.'));
    if (Date.now() < sessao.vence) return Promise.resolve(sessao.token);
    return pedir('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: sessao.renovar }) })
      .then(receber, function (erro) {
        if (erro.status >= 400 && erro.status < 500) { guardar(null); telaLogin(); }
        throw erro;
      });
  }

  function ler(colecao, tk, inicio, acumulado) {
    return pedir('/rest/v1/' + colecao + '?select=*&order=ordem&limit=' + TAMANHO_PAGINA + '&offset=' + inicio, {}, tk)
      .then(function (linhas) {
        var tudo = acumulado.concat(linhas);
        return linhas.length < TAMANHO_PAGINA ? tudo : ler(colecao, tk, inicio + TAMANHO_PAGINA, tudo);
      });
  }

  function carregarTudo(tk) {
    var colecoes = Object.keys(ESQUEMA);
    return Promise.all(colecoes.map(function (c) { return ler(c, tk, 0, []); })).then(function (listas) {
      var tabelas = {};
      colecoes.forEach(function (c, i) {
        tabelas[c] = listas[i].map(function (l) { return decodificar(c, l); });
      });
      return tabelas;
    });
  }

  /* Banco em memória que anota as alterações, para gravá-las de uma só vez. */
  function bancoComRegistro(tabelas) {
    var operacoes = [];
    var copia = function (x) { return JSON.parse(JSON.stringify(x)); };
    return {
      operacoes: operacoes,
      listar: function (c) { return copia(tabelas[c]); },
      inserir: function (c, linhas) {
        linhas.forEach(function (l) {
          tabelas[c].push(copia(l));
          operacoes.push({ tipo: 'inserir', colecao: c, linha: codificar(c, l) });
        });
      },
      atualizar: function (c, l) {
        tabelas[c] = tabelas[c].map(function (x) { return x.id === l.id ? copia(l) : x; });
        operacoes.push({ tipo: 'atualizar', colecao: c, linha: codificar(c, l) });
      },
      remover: function (c, ids) {
        tabelas[c] = tabelas[c].filter(function (x) { return ids.indexOf(x.id) < 0; });
        ids.forEach(function (id) { operacoes.push({ tipo: 'remover', colecao: c, id: id }); });
      }
    };
  }

  function rpc(nome, corpo, tk) {
    return pedir('/rest/v1/rpc/' + nome, { method: 'POST', body: JSON.stringify(corpo || {}) }, tk);
  }

  /* Banco ainda sem o SQL novo: segue sem separar por login. */
  function identidade(tk) {
    return Promise.all([rpc('eu', {}, tk), rpc('vinculadas', {}, tk)]).then(function (r) {
      return { eu: r[0] || '', vinculadas: r[1] || [], escolher: !r[0] };
    }, function (erro) {
      if (erro.status === 404) return { eu: '', vinculadas: [], escolher: false };
      throw erro;
    });
  }

  function api(acao, dados) {
    return token().then(function (tk) {
      return Promise.all([carregarTudo(tk), identidade(tk)]).then(function (lido) {
        var banco = bancoComRegistro(lido[0]);
        var resultado = executarAcao(banco, acao, dados);
        var resposta = { dados: resultado, demo: false, eu: lido[1].eu, vinculadas: lido[1].vinculadas, escolher: lido[1].escolher };
        if (!banco.operacoes.length) return resposta;
        return rpc('aplicar', { operacoes: banco.operacoes }, tk).then(function () { return resposta; });
      });
    });
  }

  /* As duas moedas se cruzam enquanto os dados carregam. */
  function abertura() {
    if (document.getElementById('abertura')) return;
    var tela = document.createElement('div');
    tela.id = 'abertura';
    tela.setAttribute('aria-hidden', 'true');
    tela.innerHTML = '<svg viewBox="0 0 112 112"><g class="moeda-a"><circle cx="42" cy="56" r="27" fill="#fff"/></g>' +
      '<g class="moeda-b"><circle cx="68" cy="56" r="27" fill="#cbf0d7" stroke="#168a43" stroke-width="5"/>' +
      '<path class="cifrao" d="M76 47C72 43 60 44 60 50C60 57 76 54 76 62C76 68 64 69 59 65M68 39V73" fill="none" stroke="#168a43" stroke-width="5" stroke-linecap="round"/></g></svg>' +
      '<b>MyFinance</b>';
    document.body.appendChild(tela);
    setTimeout(function () { tela.remove(); }, 2200);
  }

  var aoEntrar = null;

  function telaLogin() {
    if (document.getElementById('login')) return;
    var caixa = document.createElement('div');
    caixa.id = 'login';
    caixa.innerHTML = '<form class="carta"><img src="icone-192.png" alt="" width="72" height="72"><h1>MyFinance</h1>' +
      '<label class="campo">E-mail<input type="email" name="email" autocomplete="username" required></label>' +
      '<label class="campo">Senha<input type="password" name="senha" autocomplete="current-password" required></label>' +
      '<p class="erro" role="alert"></p><button type="submit" class="btn forte">Entrar</button></form>';
    document.body.appendChild(caixa);
    var form = caixa.querySelector('form');
    var erro = caixa.querySelector('.erro');
    var botao = caixa.querySelector('button');
    if (!cfg.url || !cfg.chave) {
      erro.textContent = 'O banco de dados ainda não foi configurado.';
      botao.disabled = true;
    }
    form.onsubmit = function (e) {
      e.preventDefault();
      erro.textContent = '';
      botao.disabled = true;
      pedir('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: form.email.value.trim(), password: form.senha.value }) })
        .then(function (r) {
          receber(r);
          abertura();
          caixa.remove();
          if (aoEntrar) aoEntrar();
        })
        .catch(function (x) {
          erro.textContent = x.status === 400 ? 'E-mail ou senha incorretos.' : x.message;
          botao.disabled = false;
        });
    };
  }

  window.Transporte = {
    api: api,
    escolher: function (id) {
      return token().then(function (tk) { return rpc('escolher_pessoa', { p: id }, tk); });
    },
    iniciar: function (carregar) {
      aoEntrar = carregar;
      if (sessao && cfg.url) { abertura(); carregar(); }
      else telaLogin();
    },
    sair: function () {
      var antigo = sessao && sessao.token;
      guardar(null);
      var recarregar = function () { location.reload(); };
      if (antigo) pedir('/auth/v1/logout?scope=local', { method: 'POST' }, antigo).then(recarregar, recarregar);
      else recarregar();
    }
  };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { return null; });
})();
