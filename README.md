# Webhook WhatsApp - Mensagem de Boas-vindas Automática

Este é um servidor simples que responde automaticamente quando um cliente
manda a primeira mensagem (ou depois de 24h sem contato) no WhatsApp.

## Como usar

### 1. Suba este código no GitHub
Depois de criar o repositório, envie estes 3 arquivos para ele
(`index.js`, `package.json`, `README.md`).

### 2. Crie conta no Render (grátis)
Acesse https://render.com e crie uma conta (pode usar login do GitHub).

### 3. Crie um "Web Service"
- Clique em **New +** → **Web Service**
- Conecte seu repositório do GitHub (`whatsapp-webhook`)
- Configurações:
  - **Name:** whatsapp-webhook (ou o que preferir)
  - **Region:** qualquer uma
  - **Branch:** main
  - **Runtime:** Node
  - **Build Command:** `npm install`
  - **Start Command:** `npm start`
  - **Instance Type:** Free

### 4. Configure as variáveis de ambiente no Render
Na aba **Environment** do seu Web Service, adicione:

| Nome | Valor |
|---|---|
| `VERIFY_TOKEN` | invente uma senha, ex: `minhasenha123` |
| `WHATSAPP_TOKEN` | o token de acesso da API (pegue no WhatsApp Manager → Configurações da API) |
| `PHONE_NUMBER_ID` | o ID do número (pegue no WhatsApp Manager → Números de telefone) |

### 5. Pegue a URL gerada pelo Render
Algo como: `https://whatsapp-webhook-xxxx.onrender.com`

### 6. Configure o webhook no WhatsApp Manager
No WhatsApp Manager, vá em **Configuração da API** (ou "Webhooks"):
- **Callback URL:** `https://whatsapp-webhook-xxxx.onrender.com/webhook`
- **Verify Token:** o mesmo valor que você colocou em `VERIFY_TOKEN` no passo 4
- Clique em **Verificar e salvar**
- Marque para "assinar" (subscribe) o campo **messages**

### Pronto!
Agora, sempre que um cliente mandar a primeira mensagem (ou voltar depois de
24h sem contato), ele recebe a mensagem de boas-vindas automaticamente.

## Observações importantes

- O plano **Free** do Render "dorme" depois de um tempo sem uso e demora
  uns 30-50 segundos para "acordar" na primeira mensagem do dia. Isso é
  normal e não afeta o funcionamento, só pode atrasar a primeira resposta.
- O controle de "quem já recebeu a mensagem" fica na memória do servidor.
  Se o servidor reiniciar (o que acontece de vez em quando no plano free),
  esse controle é zerado e a saudação pode ser enviada de novo para alguém
  que já tinha recebido. Não é um problema grave, mas é uma limitação do
  plano gratuito.
- Para alterar o texto da mensagem, edite a constante `MENSAGEM_BOAS_VINDAS`
  no arquivo `index.js`.
