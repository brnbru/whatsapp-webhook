// Webhook do WhatsApp - Resposta automática de boas-vindas + Inbox simples
// DesejoChic

const express = require('express');
const app = express();
app.use(express.json());

// ==========================================
// CONFIGURAÇÕES
// ==========================================
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'meu_token_secreto_123';
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN; // Token de acesso da API (Meta)
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID; // ID do número no WhatsApp Manager
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'troque_esta_senha';

// Mensagem de boas-vindas
const MENSAGEM_BOAS_VINDAS = `Olá! 😊 Obrigada por entrar em contato com a DesejoChic.

Nosso WhatsApp é destinado a dúvidas sobre produtos e atendimento.

Pós-venda (trocas, devoluções ou problemas com pedido): esses assuntos são atendidos apenas por e-mail, para um retorno mais completo.
sac@desejochic.com.br

Atendimento: segunda à sexta, das 10h às 17h.
Tempo médio de resposta: 1h a 4h.

Se preferir, você também pode descrever sua solicitação pelo formulário de suporte:
https://www.desejochic.com.br/suporte-ao-cliente/`;

// Quantas horas sem contato para considerar "nova conversa" e reenviar a saudação
const HORAS_PARA_RESETAR = 24;

// ==========================================
// "Banco de dados" simples em memória
// ATENÇÃO: reseta se o servidor reiniciar (plano free do Render reinicia
// de vez em quando). Serve bem para começar, mas conversas antigas podem
// sumir. No futuro dá pra trocar por um banco de dados de verdade.
// ==========================================
const ultimoContato = {};       // numero -> timestamp da última mensagem do cliente
const conversas = {};            // numero -> { nome, mensagens: [{de, texto, hora}] }

function garantirConversa(numero, nome) {
  if (!conversas[numero]) {
    conversas[numero] = { nome: nome || numero, mensagens: [] };
  }
  if (nome) conversas[numero].nome = nome;
  return conversas[numero];
}

// ==========================================
// Verificação do webhook (a Meta chama isso 1x, ao configurar)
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
  res.sendStatus(200); // responde rápido para a Meta não reenviar o evento

  try {
    const entry = req.body.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;
    const mensagem = value?.messages?.[0];

    if (!mensagem) return; // pode ser um evento de status, não uma mensagem nova

    const numeroCliente = mensagem.from;
    const nomeCliente = value?.contacts?.[0]?.profile?.name;
    const textoRecebido = mensagem.text?.body || '[mensagem sem texto: ' + mensagem.type + ']';

    // Guarda a mensagem na conversa, para aparecer na inbox
    const conversa = garantirConversa(numeroCliente, nomeCliente);
    conversa.mensagens.push({
      de: 'cliente',
      texto: textoRecebido,
      hora: Date.now(),
    });

    // Lógica da saudação automática (igual antes)
    const agora = Date.now();
    const ultima = ultimoContato[numeroCliente];
    const horasDesdeUltimoContato = ultima ? (agora - ultima) / (1000 * 60 * 60) : Infinity;
    ultimoContato[numeroCliente] = agora;

    if (horasDesdeUltimoContato >= HORAS_PARA_RESETAR) {
      await enviarMensagem(numeroCliente, MENSAGEM_BOAS_VINDAS);
      conversa.mensagens.push({
        de: 'empresa',
        texto: MENSAGEM_BOAS_VINDAS,
        hora: Date.now(),
      });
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
    throw new Error(JSON.stringify(dados));
  } else {
    console.log('Mensagem enviada para', para);
  }
  return dados;
}

// ==========================================
// Proteção simples por senha para as rotas da inbox
// (a senha vem no cabeçalho x-admin-password)
// ==========================================
function checarSenha(req, res, next) {
  const senha = req.headers['x-admin-password'];
  if (senha !== ADMIN_PASSWORD) {
    return res.status(401).json({ erro: 'Senha incorreta' });
  }
  next();
}

