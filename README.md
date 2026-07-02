# Webhook WhatsApp - Mensagem de Boas-vindas Automática + Inbox com Postgres

Servidor que responde automaticamente quando um cliente manda a primeira
mensagem (ou depois de 24h sem contato) no WhatsApp, e guarda todas as
conversas em um banco de dados Postgres — então elas **não somem** quando o
servidor reinicia.

## Passo 1 — Criar o banco de dados (grátis, no Neon)

1. Acesse https://neon.tech e crie uma conta grátis (pode usar login do GitHub)
2. Crie um novo projeto (qualquer nome, ex: `whatsapp-desejochic`)
3. Na tela do projeto, copie a **Connection string** — algo como:
   `postgresql://usuario:senha@ep-xxxx-pooler.sa-east-1.aws.neon.tech/neondb?sslmode=require`
4. Guarde esse texto, você vai usar no passo 3

> Por que Neon e não o Postgres do próprio Render? O Postgres free do Render
> expira depois de 90 dias. O do Neon é grátis permanentemente (dentro dos
> limites do plano free, que são bem generosos para esse uso).

## Passo 2 — Subir os arquivos no GitHub

Substitua os 3 arquivos do seu repositório (`index.js`, `package.json`,
`README.md`) pelos novos.

## Passo 3 — Configurar variáveis de ambiente no Render

Na aba **Environment** do seu Web Service no Render, confirme/adicione:

| Nome | Valor |
|---|---|
| `VERIFY_TOKEN` | (já configurado) |
| `WHATSAPP_TOKEN` | (já configurado) |
| `PHONE_NUMBER_ID` | (já configurado) |
| `ADMIN_PASSWORD` | (já configurado) |
| `DATABASE_URL` | **nova** — cole aqui a connection string do Neon (passo 1) |

Depois de salvar, o Render vai fazer o redeploy automaticamente.

## Passo 4 — Testar

Acesse `https://SEU-APP.onrender.com/inbox`, entre com a senha e confirme que
a lista de conversas aparece (vai estar vazia até chegar uma mensagem nova).
Manda uma mensagem de teste pro seu número de WhatsApp Business e veja se ela
aparece na inbox. Reinicie o serviço no Render (Manual Deploy → Deploy) e
confira que a conversa **continua lá**.

## O que mudou em relação à versão anterior

- As conversas e o controle de "quem já recebeu a saudação" agora ficam
  salvos no Postgres, não mais em memória. Isso resolve o problema de tudo
  sumir quando o Render reinicia o servidor (o que acontece de vez em quando
  no plano free).
- Isso também corrige, de brinde, o probleminha que estava anotado no README
  antigo: antes, se o servidor reiniciasse, o controle de "quem já recebeu a
  mensagem de boas-vindas" zerava e a saudação podia ser enviada de novo pra
  quem já tinha recebido. Agora isso fica salvo também.

## Observações importantes (continuam valendo)

- O plano **Free** do Render "dorme" depois de um tempo sem uso e demora
  uns 30-50 segundos para "acordar" na primeira mensagem do dia. Isso é
  normal e não afeta o funcionamento, só pode atrasar a primeira resposta.
- Para alterar o texto da mensagem, edite a constante `MENSAGEM_BOAS_VINDAS`
  no arquivo `index.js`.
- O plano free do Neon pode "pausar" o banco depois de um tempo sem uso,
  mas ele acorda sozinho na próxima consulta (parecido com o Render), sem
  perder nenhum dado.
