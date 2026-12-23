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

  function nomes() {
    try { return JSON.parse(localStorage.getItem('planner-nomes')) || {}; } catch (e) { return {}; }
  }
  function emailDe(texto) {
    var t = String(texto).trim();
    return t.indexOf('@') >= 0 ? t : nomes()[t.toLowerCase()] || '';
  }
  var PRIMEIRA_VEZ = 'Na primeira vez neste aparelho, entre com o seu e-mail.';

  /* A escolha feita ao criar a senha fica guardada no usuário e vale em qualquer aparelho. */
  function aplicarEscolha(tk, identidadeAtual, tabelas) {
    if (!identidadeAtual.escolher) return Promise.resolve(identidadeAtual);
    return pedir('/auth/v1/user', {}, tk).then(function (usuario) {
      var nome = usuario && usuario.user_metadata && usuario.user_metadata.pessoa;
      if (!nome) return identidadeAtual;
      var mesmo = function (x) { return x.nome.toLowerCase() === String(nome).toLowerCase(); };
      var existente = tabelas.pessoas.filter(mesmo)[0];
      var obter = Promise.resolve(existente);
      /* "Outra pessoa": cadastra o nome digitado antes de ligar ao login. */
      if (!existente) {
        var banco = bancoComRegistro(JSON.parse(JSON.stringify(tabelas)));
        executarAcao(banco, 'salvarPessoa', { nome: nome });
        obter = rpc('aplicar', { operacoes: banco.operacoes }, tk).then(function () { return banco.listar('pessoas').filter(mesmo)[0]; });
      }
      return obter.then(function (p) {
        return rpc('escolher_pessoa', { p: p.id }, tk).then(function () {
          return { eu: p.id, vinculadas: identidadeAtual.vinculadas.concat(p.id), escolher: false };
        });
      });
    }).catch(function () { return identidadeAtual; });
  }

  function api(acao, dados) {
    return token().then(function (tk) {
      return Promise.all([carregarTudo(tk), identidade(tk)]).then(function (lido) {
        return aplicarEscolha(tk, lido[1], lido[0]).then(function (quem) {
          /* a trava de gastos individuais só mostra os da pessoa depois da escolha */
          return quem === lido[1] ? [lido[0], quem] : carregarTudo(tk).then(function (t) { return [t, quem]; });
        });
      }).then(function (lido) {
        var banco = bancoComRegistro(lido[0]);
        var resultado = executarAcao(banco, acao, dados);
        var minha = (resultado.pessoas || []).filter(function (p) { return p.id === lido[1].eu; })[0];
        var email = ler_('planner-email');
        if (minha && email) {
          var mapa = nomes();
          mapa[minha.nome.toLowerCase()] = email;
          por_('planner-nomes', JSON.stringify(mapa));
        }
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
      '<label class="campo">Usuário ou e-mail<input type="text" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>' +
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
      var informado = emailDe(form.email.value);
      if (!informado) { erro.textContent = PRIMEIRA_VEZ; return; }
      botao.disabled = true;
      pedir('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: informado, password: form.senha.value }) })
        .then(function (r) {
          receber(r);
          var email = informado;
          if ((ler_('planner-email') || '').toLowerCase() !== email.toLowerCase()) por_('planner-bio', null);
          por_('planner-email', email);
          por_('planner-ultimo', String(Date.now()));
          abertura();
          caixa.remove();
          if (aoEntrar) aoEntrar();
          setTimeout(oferecerBiometria, 2300);
        })
        .catch(function (x) {
          erro.textContent = x.status === 400 ? 'Usuário ou senha incorretos.' : x.message;
          botao.disabled = false;
        });
    };
  }

  /* Bloqueio por falta de uso. Ele protege a tela do aparelho; os dados continuam protegidos pelo login. */
  var LIMITE = 5 * 60 * 1000;
  var aoLiberar = null;

  function ler_(chave) { try { return localStorage.getItem(chave); } catch (e) { return null; } }
  function por_(chave, valor) {
    try { if (valor === null) localStorage.removeItem(chave); else localStorage.setItem(chave, valor); } catch (e) { return; }
  }
  function usar() { if (sessao && !document.getElementById('bloqueio') && !expirou()) por_('planner-ultimo', String(Date.now())); }
  function expirou() { return Date.now() - Number(ler_('planner-ultimo') || 0) > LIMITE; }

  function aleatorio(n) { return crypto.getRandomValues(new Uint8Array(n)); }
  function paraTexto(bytes) { return btoa(String.fromCharCode.apply(null, new Uint8Array(bytes))); }
  function paraBytes(texto) { return Uint8Array.from(atob(texto), function (c) { return c.charCodeAt(0); }); }
  var temBiometria = !!(window.PublicKeyCredential && navigator.credentials);

  /* A chave fica no próprio aparelho: o Face ID só confirma que é o dono. */
  function ativarBiometria() {
    var email = ler_('planner-email') || 'MyFinance';
    return navigator.credentials.create({ publicKey: {
      challenge: aleatorio(32),
      rp: { name: 'MyFinance' },
      user: { id: aleatorio(16), name: email, displayName: email },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000
    } }).then(function (c) { por_('planner-bio', paraTexto(c.rawId)); });
  }

  function pedirBiometria() {
    return navigator.credentials.get({ publicKey: {
      challenge: aleatorio(32),
      allowCredentials: [{ type: 'public-key', id: paraBytes(ler_('planner-bio')), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000
    } });
  }

  var CAMINHO = 'Toque no ícone de pessoas, no topo da tela (no computador, "Pessoas" no menu lateral), e depois em "Ativar Face ID neste aparelho", no fim da página.';

  /* Pergunta uma única vez por conta neste aparelho, logo depois de entrar com a senha. */
  function oferecerBiometria() {
    var email = (ler_('planner-email') || '').toLowerCase();
    if (!temBiometria || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return;
    if (ler_('planner-bio') || ler_('planner-bio-perguntado') === email) return;
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(function (tem) {
      if (!tem || !sessao || document.getElementById('convite')) return;
      por_('planner-bio-perguntado', email);
      var tela = document.createElement('div');
      tela.id = 'convite';
      var mostrar = function (titulo, texto, botoes) {
        tela.innerHTML = '<div class="carta" role="dialog" aria-modal="true"><h1>' + titulo + '</h1><p>' + texto + '</p><p class="erro" role="alert"></p>' + botoes + '</div>';
      };
      var comoAtivar = function (titulo) {
        mostrar(titulo, CAMINHO, '<button type="button" class="btn forte" data-ok>Entendi</button>');
        tela.querySelector('[data-ok]').onclick = function () { tela.remove(); };
      };
      mostrar('Ativar Face ID neste aparelho?', 'Depois de 5 minutos sem uso, você poderá entrar sem digitar a senha.',
        '<button type="button" class="btn forte" data-sim>Ativar</button><button type="button" class="btn" data-nao>Agora não</button>');
      tela.querySelector('[data-sim]').onclick = function () {
        ativarBiometria().then(function () {
          mostrar('Face ID ativado', 'Para desativar, use a mesma tela de pessoas.', '<button type="button" class="btn forte" data-ok>Continuar</button>');
          tela.querySelector('[data-ok]').onclick = function () { tela.remove(); };
        }, function () { comoAtivar('O Face ID não foi ativado'); });
      };
      tela.querySelector('[data-nao]').onclick = function () { comoAtivar('Para ativar depois'); };
      document.body.appendChild(tela);
    });
  }

  function liberar() {
    var tela = document.getElementById('bloqueio');
    if (!tela) return;
    tela.remove();
    Array.prototype.forEach.call(document.body.children, function (x) { x.inert = false; });
    por_('planner-ultimo', String(Date.now()));
    var depois = aoLiberar;
    aoLiberar = null;
    if (depois) depois();
  }

  function bloquear(depois) {
    if (document.getElementById('bloqueio')) return;
    aoLiberar = depois || null;
    var bio = temBiometria && ler_('planner-bio');
    var tela = document.createElement('div');
    tela.id = 'bloqueio';
    tela.innerHTML = '<form class="carta"><img src="icone-192.png" alt="" width="72" height="72"><h1>Bloqueado</h1>' +
      (bio ? '<button type="button" class="btn forte" data-bio>Entrar com Face ID</button>' : '') +
      '<label class="campo">Usuário ou e-mail<input type="text" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>' +
      '<label class="campo">Senha<input type="password" name="senha" autocomplete="current-password" required></label>' +
      '<p class="erro" role="alert"></p><button type="submit" class="btn' + (bio ? '' : ' forte') + '">Entrar com senha</button>' +
      '<button type="button" class="btn" data-sair>Sair da conta</button></form>';
    Array.prototype.forEach.call(document.body.children, function (x) { x.inert = true; });
    document.body.appendChild(tela);
    var form = tela.querySelector('form'), erro = tela.querySelector('.erro'), botao = form.querySelector('[type=submit]');
    var anterior = ler_('planner-email');
    form.email.value = anterior || '';
    if (bio) form.querySelector('[data-bio]').onclick = function () {
      erro.textContent = '';
      pedirBiometria().then(liberar, function () { erro.textContent = 'Não foi possível confirmar. Tente de novo ou use a senha.'; });
    };
    form.querySelector('[data-sair]').onclick = function () { window.Transporte.sair(); };
    form.onsubmit = function (e) {
      e.preventDefault();
      erro.textContent = '';
      var email = emailDe(form.email.value);
      if (!email) { erro.textContent = PRIMEIRA_VEZ; return; }
      botao.disabled = true;
      pedir('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: email, password: form.senha.value }) })
        .then(function (r) {
          receber(r);
          var outraConta = anterior && anterior.toLowerCase() !== email.toLowerCase();
          por_('planner-email', email);
          if (!outraConta) { liberar(); return oferecerBiometria(); }
          por_('planner-bio', null);
          por_('planner-ultimo', String(Date.now()));
          location.reload();
        })
        .catch(function (x) {
          erro.textContent = x.status === 400 ? 'Usuário ou senha incorretos.' : x.message;
          botao.disabled = false;
        });
    };
  }

  function conferir() {
    if (sessao && !document.getElementById('login') && expirou()) bloquear();
  }

  /* Cópia em SQL: colada no SQL Editor, devolve o que foi apagado sem mexer no que ainda existe. */
  function textoDaCopia(dados) {
    var aspas = function (v) { return "'" + String(v).replace(/'/g, "''") + "'"; };
    var linhas = ['-- Cópia dos dados do MyFinance. Para restaurar, cole no SQL Editor do Supabase e clique em Run.', 'begin;'];
    Object.keys(ESQUEMA).forEach(function (colecao) {
      var campos = Object.keys(ESQUEMA[colecao]);
      (dados[colecao] || []).forEach(function (item) {
        var linha = codificar(colecao, item);
        linhas.push('insert into public.' + colecao + ' (' + campos.map(function (c) { return '"' + c + '"'; }).join(', ') + ') values (' +
          campos.map(function (c) { return aspas(linha[c]); }).join(', ') + ') on conflict (id) do nothing;');
      });
    });
    return linhas.concat('commit;').join('\n') + '\n';
  }

  /* No celular abre o menu de compartilhar (Arquivos, e-mail); no computador baixa. */
  function baixarCopia(dados) {
    var hoje = new Date();
    var nome = 'myfinance-copia-' + hoje.getFullYear() + '-' + ('0' + (hoje.getMonth() + 1)).slice(-2) + '-' + ('0' + hoje.getDate()).slice(-2) + '.sql';
    var arquivo = new File([textoDaCopia(dados)], nome, { type: 'text/plain' });
    if (navigator.canShare && /iPhone|iPad|Android/i.test(navigator.userAgent) && navigator.canShare({ files: [arquivo] })) {
      return navigator.share({ files: [arquivo] }).then(function () { return true; }, function (e) {
        if (e.name === 'AbortError') return false;
        throw e;
      });
    }
    var link = document.createElement('a');
    link.href = URL.createObjectURL(arquivo);
    link.download = nome;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 10000);
    return Promise.resolve(true);
  }

  /* O link do convite (ou de redefinição) chega com o acesso depois do # do endereço. */
  function lerLink() {
    var p = new URLSearchParams(location.hash.slice(1));
    var link = null;
    if (p.get('access_token') && /^(invite|recovery)$/.test(p.get('type'))) {
      link = { access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_in: Number(p.get('expires_in')) || 3600 };
    } else if (p.get('error_description')) {
      link = { erro: 'Este link não vale mais. Peça um novo convite.' };
    }
    if (link) history.replaceState(null, '', location.pathname + location.search);
    return link;
  }

  function telaSenha(link) {
    var caixa = document.createElement('div');
    caixa.id = 'login';
    caixa.innerHTML = '<form class="carta"><img src="icone-192.png" alt="" width="72" height="72"><h1>Criar senha</h1>' +
      '<label class="campo">Nova senha<input type="password" name="senha" autocomplete="new-password" minlength="8" required></label>' +
      '<label class="campo">Repita a senha<input type="password" name="repetir" autocomplete="new-password" minlength="8" required></label>' +
      '<div data-quem></div><p class="erro" role="alert"></p><button type="submit" class="btn forte">Salvar e entrar</button></form>';
    document.body.appendChild(caixa);
    var form = caixa.querySelector('form'), erro = caixa.querySelector('.erro'), botao = caixa.querySelector('button[type=submit]');
    var quem = caixa.querySelector('[data-quem]');
    quem.innerHTML = '<div class="campo"><b>Quem é você?</b>' + Seletores.lista('pessoa', '', [{ v: 'Rafael', r: 'Rafael' }, { v: 'Karol', r: 'Karol' }, { v: 'outra', r: 'Outra pessoa' }]) + '</div>' +
      '<label class="campo" data-novo hidden>Seu nome<input type="text" name="novonome" maxlength="30" autocomplete="given-name"></label>';
    quem.addEventListener('change', function (e) {
      if (e.target.name === 'pessoa') quem.querySelector('[data-novo]').hidden = e.target.value !== 'outra';
    });
    /* Na redefinição de senha a pessoa já está escolhida. */
    rpc('eu', {}, link.access_token).then(function (eu) { if (eu) quem.innerHTML = ''; }, function () { return null; });

    form.onsubmit = function (e) {
      e.preventDefault();
      erro.textContent = '';
      if (form.senha.value !== form.repetir.value) { erro.textContent = 'As duas senhas estão diferentes.'; return; }
      var campo = quem.querySelector('input[name=pessoa]'), escolhida = campo ? campo.value : '';
      if (campo && !escolhida) { erro.textContent = 'Escolha quem é você.'; return; }
      if (escolhida === 'outra') {
        escolhida = quem.querySelector('[name=novonome]').value.trim();
        if (!escolhida) { erro.textContent = 'Digite o seu nome.'; return; }
      }
      botao.disabled = true;
      pedir('/auth/v1/user', { method: 'PUT', body: JSON.stringify(escolhida ? { password: form.senha.value, data: { pessoa: escolhida } } : { password: form.senha.value }) }, link.access_token)
        .then(function (usuario) {
          receber(link);
          por_('planner-bio', null);
          por_('planner-email', usuario.email);
          por_('planner-ultimo', String(Date.now()));
          abertura();
          caixa.remove();
          if (aoEntrar) aoEntrar();
          setTimeout(oferecerBiometria, 2300);
        })
        .catch(function (x) {
          erro.textContent = x.status === 401 || x.status === 403 ? 'Este link não vale mais. Peça um novo convite.' :
            x.status === 422 ? 'Senha não aceita. Use uma mais longa, com letras e números.' : x.message;
          botao.disabled = false;
        });
    };
  }

  window.Transporte = {
    baixarCopia: baixarCopia,
    temBiometria: temBiometria,
    biometriaAtiva: function () { return !!ler_('planner-bio'); },
    alternarBiometria: function () {
      if (ler_('planner-bio')) { por_('planner-bio', null); return Promise.resolve(false); }
      return ativarBiometria().then(function () { return true; });
    },
    api: api,
    escolher: function (id) {
      return token().then(function (tk) { return rpc('escolher_pessoa', { p: id }, tk); });
    },
    iniciar: function (carregar) {
      aoEntrar = carregar;
      var entrar = function () { abertura(); carregar(); };
      var link = cfg.url && lerLink();
      if (link && link.access_token) telaSenha(link);
      else if (link) { telaLogin(); document.querySelector('#login .erro').textContent = link.erro; }
      else if (!sessao || !cfg.url) telaLogin();
      else if (expirou()) bloquear(entrar);
      else entrar();
      ['pointerdown', 'keydown'].forEach(function (t) { document.addEventListener(t, function () { conferir(); usar(); }, true); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) conferir(); });
      setInterval(conferir, 15000);
    },
    sair: function () {
      var antigo = sessao && sessao.token;
      guardar(null);
      ['planner-bio', 'planner-email', 'planner-ultimo'].forEach(function (k) { por_(k, null); });
      var recarregar = function () { location.reload(); };
      if (antigo) pedir('/auth/v1/logout?scope=local', { method: 'POST' }, antigo).then(recarregar, recarregar);
      else recarregar();
    }
  };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { return null; });
})();