// Lista todas as conversas (resumo)
app.get('/api/conversas', checarSenha, (req, res) => {
  const lista = Object.entries(conversas).map(([numero, dados]) => {
    const ultimaMsg = dados.mensagens[dados.mensagens.length - 1];
    return {
      numero,
      nome: dados.nome,
      ultimaMensagem: ultimaMsg ? ultimaMsg.texto : '',
      ultimaHora: ultimaMsg ? ultimaMsg.hora : 0,
      totalMensagens: dados.mensagens.length,
    };
  }).sort((a, b) => b.ultimaHora - a.ultimaHora);

  res.json(lista);
});

// Mostra o histórico de uma conversa específica
app.get('/api/conversas/:numero', checarSenha, (req, res) => {
  const conversa = conversas[req.params.numero];
  if (!conversa) return res.status(404).json({ erro: 'Conversa não encontrada' });
  res.json(conversa);
});

// Envia uma resposta manual para um número
app.post('/api/enviar', checarSenha, async (req, res) => {
  const { numero, texto } = req.body;
  if (!numero || !texto) {
    return res.status(400).json({ erro: 'Preencha número e texto' });
  }

  try {
    await enviarMensagem(numero, texto);
    const conversa = garantirConversa(numero);
    conversa.mensagens.push({ de: 'empresa', texto, hora: Date.now() });
    res.json({ sucesso: true });
  } catch (erro) {
    res.status(500).json({ erro: 'Falha ao enviar mensagem' });
  }
});

// ==========================================
// Página da Inbox (HTML simples, sem framework)
// ==========================================
app.get('/inbox', (req, res) => {
  res.send(PAGINA_INBOX);
});

