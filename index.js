// Webhook do WhatsApp - Multi-negócio (LojaSatisfyer, DesejoChic, e o terceiro que vier)
// Resposta automática de boas-vindas + Inbox unificada

const express = require('express');
const app = express();
app.use(express.json());

// ==========================================
// CONFIGURAÇÕES GERAIS
// ==========================================
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'meu_token_secreto_123';
const WHATSAPP_TOKEN_PADRAO = process.env.WHATSAPP_TOKEN; // usado se o negócio não tiver token próprio
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'troque_esta_senha';

// ==========================================
// CONFIGURAÇÃO DE CADA NEGÓCIO
// Lemos até 5 negócios das variáveis de ambiente, no formato:
// NEGOCIO_1_NOME, NEGOCIO_1_PHONE_NUMBER_ID, NEGOCIO_1_EMAIL,
// NEGOCIO_1_FORMULARIO (opcional), NEGOCIO_1_TOKEN (opcional)
// ==========================================
function carregarNegocios() {
  const negocios = {};
  for (let i = 1; i <= 5; i++) {
    const nome = process.env[`NEGOCIO_${i}_NOME`];
    const phoneNumberId = process.env[`NEGOCIO_${i}_PHONE_NUMBER_ID`];
    if (!nome || !phoneNumberId) continue; // slot não configurado, pula

    negocios[phoneNumberId] = {
      id: `negocio_${i}`,
      nome,
      phoneNumberId,
      email: process.env[`NEGOCIO_${i}_EMAIL`] || '',
      formulario: process.env[`NEGOCIO_${i}_FORMULARIO`] || '',
      token: process.env[`NEGOCIO_${i}_TOKEN`] || WHATSAPP_TOKEN_PADRAO,
    };
  }
  return negocios;
}

const NEGOCIOS_POR_PHONE_ID = carregarNegocios(); // chave: phoneNumberId -> config do negócio

function montarMensagemBoasVindas(negocio) {
  return `Olá! 😊 Obrigada por entrar em contato com a ${negocio.nome}.

Nosso WhatsApp é destinado a dúvidas sobre produtos e atendimento.

Pós-venda (trocas, devoluções ou problemas com pedido): esses assuntos são atendidos apenas por e-mail, para um retorno mais completo.
${negocio.email}

Atendimento: segunda à sexta, das 10h às 17h.
Tempo médio de resposta: 1h a 4h.` +
(negocio.formulario
  ? `\n\nSe preferir, você também pode descrever sua solicitação pelo formulário de suporte:\n${negocio.formulario}`
  : '');
}

// ==========================================
// "Banco de dados" simples em memória
// Chave da conversa = phoneNumberId + ":" + numeroCliente
// (assim, o mesmo cliente falando com dois negócios diferentes
// gera duas conversas separadas)
// ==========================================
const conversas = {};

function chaveConversa(phoneNumberId, numeroCliente) {
  return phoneNumberId + ':' + numeroCliente;
}

