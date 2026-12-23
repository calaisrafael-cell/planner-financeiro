# MyFinance

Gestão de gastos individuais e conjuntos, com divisão proporcional ao ganho líquido,
controle do que já foi pago, resumo por pessoa em PDF ou imagem, previsão e planos.

Publicado, roda no Google Apps Script e usa uma planilha Google como banco de dados.
No computador, roda com Node.js (22.13 ou mais novo) e um arquivo SQLite.

## Rodar no computador

    npm run demo    dados fictícios, para conhecer as telas
    npm start       banco vazio, em dados/planner.db
    npm test        testes das regras de cálculo

Depois abra http://localhost:3000

Os dados lançados no computador não vão para a planilha do Google.

## App web instalável (GitHub Pages e Supabase)

1. No Supabase, rode `supabase/esquema.sql` no SQL Editor.
2. Em Authentication, crie os usuários, desative novos cadastros e libere o acesso:

       insert into public.autorizados (user_id) select id from auth.users on conflict do nothing;

Em Pessoas, "Baixar cópia dos dados" gera um SQL com o que aquele login enxerga; para restaurar o que
   foi apagado, rode o arquivo no SQL Editor (ele não desfaz edições). Cada pessoa precisa baixar a sua.

   Convites: em Authentication, URL Configuration, use o endereço do app como Site URL. O link do convite
   abre a tela de criar senha. Depois de convidar, rode de novo a linha de liberação acima.

   No primeiro acesso, cada login escolhe se é Rafael ou Karol. Gastos e planos individuais só aparecem
   para o dono (travado no banco). Ganhos e gastos em conjunto aparecem para os dois. Quem administra
   o projeto no Supabase continua vendo todas as tabelas pelo painel. A versão do Apps Script não
   faz essa separação. Ao mudar o `esquema.sql`, rode o arquivo de novo.

3. Preencha `web/config.json` com o Project URL e a chave publishable (ou anon).
   Nunca use a chave secret ou service_role.
4. Rode `npm run web` para gerar a pasta `docs` e envie o código ao GitHub.
5. No repositório, em Settings, Pages, publique a branch principal, pasta `/docs`.
6. No iPhone, abra o endereço no Safari, Compartilhar, Adicionar à Tela de Início.

Para levar os lançamentos deste computador: `npm run exportar-sql` e rode `dados/importar.sql`
no SQL Editor. Depois de mudar o código, rode `npm run web` de novo antes de enviar.

## Publicar no Google Apps Script (alternativa)

1. Em https://script.google.com crie um projeto novo.
2. Em Configurações do projeto, marque "Mostrar o arquivo de manifesto appsscript.json".
3. No editor, recrie os arquivos da pasta `src` com os mesmos nomes e cole o conteúdo:
   - Script: `Codigo` e `Regras`
   - HTML: `Index`, `Estilos`, `Seletores`, `Calculos`, `Exportar` e `App`
   - Manifesto: `appsscript.json`
4. Selecione a função `configurar` e clique em Executar. Autorize o acesso.
   Ela cria a planilha "Planner financeiro - banco de dados".
5. Compartilhe essa planilha, como editor, com quem também vai usar o app.
6. Clique em Implantar, Nova implantação, App da Web. Executar como "Usuário que acessa o app"
   e acesso para "Qualquer pessoa com Conta do Google".
7. Envie o endereço gerado. No celular, use "Adicionar à tela inicial".

Quem não tiver acesso à planilha não consegue ver os dados. Na primeira vez, o Google avisa que
o app não foi verificado, pois é um projeto pessoal.

Ao mudar o código, edite a implantação existente e escolha "Nova versão", para manter o endereço.

## Como os cálculos funcionam

- Ganho líquido: vale a partir do mês informado, até ser informado outro.
- Gasto conjunto: proporcional aos ganhos do mês do gasto, ou com valores definidos por você.
- Mês sem ganho informado usa o último anterior; se só houver um posterior, usa esse.
- Acerto depois: a parte de quem pagou fica quitada e os demais devem a parte deles.
- Planos: o que falta é dividido pelos meses até o mês anterior à meta.

## Estrutura

    src/     código publicado no Apps Script
    local/   servidor para rodar no computador
    test/    testes
    dados/   banco local (não vai para o GitHub)