const PAGINA_INBOX = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Inbox - DesejoChic</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; background: #f0f2f5; }
  #login { max-width: 320px; margin: 100px auto; background: white; padding: 24px; border-radius: 8px; box-shadow: 0 1px 4px rgba(0,0,0,0.15); }
  #login input { width: 100%; padding: 10px; margin: 8px 0; border: 1px solid #ccc; border-radius: 6px; font-size: 15px; }
  #login button { width: 100%; padding: 10px; background: #25D366; color: white; border: none; border-radius: 6px; font-size: 15px; cursor: pointer; }
  #app { display: none; height: 100vh; }
  .container { display: flex; height: 100vh; }
  .sidebar { width: 320px; background: white; border-right: 1px solid #e0e0e0; overflow-y: auto; }
  .sidebar h2 { padding: 16px; margin: 0; background: #075E54; color: white; font-size: 18px; }
  .conversa-item { padding: 12px 16px; border-bottom: 1px solid #f0f0f0; cursor: pointer; }
  .conversa-item:hover { background: #f5f5f5; }
  .conversa-item.ativa { background: #e9edef; }
  .conversa-item .nome { font-weight: 600; font-size: 14px; }
  .conversa-item .preview { font-size: 13px; color: #667781; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .chat { flex: 1; display: flex; flex-direction: column; background: #efeae2; }
  .chat-header { padding: 14px 16px; background: #075E54; color: white; font-weight: 600; }
  .mensagens { flex: 1; overflow-y: auto; padding: 16px; }
  .msg { max-width: 65%; padding: 8px 12px; border-radius: 8px; margin-bottom: 8px; font-size: 14px; white-space: pre-wrap; word-wrap: break-word; }
  .msg.cliente { background: white; margin-right: auto; }
  .msg.empresa { background: #d9fdd3; margin-left: auto; }
  .msg .hora { font-size: 11px; color: #999; margin-top: 4px; text-align: right; }
  .enviar-area { display: flex; padding: 12px; background: #f0f2f5; gap: 8px; }
  .enviar-area input { flex: 1; padding: 10px; border-radius: 20px; border: 1px solid #ccc; font-size: 14px; }
  .enviar-area button { padding: 10px 20px; background: #25D366; color: white; border: none; border-radius: 20px; cursor: pointer; }
  .vazio { padding: 40px; text-align: center; color: #999; }
  .erro { color: #d32f2f; font-size: 13px; margin-top: 6px; }
</style>
</head>
<body>

<div id="login">
  <h3>Entrar na Inbox</h3>
  <input type="password" id="senhaInput" placeholder="Senha" onkeydown="if(event.key==='Enter') entrar()">
  <button onclick="entrar()">Entrar</button>
  <div class="erro" id="erroLogin"></div>
</div>

<div id="app">
  <div class="container">
    <div class="sidebar">
      <h2>Conversas - DesejoChic</h2>
      <div id="listaConversas"></div>
    </div>
    <div class="chat">
      <div id="chatVazio" class="vazio">Selecione uma conversa à esquerda</div>
      <div id="chatAberto" style="display:none; flex:1; display:flex; flex-direction:column;">
        <div class="chat-header" id="chatNome"></div>
        <div class="mensagens" id="mensagensArea"></div>
        <div class="enviar-area">
          <input type="text" id="textoResposta" placeholder="Digite uma mensagem" onkeydown="if(event.key==='Enter') enviarResposta()">
          <button onclick="enviarResposta()">Enviar</button>
        </div>
      </div>
    </div>
  </div>
</div>

<script>
let senha = '';
let numeroAtivo = null;

function entrar() {
  senha = document.getElementById('senhaInput').value;
  fetch('/api/conversas', { headers: { 'x-admin-password': senha } })
    .then(r => {
      if (!r.ok) throw new Error('Senha incorreta');
      document.getElementById('login').style.display = 'none';
      document.getElementById('app').style.display = 'block';
      carregarConversas();
      setInterval(carregarConversas, 5000); // atualiza a lista a cada 5s
    })
    .catch(() => {
      document.getElementById('erroLogin').textContent = 'Senha incorreta, tente de novo.';
    });
}

function carregarConversas() {
  fetch('/api/conversas', { headers: { 'x-admin-password': senha } })
    .then(r => r.json())
    .then(lista => {
      const container = document.getElementById('listaConversas');
      container.innerHTML = '';
      lista.forEach(c => {
        const div = document.createElement('div');
        div.className = 'conversa-item' + (c.numero === numeroAtivo ? ' ativa' : '');
        div.onclick = () => abrirConversa(c.numero, c.nome);
        div.innerHTML = '<div class="nome">' + escapeHtml(c.nome) + '</div><div class="preview">' + escapeHtml(c.ultimaMensagem) + '</div>';
        container.appendChild(div);
      });
      if (numeroAtivo) atualizarMensagensSeAberta();
    });
}

function abrirConversa(numero, nome) {
  numeroAtivo = numero;
  document.getElementById('chatVazio').style.display = 'none';
  document.getElementById('chatAberto').style.display = 'flex';
  document.getElementById('chatNome').textContent = nome + ' (' + numero + ')';
  carregarConversas();
  atualizarMensagensSeAberta();
}

function atualizarMensagensSeAberta() {
  if (!numeroAtivo) return;
  fetch('/api/conversas/' + numeroAtivo, { headers: { 'x-admin-password': senha } })
    .then(r => r.json())
    .then(dados => {
      const area = document.getElementById('mensagensArea');
      area.innerHTML = '';
      dados.mensagens.forEach(m => {
        const div = document.createElement('div');
        div.className = 'msg ' + m.de;
        const hora = new Date(m.hora).toLocaleString('pt-BR');
        div.innerHTML = escapeHtml(m.texto) + '<div class="hora">' + hora + '</div>';
        area.appendChild(div);
      });
      area.scrollTop = area.scrollHeight;
    });
}

function enviarResposta() {
  const input = document.getElementById('textoResposta');
  const texto = input.value.trim();
  if (!texto || !numeroAtivo) return;

  fetch('/api/enviar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
    body: JSON.stringify({ numero: numeroAtivo, texto }),
  })
    .then(r => r.json())
    .then(() => {
      input.value = '';
      atualizarMensagensSeAberta();
    })
    .catch(() => alert('Erro ao enviar mensagem'));
}

function escapeHtml(texto) {
  const div = document.createElement('div');
  div.textContent = texto || '';
  return div.innerHTML;
}
</script>

</body>
</html>`;

// Rota simples para checar se o servidor está de pé
app.get('/', (req, res) => {
  res.send('Webhook do WhatsApp rodando ✅ — acesse /inbox para ver as conversas.');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});