function garantirConversa(phoneNumberId, numeroCliente, nomeCliente) {
  const chave = chaveConversa(phoneNumberId, numeroCliente);
  if (!conversas[chave]) {
    conversas[chave] = {
      phoneNumberId,
      numeroCliente,
      nome: nomeCliente || numeroCliente,
      mensagens: [],
      finalizada: false,
    };
  }
  if (nomeCliente) conversas[chave].nome = nomeCliente;
  return conversas[chave];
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
// Rota que recebe as mensagens de verdade (de qualquer negócio cadastrado)
// ==========================================
app.post('/webhook', async (req, res) => {
  res.sendStatus(200); // responde rápido para a Meta não reenviar o evento

  try {
    const entry = req.body.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;
    const mensagem = value?.messages?.[0];

    if (!mensagem) return; // pode ser um evento de status, não uma mensagem nova

    // Identifica de qual negócio é essa mensagem, pelo phone_number_id do webhook
    const phoneNumberId = value?.metadata?.phone_number_id;
    const negocio = NEGOCIOS_POR_PHONE_ID[phoneNumberId];

    if (!negocio) {
      console.warn('Mensagem recebida de um phone_number_id não configurado:', phoneNumberId);
      return;
    }

    const numeroCliente = mensagem.from;
    const nomeCliente = value?.contacts?.[0]?.profile?.name;
    const textoRecebido = mensagem.text?.body || '[mensagem sem texto: ' + mensagem.type + ']';

    const chave = chaveConversa(phoneNumberId, numeroCliente);
    const conversaJaExistia = !!conversas[chave];

    const conversa = garantirConversa(phoneNumberId, numeroCliente, nomeCliente);
    conversa.mensagens.push({
      de: 'cliente',
      texto: textoRecebido,
      hora: Date.now(),
    });

    // Manda a saudação quando: é a primeira mensagem, ou o atendimento foi finalizado antes
    const precisaSaudacao = !conversaJaExistia || conversa.finalizada === true;

    if (precisaSaudacao) {
      conversa.finalizada = false;
      const textoSaudacao = montarMensagemBoasVindas(negocio);
      await enviarMensagem(negocio, numeroCliente, textoSaudacao);
      conversa.mensagens.push({
        de: 'empresa',
        texto: textoSaudacao,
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
async function enviarMensagem(negocio, para, texto) {
  const url = `https://graph.facebook.com/v20.0/${negocio.phoneNumberId}/messages`;

  const resposta = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${negocio.token}`,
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
    console.log('Mensagem enviada via', negocio.nome, 'para', para);
  }
  return dados;
}

// ==========================================
// Envia uma mensagem de TEMPLATE (obrigatório para mensagens iniciadas
// pela empresa, como confirmação de pagamento). O nome do template
// precisa já estar aprovado no WhatsApp Manager.
// ==========================================
async function enviarTemplate(negocio, para, nomeTemplate, variaveis) {
  const url = `https://graph.facebook.com/v20.0/${negocio.phoneNumberId}/messages`;

  const resposta = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${negocio.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: para,
      type: 'template',
      template: {
        name: nomeTemplate,
        language: { code: 'pt_BR' },
        components: [
          {
            type: 'body',
            parameters: variaveis.map(valor => ({ type: 'text', text: valor })),
          },
        ],
      },
    }),
  });

  const dados = await resposta.json();
  if (!resposta.ok) {
    console.error('Erro ao enviar template:', dados);
    throw new Error(JSON.stringify(dados));
  } else {
    console.log('Template enviado via', negocio.nome, 'para', para);
  }
  return dados;
}

// Tenta achar o link de rastreio nos metadados do pedido (plugins de frete
// geralmente guardam isso em meta_data, com nomes de chave variados)
function extrairLinkRastreio(pedido) {
  const metaData = pedido.meta_data || [];
  const candidato = metaData.find(m =>
    typeof m.key === 'string' &&
    (m.key.toLowerCase().includes('tracking') || m.key.toLowerCase().includes('rastreio'))
  );
  return candidato ? String(candidato.value) : '';
}

// ==========================================
// Rota que recebe os webhooks do WooCommerce
// Configurada em: WooCommerce > Configurações > Avançado > Webhooks
// Tópico: "Pedido atualizado"
// ==========================================
const WOOCOMMERCE_SECRET = process.env.WOOCOMMERCE_SECRET || '';

// Nomes técnicos (slugs) dos status que disparam cada notificação.
// Se o nome técnico do seu status for diferente, ajuste aqui pelas
// variáveis de ambiente STATUS_PAGAMENTO_CONFIRMADO e STATUS_ENVIADO
// (sem precisar mexer no código).
const STATUS_PAGAMENTO_CONFIRMADO = (process.env.STATUS_PAGAMENTO_CONFIRMADO || 'pagamento-confirmado').toLowerCase();
const STATUS_ENVIADO = (process.env.STATUS_ENVIADO || 'enviado').toLowerCase();

// Cada loja WooCommerce precisa dizer a qual negócio (phoneNumberId) ela pertence.
// Configuramos isso por variável de ambiente: WOOCOMMERCE_1_NEGOCIO_PHONE_ID, etc.
// Para simplificar, vamos usar uma query string na URL do webhook do WooCommerce:
// .../woocommerce?negocio=1258257924027616

app.post('/woocommerce', express.json({ type: '*/*' }), async (req, res) => {
  res.sendStatus(200); // responde rápido

  try {
    // Verifica o segredo, se configurado
    const assinatura = req.headers['x-wc-webhook-signature'];
    if (WOOCOMMERCE_SECRET && !assinatura) {
      console.warn('Webhook do WooCommerce sem assinatura — ignorando por segurança.');
      return;
    }
    // (Validação completa da assinatura HMAC pode ser adicionada depois, se quiser reforçar)

    const phoneNumberId = req.query.negocio;
    const negocio = NEGOCIOS_POR_PHONE_ID[phoneNumberId];
    if (!negocio) {
      console.warn('Webhook do WooCommerce recebido sem negócio configurado:', phoneNumberId);
      return;
    }

    const pedido = req.body;
    const status = (pedido.status || '').toLowerCase();

    const telefoneCliente = (pedido.billing?.phone || '').replace(/\D/g, '');
    if (!telefoneCliente) {
      console.warn('Pedido sem telefone de cobrança, não é possível notificar.');
      return;
    }
    const numeroFormatado = telefoneCliente.startsWith('55') ? telefoneCliente : '55' + telefoneCliente;
    const nomeCliente = pedido.billing?.first_name || 'Cliente';
    const numeroPedido = String(pedido.number || pedido.id);

    let templateUsado = null;
    let textoParaInbox = null;

    if (status === STATUS_PAGAMENTO_CONFIRMADO) {
      // Template: confirmacao_pagamento_pedido — variáveis: nome, pedido
      await enviarTemplate(negocio, numeroFormatado, 'confirmacao_pagamento_pedido', [nomeCliente, numeroPedido]);
      templateUsado = 'confirmacao_pagamento_pedido';
      textoParaInbox = `[Notificação automática] Pagamento do pedido #${numeroPedido} confirmado.`;

    } else if (status === STATUS_ENVIADO) {
      // Template: status_pedido_atualizado — variáveis: nome, pedido, status, rastreio
      const linkRastreio = extrairLinkRastreio(pedido) || '(sem link de rastreio cadastrado)';
      await enviarTemplate(negocio, numeroFormatado, 'status_pedido_atualizado', [nomeCliente, numeroPedido, 'Enviado', linkRastreio]);
      templateUsado = 'status_pedido_atualizado';
      textoParaInbox = `[Notificação automática] Pedido #${numeroPedido} marcado como Enviado.`;

    } else {
      // Status que não dispara nenhuma notificação (ex: pendente, cancelado, etc.)
      return;
    }

    // Registra na inbox também, para você ver que foi enviado
    const chave = chaveConversa(phoneNumberId, numeroFormatado);
    const conversa = garantirConversa(phoneNumberId, numeroFormatado, nomeCliente);
    conversa.mensagens.push({
      de: 'empresa',
      texto: textoParaInbox,
      hora: Date.now(),
    });
  } catch (erro) {
    console.error('Erro ao processar webhook do WooCommerce:', erro);
  }
});

// ==========================================
// Proteção simples por senha para as rotas da inbox
// ==========================================
function checarSenha(req, res, next) {
  const senha = req.headers['x-admin-password'];
  if (senha !== ADMIN_PASSWORD) {
    return res.status(401).json({ erro: 'Senha incorreta' });
  }
  next();
}

// Lista os negócios configurados (para preencher o filtro na inbox)
app.get('/api/negocios', checarSenha, (req, res) => {
  const lista = Object.values(NEGOCIOS_POR_PHONE_ID).map(n => ({
    id: n.id,
    nome: n.nome,
    phoneNumberId: n.phoneNumberId,
  }));
  res.json(lista);
});

// Lista todas as conversas (de todos os negócios, ou filtradas por um)
app.get('/api/conversas', checarSenha, (req, res) => {
  const filtroPhoneId = req.query.phoneNumberId;

  const lista = Object.entries(conversas)
    .filter(([chave, dados]) => !filtroPhoneId || dados.phoneNumberId === filtroPhoneId)
    .map(([chave, dados]) => {
      const ultimaMsg = dados.mensagens[dados.mensagens.length - 1];
      const negocio = NEGOCIOS_POR_PHONE_ID[dados.phoneNumberId];
      return {
        chave,
        numero: dados.numeroCliente,
        nome: dados.nome,
        negocioNome: negocio ? negocio.nome : '(desconhecido)',
        phoneNumberId: dados.phoneNumberId,
        ultimaMensagem: ultimaMsg ? ultimaMsg.texto : '',
        ultimaHora: ultimaMsg ? ultimaMsg.hora : 0,
        finalizada: dados.finalizada,
      };
    })
    .sort((a, b) => b.ultimaHora - a.ultimaHora);

  res.json(lista);
});

// Mostra o histórico de uma conversa específica
app.get('/api/conversas/:chave', checarSenha, (req, res) => {
  const conversa = conversas[req.params.chave];
  if (!conversa) return res.status(404).json({ erro: 'Conversa não encontrada' });
  res.json(conversa);
});

// Envia uma resposta manual
app.post('/api/enviar', checarSenha, async (req, res) => {
  const { chave, texto } = req.body;
  const conversa = conversas[chave];
  if (!conversa || !texto) {
    return res.status(400).json({ erro: 'Conversa ou texto inválido' });
  }
  const negocio = NEGOCIOS_POR_PHONE_ID[conversa.phoneNumberId];
  if (!negocio) return res.status(400).json({ erro: 'Negócio não encontrado para essa conversa' });

  try {
    await enviarMensagem(negocio, conversa.numeroCliente, texto);
    conversa.mensagens.push({ de: 'empresa', texto, hora: Date.now() });
    res.json({ sucesso: true });
  } catch (erro) {
    res.status(500).json({ erro: 'Falha ao enviar mensagem' });
  }
});

// Finaliza um atendimento
app.post('/api/conversas/:chave/finalizar', checarSenha, (req, res) => {
  const conversa = conversas[req.params.chave];
  if (!conversa) return res.status(404).json({ erro: 'Conversa não encontrada' });
  conversa.finalizada = true;
  res.json({ sucesso: true });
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
<title>Inbox - Atendimento</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; background: #f0f2f5; }
  #login { max-width: 320px; margin: 100px auto; background: white; padding: 24px; border-radius: 8px; box-shadow: 0 1px 4px rgba(0,0,0,0.15); }
  #login input { width: 100%; padding: 10px; margin: 8px 0; border: 1px solid #ccc; border-radius: 6px; font-size: 15px; }
  #login button { width: 100%; padding: 10px; background: #25D366; color: white; border: none; border-radius: 6px; font-size: 15px; cursor: pointer; }
  #app { display: none; height: 100vh; }
  .container { display: flex; height: 100vh; }
  .sidebar { width: 340px; background: white; border-right: 1px solid #e0e0e0; overflow-y: auto; display: flex; flex-direction: column; }
  .sidebar-header { background: #075E54; color: white; padding: 12px 16px; }
  .sidebar-header h2 { margin: 0 0 8px 0; font-size: 17px; }
  .filtro-negocio { width: 100%; padding: 6px; border-radius: 6px; border: none; font-size: 13px; }
  .lista-conversas { flex: 1; overflow-y: auto; }
  .conversa-item { padding: 12px 16px; border-bottom: 1px solid #f0f0f0; cursor: pointer; }
  .conversa-item:hover { background: #f5f5f5; }
  .conversa-item.ativa { background: #e9edef; }
  .conversa-item .linha-topo { display: flex; justify-content: space-between; align-items: center; }
  .conversa-item .nome { font-weight: 600; font-size: 14px; }
  .conversa-item .tag-negocio { font-size: 10px; background: #e3f2fd; color: #1565c0; padding: 1px 6px; border-radius: 4px; }
  .conversa-item .preview { font-size: 13px; color: #667781; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .chat { flex: 1; display: flex; flex-direction: column; background: #efeae2; }
  .chat-header { padding: 14px 16px; background: #075E54; color: white; font-weight: 600; display: flex; justify-content: space-between; align-items: center; }
  .chat-header .sub { font-size: 12px; font-weight: normal; opacity: 0.85; }
  .btn-finalizar { background: #d32f2f; color: white; border: none; padding: 6px 14px; border-radius: 6px; cursor: pointer; font-size: 13px; }
  .btn-finalizar:hover { background: #b71c1c; }
  .badge-finalizada { display: inline-block; font-size: 11px; background: #999; color: white; padding: 1px 6px; border-radius: 4px; margin-left: 6px; }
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
      <div class="sidebar-header">
        <h2>Conversas</h2>
        <select class="filtro-negocio" id="filtroNegocio" onchange="carregarConversas()">
          <option value="">Todos os negócios</option>
        </select>
      </div>
      <div class="lista-conversas" id="listaConversas"></div>
    </div>
    <div class="chat">
      <div id="chatVazio" class="vazio">Selecione uma conversa à esquerda</div>
      <div id="chatAberto" style="display:none; flex:1; display:flex; flex-direction:column;">
        <div class="chat-header">
          <span id="chatNome"></span>
          <button class="btn-finalizar" onclick="finalizarAtendimento()">Finalizar atendimento</button>
        </div>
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
let chaveAtiva = null;

function entrar() {
  senha = document.getElementById('senhaInput').value;
  fetch('/api/negocios', { headers: { 'x-admin-password': senha } })
    .then(r => {
      if (!r.ok) throw new Error('Senha incorreta');
      return r.json();
    })
    .then(negocios => {
      document.getElementById('login').style.display = 'none';
      document.getElementById('app').style.display = 'block';

      const select = document.getElementById('filtroNegocio');
      negocios.forEach(n => {
        const opt = document.createElement('option');
        opt.value = n.phoneNumberId;
        opt.textContent = n.nome;
        select.appendChild(opt);
      });

      carregarConversas();
      setInterval(carregarConversas, 5000);
    })
    .catch(() => {
      document.getElementById('erroLogin').textContent = 'Senha incorreta, tente de novo.';
    });
}

function carregarConversas() {
  const filtro = document.getElementById('filtroNegocio').value;
  const url = '/api/conversas' + (filtro ? '?phoneNumberId=' + encodeURIComponent(filtro) : '');

  fetch(url, { headers: { 'x-admin-password': senha } })
    .then(r => r.json())
    .then(lista => {
      const container = document.getElementById('listaConversas');
      container.innerHTML = '';
      lista.forEach(c => {
        const div = document.createElement('div');
        div.className = 'conversa-item' + (c.chave === chaveAtiva ? ' ativa' : '');
        div.onclick = () => abrirConversa(c.chave, c.nome, c.negocioNome);
        div.innerHTML =
          '<div class="linha-topo"><span class="nome">' + escapeHtml(c.nome) + '</span>' +
          '<span class="tag-negocio">' + escapeHtml(c.negocioNome) + '</span></div>' +
          '<div class="preview">' + (c.finalizada ? '<span class="badge-finalizada">Finalizada</span> ' : '') + escapeHtml(c.ultimaMensagem) + '</div>';
        container.appendChild(div);
      });
      if (chaveAtiva) atualizarMensagensSeAberta();
    });
}

function abrirConversa(chave, nome, negocioNome) {
  chaveAtiva = chave;
  document.getElementById('chatVazio').style.display = 'none';
  document.getElementById('chatAberto').style.display = 'flex';
  document.getElementById('chatNome').textContent = nome + ' — ' + negocioNome;
  carregarConversas();
  atualizarMensagensSeAberta();
}

function atualizarMensagensSeAberta() {
  if (!chaveAtiva) return;
  fetch('/api/conversas/' + encodeURIComponent(chaveAtiva), { headers: { 'x-admin-password': senha } })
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

function finalizarAtendimento() {
  if (!chaveAtiva) return;
  if (!confirm('Finalizar este atendimento? Se o cliente escrever de novo, ele vai receber a mensagem de boas-vindas novamente.')) return;

  fetch('/api/conversas/' + encodeURIComponent(chaveAtiva) + '/finalizar', {
    method: 'POST',
    headers: { 'x-admin-password': senha },
  })
    .then(r => r.json())
    .then(() => carregarConversas())
    .catch(() => alert('Erro ao finalizar atendimento'));
}

function enviarResposta() {
  const input = document.getElementById('textoResposta');
  const texto = input.value.trim();
  if (!texto || !chaveAtiva) return;

  fetch('/api/enviar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
    body: JSON.stringify({ chave: chaveAtiva, texto }),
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
  const total = Object.keys(NEGOCIOS_POR_PHONE_ID).length;
  res.send(`Webhook do WhatsApp rodando ✅ — ${total} negócio(s) configurado(s). Acesse /inbox para ver as conversas.`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
  console.log('Negócios configurados:', Object.values(NEGOCIOS_POR_PHONE_ID).map(n => n.nome).join(', ') || 'nenhum');
});
