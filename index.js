// Webhook do WhatsApp - Resposta automática de boas-vindas + Inbox simples
// DesejoChic
// Agora com as conversas salvas em um banco Postgres (não some quando o servidor reinicia)

const express = require('express');
const { Pool } = require('pg');
const app = express();
app.use(express.json());

// Necessário para o Render: sem isso, req.ip mostraria sempre o IP interno
// do proxy do Render, e não o IP real de quem está acessando.
app.set('trust proxy', 1);

// ==========================================
// CONFIGURAÇÕES
// ==========================================
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'meu_token_secreto_123';
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN; // Token de acesso da API (Meta)
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID; // ID do número no WhatsApp Manager
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'troque_esta_senha';
const DATABASE_URL = process.env.DATABASE_URL; // connection string do Postgres (ex: Neon)

// ==========================================
// TEXTOS DAS MENSAGENS — é só editar aqui embaixo pra mudar o que o bot fala.
// Depois de editar, salva o arquivo, sobe pro GitHub e o Render atualiza sozinho.
// ==========================================

// Mensagem de boas-vindas (a primeira coisa que o cliente recebe)
const MENSAGEM_BOAS_VINDAS = `Olá! 😊 Obrigada por entrar em contato com a DesejoChic.

Atendimento: segunda à sexta, das 10h às 17h.`;

// Texto que acompanha os botões do menu
const MENSAGEM_MENU = 'Como podemos te ajudar hoje?';

// Resposta quando o cliente clica em "Vendas"
const MENSAGEM_VENDAS = 'Por favor, deixe sua mensagem abaixo que, assim que possível, um de nossos atendentes irá lhe retornar! *Tempo médio de resposta: 1-4h*';

// Resposta quando o cliente clica em "Pós-venda"
const MENSAGEM_POS_VENDA = `Para que possamos lhe dar um melhor atendimento, por favor, entre em contato pelo nosso e-mail de suporte: sac@desejochic.com.br

Ou preencha o formulário abaixo:
https://www.desejochic.com.br/suporte-ao-cliente/`;

// Resposta quando o cliente clica em "Encerrar atendimento"
const MENSAGEM_ENCERRAMENTO = 'Tudo bem, atendimento encerrado por aqui. Se precisar de algo, é só chamar de novo! 😊';

// Resposta quando o cliente escreve texto em vez de clicar em um botão do menu
const MENSAGEM_NAO_ENTENDI = 'Não entendi, por favor, clique em um dos botões acima pra eu te ajudar melhor. 🙂';

// Resposta quando o cliente tenta clicar em outro botão depois de já ter escolhido um
const MENSAGEM_JA_ESCOLHEU = 'Você já selecionou uma opção nesta conversa. 😊';

// Quantas horas sem contato para considerar "nova conversa" e reenviar a saudação
const HORAS_PARA_RESETAR = 24;

// ==========================================
// Banco de dados (Postgres)
// ==========================================
if (!DATABASE_URL) {
  console.error('ATENÇÃO: variável DATABASE_URL não configurada. O servidor vai travar ao tentar salvar mensagens.');
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false }, // necessário para Neon/Render Postgres
});

