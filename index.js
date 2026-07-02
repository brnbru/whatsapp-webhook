// Webhook do WhatsApp - Resposta automática de boas-vindas
// LojaSatisfyer / DesejoChic

const express = require('express');
const app = express();
app.use(express.json());

// ==========================================
// CONFIGURAÇÕES - PREENCHA COM SEUS DADOS
// ==========================================
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'meu_token_secreto_123';
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN; // Token de acesso da API (Meta)
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID; // ID do número no WhatsApp Manager

// Mensagem de boas-vindas
const MENSAGEM_BOAS_VINDAS = `Olá! 😊 Obrigada por entrar em contato com a LojaSatisfyer.

Nosso WhatsApp é destinado a dúvidas sobre produtos e atendimento.

Pós-venda (trocas, devoluções ou problemas com pedido): esses assuntos são atendidos apenas por e-mail, para um retorno mais completo.
sac@lojasatisfyer.com

Atendimento: segunda à sexta, das 10h às 17h.
Tempo médio de resposta: 1h a 4h.

Se preferir, você também pode descrever sua solicitação pelo formulário de suporte:
https://www.lojasatisfyer.com/suporte-ao-cliente/`;

// Quantas horas sem contato para considerar "nova conversa" e reenviar a saudação
const HORAS_PARA_RESETAR = 24;

// ==========================================
// "Banco de dados" simples em memória
// (guarda quando cada número mandou a última mensagem)
// ATENÇÃO: isso reseta se o servidor reiniciar.
// Para um controle mais robusto no futuro, trocar por um banco real.
// ==========================================
const ultimoContato = {};

// ==========================================
// Rota de verificação do webhook (a Meta chama isso 1x, ao configurar)
// ==========================================
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('Webhook verificado com sucesso!');
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// ==========================================
// Rota que recebe as mensagens de verdade
// ==========================================
app.post('/webhook', async (req, res) => {
  // Responde rápido para a Meta não re-enviar o evento
  res.sendStatus(200);

  try {
    const entry = req.body.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;
    const mensagem = value?.messages?.[0];

    if (!mensagem) return; // não é uma mensagem de texto recebida (pode ser status, etc.)

    const numeroCliente = mensagem.from; // número de quem mandou
    const agora = Date.now();
    const ultima = ultimoContato[numeroCliente];

    const horasDesdeUltimoContato = ultima
      ? (agora - ultima) / (1000 * 60 * 60)
      : Infinity;

    // Atualiza o registro do último contato
    ultimoContato[numeroCliente] = agora;

    // Só manda a saudação se for primeira vez OU passou do tempo definido
    if (horasDesdeUltimoContato >= HORAS_PARA_RESETAR) {
      await enviarMensagem(numeroCliente, MENSAGEM_BOAS_VINDAS);
    }
  } catch (erro) {
    console.error('Erro ao processar mensagem:', erro);
  }
});

// ==========================================
// Função que chama a API da Meta para enviar mensagem
// ==========================================
async function enviarMensagem(para, texto) {
  const url = `https://graph.facebook.com/v20.0/${PHONE_NUMBER_ID}/messages`;

  const resposta = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: para,
      type: 'text',
      text: { body: texto },
    }),
  });

  const dados = await resposta.json();
  if (!resposta.ok) {
    console.error('Erro ao enviar mensagem:', dados);
  } else {
    console.log('Mensagem enviada para', para);
  }
}

// Rota simples para checar se o servidor está de pé
app.get('/', (req, res) => {
  res.send('Webhook do WhatsApp rodando ✅');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});