// Cria as tabelas se ainda não existirem
async function iniciarBanco() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS contatos (
      numero TEXT PRIMARY KEY,
      nome TEXT,
      ultimo_contato BIGINT
    );
  `);
  // Colunas de controle do menu de botões (adicionadas depois — o IF NOT EXISTS
  // garante que funciona tanto num banco novo quanto num que já existia antes)
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS aguardando_menu BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS opcao_escolhida TEXT;`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mensagens (
      id SERIAL PRIMARY KEY,
      numero TEXT NOT NULL,
      de TEXT NOT NULL,
      texto TEXT,
      hora BIGINT NOT NULL
    );
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_mensagens_numero ON mensagens(numero);
  `);
  console.log('Banco de dados pronto.');
}

// Garante que o contato existe, atualiza o nome se vier um novo
async function garantirContato(numero, nome) {
  await pool.query(
    `INSERT INTO contatos (numero, nome, ultimo_contato)
     VALUES ($1, $2, 0)
     ON CONFLICT (numero) DO UPDATE SET nome = COALESCE($2, contatos.nome)`,
    [numero, nome || numero]
  );
}

async function salvarMensagem(numero, de, texto) {
  await pool.query(
    `INSERT INTO mensagens (numero, de, texto, hora) VALUES ($1, $2, $3, $4)`,
    [numero, de, texto, Date.now()]
  );
}

// Busca o estado atual de um contato: quando foi o último contato, se o menu
// de botões está esperando resposta, e qual opção (se alguma) já foi escolhida
async function pegarEstadoContato(numero) {
  const r = await pool.query(
    `SELECT ultimo_contato, aguardando_menu, opcao_escolhida FROM contatos WHERE numero = $1`,
    [numero]
  );
  if (!r.rows[0]) return null;
  return {
    ultimoContato: Number(r.rows[0].ultimo_contato),
    aguardandoMenu: r.rows[0].aguardando_menu,
    opcaoEscolhida: r.rows[0].opcao_escolhida,
  };
}

async function atualizarUltimoContato(numero, timestamp) {
  await pool.query(`UPDATE contatos SET ultimo_contato = $1 WHERE numero = $2`, [timestamp, numero]);
}

// Atualiza o estado do menu de botões para um contato
async function definirEstadoMenu(numero, aguardandoMenu, opcaoEscolhida) {
  await pool.query(
    `UPDATE contatos SET aguardando_menu = $1, opcao_escolhida = $2 WHERE numero = $3`,
    [aguardandoMenu, opcaoEscolhida, numero]
  );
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

    await garantirContato(numeroCliente, nomeCliente);
    const estado = await pegarEstadoContato(numeroCliente);

    // ---- Cliente clicou em um botão do menu (Vendas / Pós-venda / Encerrar) ----
    if (mensagem.type === 'interactive' && mensagem.interactive?.type === 'button_reply') {
      const botaoId = mensagem.interactive.button_reply.id;
      const botaoTitulo = mensagem.interactive.button_reply.title;

      await salvarMensagem(numeroCliente, 'cliente', `Selecionou: ${botaoTitulo}`);

      // Se já tinha escolhido uma opção nesta conversa, bloqueia, avisa e reenvia o menu
      // (evita que ele clique em vários botões diferentes na mesma conversa)
      if (estado?.opcaoEscolhida) {
        await enviarMensagem(numeroCliente, MENSAGEM_JA_ESCOLHEU);
        await salvarMensagem(numeroCliente, 'empresa', MENSAGEM_JA_ESCOLHEU);
        await enviarMenu(numeroCliente);
        return;
      }

      await atualizarUltimoContato(numeroCliente, Date.now());
      await definirEstadoMenu(numeroCliente, false, botaoId);
      await tratarBotaoClicado(numeroCliente, botaoId);
      return;
    }

    // ---- Mensagem de texto normal ----
    const textoRecebido = mensagem.text?.body || '[mensagem sem texto: ' + mensagem.type + ']';
    await salvarMensagem(numeroCliente, 'cliente', textoRecebido);

    // O menu foi enviado e o cliente digitou algo em vez de clicar num botão
    if (estado?.aguardandoMenu && !estado?.opcaoEscolhida) {
      await atualizarUltimoContato(numeroCliente, Date.now());
      await enviarMensagem(numeroCliente, MENSAGEM_NAO_ENTENDI);
      await salvarMensagem(numeroCliente, 'empresa', MENSAGEM_NAO_ENTENDI);
      await enviarMenu(numeroCliente);
      return;
    }

    // Lógica da saudação automática
    const agora = Date.now();
    const horasDesdeUltimoContato = estado?.ultimoContato ? (agora - estado.ultimoContato) / (1000 * 60 * 60) : Infinity;
    await atualizarUltimoContato(numeroCliente, agora);

    if (horasDesdeUltimoContato >= HORAS_PARA_RESETAR) {
      await enviarMensagem(numeroCliente, MENSAGEM_BOAS_VINDAS);
      await salvarMensagem(numeroCliente, 'empresa', MENSAGEM_BOAS_VINDAS);
      await enviarMenu(numeroCliente);
    }
  } catch (erro) {
    console.error('Erro ao processar mensagem:', erro);
  }
});

// Envia o menu de botões (Vendas / Pós-venda / Encerrar) e marca que está
// esperando o cliente escolher uma opção
async function enviarMenu(numero) {
  await enviarBotoes(numero, MENSAGEM_MENU, [
    { id: 'vendas', titulo: 'Vendas' },
    { id: 'pos_venda', titulo: 'Pós-venda' },
    { id: 'encerrar', titulo: 'Encerrar atendimento' },
  ]);
  await salvarMensagem(numero, 'empresa', '[Menu enviado: Vendas / Pós-venda / Encerrar atendimento]');
  await definirEstadoMenu(numero, true, null);
}

// Decide o que responder quando o cliente clica em um botão do menu
async function tratarBotaoClicado(numero, botaoId) {
  let resposta;

  switch (botaoId) {
    case 'vendas':
      resposta = MENSAGEM_VENDAS;
      break;
    case 'pos_venda':
      resposta = MENSAGEM_POS_VENDA;
      break;
    case 'encerrar':
      resposta = MENSAGEM_ENCERRAMENTO;
      // Reseta o controle de 24h: se o cliente escrever de novo, é tratado como conversa nova
      await pool.query(`UPDATE contatos SET ultimo_contato = 0 WHERE numero = $1`, [numero]);
      break;
    default:
      resposta = MENSAGEM_NAO_ENTENDI;
  }

  await enviarMensagem(numero, resposta);
  await salvarMensagem(numero, 'empresa', resposta);
}

// ==========================================
// Funções que chamam a API da Meta para enviar mensagens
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

// Envia uma mensagem com até 3 botões de resposta rápida.
// botoes: [{ id: 'vendas', titulo: 'Vendas' }, ...] (título com no máximo 20 caracteres)
async function enviarBotoes(para, corpo, botoes) {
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
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: corpo },
        action: {
          buttons: botoes.map(b => ({
            type: 'reply',
            reply: { id: b.id, title: b.titulo },
          })),
        },
      },
    }),
  });

  const dados = await resposta.json();
  if (!resposta.ok) {
    console.error('Erro ao enviar botões:', dados);
    throw new Error(JSON.stringify(dados));
  } else {
    console.log('Botões enviados para', para);
  }
  return dados;
}

// ==========================================
// Proteção por senha para as rotas da inbox, com bloqueio contra
// tentativas repetidas (a senha vem no cabeçalho x-admin-password)
// ==========================================
const MAX_TENTATIVAS = 5;           // quantas senhas erradas seguidas permite
const JANELA_MINUTOS = 10;          // ...dentro desse período
const BLOQUEIO_MINUTOS = 15;        // tempo que fica bloqueado depois de estourar o limite

const tentativasPorIp = new Map(); // ip -> { erros: number, primeiraTentativa: number, bloqueadoAte: number|null }

function checarSenha(req, res, next) {
  const ip = req.ip;
  const agora = Date.now();
  const estado = tentativasPorIp.get(ip) || { erros: 0, primeiraTentativa: agora, bloqueadoAte: null };

  // Se está bloqueado, recusa sem nem olhar a senha
  if (estado.bloqueadoAte && agora < estado.bloqueadoAte) {
    const minutosRestantes = Math.ceil((estado.bloqueadoAte - agora) / 60000);
    return res.status(429).json({ erro: `Muitas tentativas erradas. Tente novamente em ${minutosRestantes} min.` });
  }

  const senha = req.headers['x-admin-password'];

  if (senha !== ADMIN_PASSWORD) {
    // Reinicia a janela de contagem se já passou o tempo
    if (agora - estado.primeiraTentativa > JANELA_MINUTOS * 60 * 1000) {
      estado.erros = 0;
      estado.primeiraTentativa = agora;
    }
    estado.erros += 1;

    if (estado.erros >= MAX_TENTATIVAS) {
      estado.bloqueadoAte = agora + BLOQUEIO_MINUTOS * 60 * 1000;
      tentativasPorIp.set(ip, estado);
      console.warn(`IP ${ip} bloqueado por tentativas repetidas na inbox.`);
      return res.status(429).json({ erro: `Muitas tentativas erradas. Tente novamente em ${BLOQUEIO_MINUTOS} min.` });
    }

    tentativasPorIp.set(ip, estado);
    return res.status(401).json({ erro: 'Senha incorreta' });
  }

  // Senha certa: limpa o histórico de tentativas desse IP
  tentativasPorIp.delete(ip);
  next();
}

// Limpeza periódica pra não deixar o Map crescendo pra sempre
setInterval(() => {
  const agora = Date.now();
  for (const [ip, estado] of tentativasPorIp.entries()) {
    const semBloqueioAtivo = !estado.bloqueadoAte || agora > estado.bloqueadoAte;
    const janelaExpirada = agora - estado.primeiraTentativa > JANELA_MINUTOS * 60 * 1000;
    if (semBloqueioAtivo && janelaExpirada) {
      tentativasPorIp.delete(ip);
    }
  }
}, 10 * 60 * 1000);

// Lista todas as conversas (resumo)
app.get('/api/conversas', checarSenha, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT c.numero, c.nome,
             m.texto AS ultima_mensagem,
             m.hora AS ultima_hora,
             (SELECT COUNT(*) FROM mensagens WHERE numero = c.numero) AS total_mensagens
      FROM contatos c
      LEFT JOIN LATERAL (
        SELECT texto, hora FROM mensagens
        WHERE numero = c.numero
        ORDER BY hora DESC
        LIMIT 1
      ) m ON true
      ORDER BY m.hora DESC NULLS LAST
    `);

    const lista = r.rows.map(row => ({
      numero: row.numero,
      nome: row.nome,
      ultimaMensagem: row.ultima_mensagem || '',
      ultimaHora: row.ultima_hora ? Number(row.ultima_hora) : 0,
      totalMensagens: Number(row.total_mensagens),
    }));

    res.json(lista);
  } catch (erro) {
    console.error('Erro ao listar conversas:', erro);
    res.status(500).json({ erro: 'Erro ao consultar o banco' });
  }
});

// Mostra o histórico de uma conversa específica
app.get('/api/conversas/:numero', checarSenha, async (req, res) => {
  try {
    const numero = req.params.numero;
    const contato = await pool.query(`SELECT nome, ultimo_contato FROM contatos WHERE numero = $1`, [numero]);
    if (contato.rows.length === 0) {
      return res.status(404).json({ erro: 'Conversa não encontrada' });
    }

    const msgs = await pool.query(
      `SELECT de, texto, hora FROM mensagens WHERE numero = $1 ORDER BY hora ASC`,
      [numero]
    );

    res.json({
      nome: contato.rows[0].nome,
      // ultimo_contato = 0 indica que o atendimento foi finalizado (manualmente
      // ou pelo botão "Encerrar atendimento") e ainda não teve contato novo
      finalizado: Number(contato.rows[0].ultimo_contato) === 0 && msgs.rows.length > 0,
      mensagens: msgs.rows.map(m => ({ de: m.de, texto: m.texto, hora: Number(m.hora) })),
    });
  } catch (erro) {
    console.error('Erro ao buscar conversa:', erro);
    res.status(500).json({ erro: 'Erro ao consultar o banco' });
  }
});

// Envia uma resposta manual para um número
app.post('/api/enviar', checarSenha, async (req, res) => {
  const { numero, texto } = req.body;
  if (!numero || !texto) {
    return res.status(400).json({ erro: 'Preencha número e texto' });
  }

  try {
    await enviarMensagem(numero, texto);
    await garantirContato(numero);
    await salvarMensagem(numero, 'empresa', texto);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao enviar mensagem manual:', erro);
    res.status(500).json({ erro: 'Falha ao enviar mensagem' });
  }
});

// Finaliza o atendimento de um número: reseta o "último contato" pra que,
// se o cliente escrever de novo, o sistema trate como conversa nova e
// mande a saudação automática outra vez. O histórico de mensagens é mantido.
app.post('/api/conversas/:numero/finalizar', checarSenha, async (req, res) => {
  const numero = req.params.numero;

  try {
    const r = await pool.query(
      `UPDATE contatos SET ultimo_contato = 0, aguardando_menu = false, opcao_escolhida = NULL WHERE numero = $1`,
      [numero]
    );
    if (r.rowCount === 0) {
      return res.status(404).json({ erro: 'Conversa não encontrada' });
    }
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao finalizar conversa:', erro);
    res.status(500).json({ erro: 'Falha ao finalizar conversa' });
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
  .chat-header { padding: 14px 16px; background: #075E54; color: white; font-weight: 600; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .chat-header .btn-finalizar { background: #ffffff22; border: 1px solid #ffffff55; color: white; padding: 6px 12px; border-radius: 16px; font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; }
  .chat-header .btn-finalizar:hover { background: #ffffff3a; }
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
  .badge-finalizado { text-align: center; margin: 12px auto; padding: 6px 14px; background: #d9fdd3; color: #075E54; border-radius: 12px; font-size: 12px; font-weight: 600; width: fit-content; }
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
let numeroAtivo = null;

function entrar() {
  senha = document.getElementById('senhaInput').value;
  fetch('/api/conversas', { headers: { 'x-admin-password': senha } })
    .then(async r => {
      if (!r.ok) {
        const dados = await r.json().catch(() => ({}));
        throw new Error(dados.erro || 'Senha incorreta');
      }
      document.getElementById('login').style.display = 'none';
      document.getElementById('app').style.display = 'block';
      carregarConversas();
      setInterval(carregarConversas, 5000); // atualiza a lista a cada 5s
    })
    .catch(erro => {
      document.getElementById('erroLogin').textContent = erro.message;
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
      if (dados.finalizado) {
        const badge = document.createElement('div');
        badge.className = 'badge-finalizado';
        badge.textContent = '✅ Atendimento finalizado';
        area.appendChild(badge);
      }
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

function finalizarAtendimento() {
  if (!numeroAtivo) return;
  if (!confirm('Finalizar este atendimento? Da próxima vez que esse cliente escrever, ele vai receber a mensagem de boas-vindas de novo, como se fosse uma conversa nova.')) {
    return;
  }

  fetch('/api/conversas/' + numeroAtivo + '/finalizar', {
    method: 'POST',
    headers: { 'x-admin-password': senha },
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) {
        carregarConversas();
      } else {
        alert(dados.erro || 'Erro ao finalizar atendimento');
      }
    })
    .catch(() => alert('Erro ao finalizar atendimento'));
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

iniciarBanco()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Servidor rodando na porta ${PORT}`);
    });
  })
  .catch(erro => {
    console.error('Erro ao iniciar o banco de dados:', erro);
    process.exit(1);
  });
