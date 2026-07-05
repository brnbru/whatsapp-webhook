// Webhook do WhatsApp - Resposta automática de boas-vindas + Inbox simples
// DesejoChic
// Agora com as conversas salvas em um banco Postgres (não some quando o servidor reinicia)

const express = require('express');
const { Pool } = require('pg');
const webpush = require('web-push');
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
// Web Push — notificações que chegam mesmo com o app/aba fechado
// ==========================================
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails('mailto:contato@desejochic.com.br', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
} else {
  console.error('ATENÇÃO: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY não configuradas. Notificações push não vão funcionar.');
}

// ==========================================
// CONFIGURAÇÃO POR LOJA/NÚMERO — é só editar aqui embaixo pra mudar o que
// cada número do WhatsApp fala. Depois de editar, salva o arquivo, sobe pro
// GitHub e o Render atualiza sozinho.
//
// A CHAVE de cada bloco é o número de telefone "de exibição", do jeito que
// aparece no seletor de portal da inbox (só números, sem "+", espaço ou
// traço — ex: "5511912855054"). Pra descobrir o número certo de cada loja:
// abra /inbox, veja o seletor "Todos os números" no topo da lista, e copie
// o valor exatamente como aparece lá.
//
// Se uma mensagem chegar de um número que não está aqui embaixo, o sistema
// usa a configuração marcada como PADRÃO logo abaixo.
// ==========================================
const CONFIG_LOJAS = {
  // ---- DesejoChic -----------------------------------------------------
  // ATENÇÃO: confirme esse número no seletor de portal da inbox (pode não
  // ser exatamente esse — ajuste se necessário)
  '555199171251': {
    nomeEmpresa: 'DesejoChic',
    mensagens: {
      boasVindas: `Olá! 😊 Obrigada por entrar em contato com a DesejoChic.

Atendimento: segunda à sexta, das 10h às 17h.`,
      menu: 'Como podemos te ajudar hoje?',
      vendas: 'Por favor, deixe sua mensagem abaixo que, assim que possível, um de nossos atendentes irá lhe retornar! *Tempo médio de resposta: 1-4h úteis*',
      posVenda: `Para que possamos lhe dar um melhor atendimento, por favor, entre em contato pelo nosso e-mail de suporte: sac@desejochic.com.br

Ou preencha o formulário abaixo:
https://www.desejochic.com.br/suporte-ao-cliente/`,
      encerramento: 'Tudo bem, atendimento encerrado por aqui. Se precisar de algo, é só chamar de novo! 😊',
      naoEntendi: 'Não entendi, por favor, clique em um dos botões acima pra eu te ajudar melhor. 🙂',
      jaEscolheu: 'Você já selecionou uma opção nesta conversa. 😊',
    },
  },

  // ---- MultiPrazer ------------------------------------------------------
  '5511912855054': {
    nomeEmpresa: 'MultiPrazer',
    mensagens: {
      boasVindas: 'Olá! 😊 Obrigada por entrar em contato com a MultiPrazer.',
      menu: 'Como podemos te ajudar hoje?',
      vendas: 'Por favor, deixe sua mensagem abaixo que, assim que possível, um de nossos atendentes irá lhe retornar! *Tempo médio de resposta: 1-4h úteis*',
      posVenda: `Para que possamos lhe dar um melhor atendimento, por favor, entre em contato pelo nosso e-mail de suporte: sac@multiprazer.com

Ou preencha o formulário abaixo:
https://www.multiprazer.com.br/suporte-ao-cliente/`,
      encerramento: 'Tudo bem, atendimento encerrado por aqui. Se precisar de algo, é só chamar de novo! 😊',
      naoEntendi: 'Não entendi, por favor, clique em um dos botões acima pra eu te ajudar melhor. 🙂',
      jaEscolheu: 'Você já selecionou uma opção nesta conversa. 😊',
    },
  },

  // ---- LojaSatisfyer ------------------------------------------------------
  // ATENÇÃO: número ainda não verificado — confirme essa chave no seletor de
  // portal da inbox assim que a Meta aprovar o número (baseado no print, deve
  // ser este, mas pode precisar de ajuste)
  '5511922197120': {
    nomeEmpresa: 'LojaSatisfyer',
    mensagens: {
      boasVindas: 'Olá! 😊 Obrigada por entrar em contato com a LojaSatisfyer.',
      menu: 'Como podemos te ajudar hoje?',
      vendas: 'Por favor, deixe sua mensagem abaixo que, assim que possível, um de nossos atendentes irá lhe retornar! *Tempo médio de resposta: 1-4h úteis*',
      posVenda: `Para que possamos lhe dar um melhor atendimento, por favor, entre em contato pelo nosso e-mail de suporte: sac@lojasatisfyer.com.br

Ou preencha o formulário abaixo:
https://www.lojasatisfyer.com.br/suporte-ao-cliente/`,
      encerramento: 'Tudo bem, atendimento encerrado por aqui. Se precisar de algo, é só chamar de novo! 😊',
      naoEntendi: 'Não entendi, por favor, clique em um dos botões acima pra eu te ajudar melhor. 🙂',
      jaEscolheu: 'Você já selecionou uma opção nesta conversa. 😊',
    },
  },
};

// Configuração usada quando a mensagem vem de um número que não está
// cadastrado ali em cima (troque a chave se quiser apontar pra outra loja)
const CONFIG_LOJA_PADRAO = CONFIG_LOJAS['555199171251'];

// Busca a configuração (mensagens, nome da empresa) da loja dona do número
// que recebeu a mensagem. Cai na padrão se o número não estiver cadastrado.
function pegarConfigLoja(numeroExibicao) {
  return CONFIG_LOJAS[numeroExibicao] || CONFIG_LOJA_PADRAO;
}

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
      numero TEXT NOT NULL,
      nome TEXT,
      ultimo_contato BIGINT
    );
  `);
  // Colunas de controle do menu de botões (adicionadas depois — o IF NOT EXISTS
  // garante que funciona tanto num banco novo quanto num que já existia antes)
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS aguardando_menu BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS opcao_escolhida TEXT;`);
  // Guarda qual dos SEUS números de WhatsApp recebeu as mensagens desse cliente,
  // pra responder pelo número certo quando você tiver mais de um número cadastrado
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS phone_number_id TEXT;`);
  // Número de telefone "de verdade" (ex: 5511912855054), só pra exibir na inbox
  // e deixar fácil identificar qual portal/número atendeu cada cliente
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS numero_empresa_exibicao TEXT;`);

  // ---- MIGRAÇÃO IMPORTANTE ----
  // Antes, cada cliente só podia ter UMA conversa no sistema todo (a chave era
  // só o número do cliente). Isso fazia o mesmo cliente falando com números
  // diferentes (DesejoChic e MultiPrazer) virar uma única conversa bagunçada.
  // Agora a identidade de uma conversa é CLIENTE + NÚMERO DA EMPRESA.
  await pool.query(`ALTER TABLE contatos DROP CONSTRAINT IF EXISTS contatos_pkey;`);
  // Linhas antigas (de antes dessa coluna existir) não têm phone_number_id
  // preenchido — usa o número padrão do .env pra elas não ficarem "órfãs"
  await pool.query(`UPDATE contatos SET phone_number_id = $1 WHERE phone_number_id IS NULL`, [PHONE_NUMBER_ID || 'desconhecido']);
  await pool.query(`ALTER TABLE contatos ALTER COLUMN phone_number_id SET NOT NULL;`);
  await pool.query(`ALTER TABLE contatos ADD PRIMARY KEY (numero, phone_number_id);`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mensagens (
      id SERIAL PRIMARY KEY,
      numero TEXT NOT NULL,
      de TEXT NOT NULL,
      texto TEXT,
      hora BIGINT NOT NULL
    );
  `);
  // Mensagens também precisam saber de qual conversa (cliente + empresa) elas são
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS phone_number_id TEXT;`);
  await pool.query(`UPDATE mensagens SET phone_number_id = $1 WHERE phone_number_id IS NULL`, [PHONE_NUMBER_ID || 'desconhecido']);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_mensagens_numero ON mensagens(numero, phone_number_id);
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      subscription JSONB NOT NULL,
      criado_em BIGINT NOT NULL
    );
  `);
  console.log('Banco de dados pronto.');
}

// Garante que o contato existe (por cliente + número da empresa), atualiza o
// nome e o número de exibição da empresa
async function garantirContato(numero, nome, phoneNumberId, numeroEmpresaExibicao) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  await pool.query(
    `INSERT INTO contatos (numero, phone_number_id, nome, ultimo_contato, numero_empresa_exibicao)
     VALUES ($1, $2, $3, 0, $4)
     ON CONFLICT (numero, phone_number_id) DO UPDATE SET
       nome = COALESCE($3, contatos.nome),
       numero_empresa_exibicao = COALESCE($4, contatos.numero_empresa_exibicao)`,
    [numero, idEmpresa, nome || numero, numeroEmpresaExibicao || null]
  );
}

async function salvarMensagem(numero, phoneNumberId, de, texto) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  await pool.query(
    `INSERT INTO mensagens (numero, phone_number_id, de, texto, hora) VALUES ($1, $2, $3, $4, $5)`,
    [numero, idEmpresa, de, texto, Date.now()]
  );
}

// Busca o estado atual de uma conversa (cliente + número da empresa): quando
// foi o último contato, se o menu está esperando resposta, qual opção já foi
// escolhida, e o número de exibição da empresa
async function pegarEstadoContato(numero, phoneNumberId) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  const r = await pool.query(
    `SELECT ultimo_contato, aguardando_menu, opcao_escolhida, numero_empresa_exibicao
     FROM contatos WHERE numero = $1 AND phone_number_id = $2`,
    [numero, idEmpresa]
  );
  if (!r.rows[0]) return null;
  return {
    ultimoContato: Number(r.rows[0].ultimo_contato),
    aguardandoMenu: r.rows[0].aguardando_menu,
    opcaoEscolhida: r.rows[0].opcao_escolhida,
    numeroEmpresaExibicao: r.rows[0].numero_empresa_exibicao,
  };
}

async function atualizarUltimoContato(numero, phoneNumberId, timestamp) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  await pool.query(
    `UPDATE contatos SET ultimo_contato = $1 WHERE numero = $2 AND phone_number_id = $3`,
    [timestamp, numero, idEmpresa]
  );
}

// Atualiza o estado do menu de botões para uma conversa
async function definirEstadoMenu(numero, phoneNumberId, aguardandoMenu, opcaoEscolhida) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  await pool.query(
    `UPDATE contatos SET aguardando_menu = $1, opcao_escolhida = $2 WHERE numero = $3 AND phone_number_id = $4`,
    [aguardandoMenu, opcaoEscolhida, numero, idEmpresa]
  );
}

// Salva a inscrição de push de um dispositivo (celular/navegador do admin)
async function salvarInscricaoPush(subscription) {
  await pool.query(
    `INSERT INTO push_subscriptions (endpoint, subscription, criado_em)
     VALUES ($1, $2, $3)
     ON CONFLICT (endpoint) DO UPDATE SET subscription = $2`,
    [subscription.endpoint, JSON.stringify(subscription), Date.now()]
  );
}

async function removerInscricaoPush(endpoint) {
  await pool.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [endpoint]);
}

// Manda a notificação push de verdade pra todos os dispositivos inscritos
// (funciona mesmo com o app/aba fechado). Remove inscrições que expiraram.
async function notificarTodosPorPush(payload) {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return;

  const r = await pool.query(`SELECT endpoint, subscription FROM push_subscriptions`);
  const corpo = JSON.stringify(payload);

  for (const linha of r.rows) {
    try {
      await webpush.sendNotification(linha.subscription, corpo);
    } catch (erro) {
      // Código 404/410 = inscrição expirou ou o usuário revogou a permissão
      if (erro.statusCode === 404 || erro.statusCode === 410) {
        await removerInscricaoPush(linha.endpoint);
      } else {
        console.error('Erro ao enviar push para', linha.endpoint, ':', erro.message);
      }
    }
  }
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
    // Qual dos SEUS números de WhatsApp recebeu essa mensagem — isso agora faz
    // parte da IDENTIDADE da conversa (o mesmo cliente pode ter uma conversa
    // separada com cada um dos seus números/lojas)
    const phoneNumberId = value?.metadata?.phone_number_id || PHONE_NUMBER_ID;
    const numeroEmpresaExibicao = value?.metadata?.display_phone_number;

    await garantirContato(numeroCliente, nomeCliente, phoneNumberId, numeroEmpresaExibicao);
    const estado = await pegarEstadoContato(numeroCliente, phoneNumberId);
    const numeroEmpresa = phoneNumberId;
    // Qual loja é essa (DesejoChic, MultiPrazer, etc.) e quais mensagens ela usa
    const configLoja = pegarConfigLoja(numeroEmpresaExibicao || estado?.numeroEmpresaExibicao);
    const msg = configLoja.mensagens;

    // ---- Cliente clicou em um botão do menu (Vendas / Pós-venda / Encerrar) ----
    if (mensagem.type === 'interactive' && mensagem.interactive?.type === 'button_reply') {
      const botaoId = mensagem.interactive.button_reply.id;
      const botaoTitulo = mensagem.interactive.button_reply.title;

      await salvarMensagem(numeroCliente, phoneNumberId, 'cliente', `Selecionou: ${botaoTitulo}`);
      notificarTodosPorPush({
        title: (nomeCliente || numeroCliente) + ' • ' + configLoja.nomeEmpresa,
        body: `Selecionou: ${botaoTitulo}`,
        tag: phoneNumberId + '|' + numeroCliente,
        data: { numero: numeroCliente, phoneNumberId },
      }).catch(erro => console.error('Erro ao notificar por push:', erro));

      // Se já tinha escolhido uma opção nesta conversa, bloqueia, avisa e reenvia o menu
      // (evita que ele clique em vários botões diferentes na mesma conversa)
      if (estado?.opcaoEscolhida) {
        await enviarMensagem(numeroCliente, msg.jaEscolheu, numeroEmpresa);
        await salvarMensagem(numeroCliente, phoneNumberId, 'empresa', msg.jaEscolheu);
        await enviarMenu(numeroCliente, numeroEmpresa, configLoja);
        return;
      }

      await atualizarUltimoContato(numeroCliente, phoneNumberId, Date.now());
      await definirEstadoMenu(numeroCliente, phoneNumberId, false, botaoId);
      await tratarBotaoClicado(numeroCliente, phoneNumberId, botaoId, numeroEmpresa, configLoja);
      return;
    }

    // ---- Mensagem de texto normal ----
    const textoRecebido = mensagem.text?.body || '[mensagem sem texto: ' + mensagem.type + ']';
    await salvarMensagem(numeroCliente, phoneNumberId, 'cliente', textoRecebido);
    notificarTodosPorPush({
      title: (nomeCliente || numeroCliente) + ' • ' + configLoja.nomeEmpresa,
      body: textoRecebido,
      tag: phoneNumberId + '|' + numeroCliente,
      data: { numero: numeroCliente, phoneNumberId },
    }).catch(erro => console.error('Erro ao notificar por push:', erro));

    // O menu foi enviado e o cliente digitou algo em vez de clicar num botão
    if (estado?.aguardandoMenu && !estado?.opcaoEscolhida) {
      await atualizarUltimoContato(numeroCliente, phoneNumberId, Date.now());
      await enviarMensagem(numeroCliente, msg.naoEntendi, numeroEmpresa);
      await salvarMensagem(numeroCliente, phoneNumberId, 'empresa', msg.naoEntendi);
      await enviarMenu(numeroCliente, numeroEmpresa, configLoja);
      return;
    }

    // Lógica da saudação automática
    const agora = Date.now();
    const horasDesdeUltimoContato = estado?.ultimoContato ? (agora - estado.ultimoContato) / (1000 * 60 * 60) : Infinity;
    await atualizarUltimoContato(numeroCliente, phoneNumberId, agora);

    if (horasDesdeUltimoContato >= HORAS_PARA_RESETAR) {
      await enviarMensagem(numeroCliente, msg.boasVindas, numeroEmpresa);
      await salvarMensagem(numeroCliente, phoneNumberId, 'empresa', msg.boasVindas);
      await enviarMenu(numeroCliente, numeroEmpresa, configLoja);
    }
  } catch (erro) {
    console.error('Erro ao processar mensagem:', erro);
  }
});

// Envia o menu de botões (Vendas / Pós-venda / Encerrar) e marca que está
// esperando o cliente escolher uma opção
async function enviarMenu(numero, numeroEmpresa, configLoja) {
  await enviarBotoes(numero, configLoja.mensagens.menu, [
    { id: 'vendas', titulo: 'Vendas' },
    { id: 'pos_venda', titulo: 'Pós-venda' },
    { id: 'encerrar', titulo: 'Encerrar atendimento' },
  ], numeroEmpresa);
  await salvarMensagem(numero, numeroEmpresa, 'empresa', '[Menu enviado: Vendas / Pós-venda / Encerrar atendimento]');
  await definirEstadoMenu(numero, numeroEmpresa, true, null);
}

// Decide o que responder quando o cliente clica em um botão do menu
async function tratarBotaoClicado(numero, phoneNumberId, botaoId, numeroEmpresa, configLoja) {
  const msg = configLoja.mensagens;
  let resposta;

  switch (botaoId) {
    case 'vendas':
      resposta = msg.vendas;
      break;
    case 'pos_venda':
      resposta = msg.posVenda;
      break;
    case 'encerrar':
      resposta = msg.encerramento;
      // Reseta o controle de 24h: se o cliente escrever de novo, é tratado como conversa nova
      await pool.query(`UPDATE contatos SET ultimo_contato = 0 WHERE numero = $1 AND phone_number_id = $2`, [numero, phoneNumberId]);
      break;
    default:
      resposta = msg.naoEntendi;
  }

  await enviarMensagem(numero, resposta, numeroEmpresa);
  await salvarMensagem(numero, phoneNumberId, 'empresa', resposta);
}

// ==========================================
// Funções que chamam a API da Meta para enviar mensagens
// ==========================================
async function enviarMensagem(para, texto, numeroEmpresa) {
  const url = `https://graph.facebook.com/v20.0/${numeroEmpresa || PHONE_NUMBER_ID}/messages`;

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
async function enviarBotoes(para, corpo, botoes, numeroEmpresa) {
  const url = `https://graph.facebook.com/v20.0/${numeroEmpresa || PHONE_NUMBER_ID}/messages`;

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
// Devolve a chave pública VAPID, pra o navegador poder se inscrever no push
// Registra um número de telefone na Cloud API (etapa técnica que às vezes
// fica pendente mesmo depois do número já estar verificado por SMS).
// Chama isso UMA VEZ por número, quando o WhatsApp Manager mostrar "Pendente"
// com o aviso de "registre este número usando a API de registro".
app.post('/api/registrar-numero', checarSenha, async (req, res) => {
  const { phoneNumberId, pin } = req.body;
  if (!phoneNumberId || !pin) {
    return res.status(400).json({ erro: 'Preencha phoneNumberId e pin (6 dígitos)' });
  }

  try {
    const resposta = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/register`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
    });
    const dados = await resposta.json();
    if (!resposta.ok) {
      console.error('Erro ao registrar número:', dados);
      return res.status(500).json({ erro: dados.error?.message || 'Falha ao registrar número', detalhes: dados });
    }
    res.json(dados);
  } catch (erro) {
    console.error('Erro ao registrar número:', erro);
    res.status(500).json({ erro: 'Falha ao registrar número' });
  }
});

app.get('/api/push-chave-publica', checarSenha, (req, res) => {
  if (!VAPID_PUBLIC_KEY) {
    return res.status(500).json({ erro: 'Push não configurado no servidor' });
  }
  res.json({ chave: VAPID_PUBLIC_KEY });
});

// Registra a inscrição de push de um dispositivo
app.post('/api/push-inscrever', checarSenha, async (req, res) => {
  try {
    await salvarInscricaoPush(req.body);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao salvar inscrição de push:', erro);
    res.status(500).json({ erro: 'Falha ao salvar inscrição' });
  }
});

// Remove a inscrição de push de um dispositivo (ex: usuário desativou)
app.post('/api/push-desinscrever', checarSenha, async (req, res) => {
  try {
    if (req.body.endpoint) await removerInscricaoPush(req.body.endpoint);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao remover inscrição de push:', erro);
    res.status(500).json({ erro: 'Falha ao remover inscrição' });
  }
});

app.get('/api/conversas', checarSenha, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT c.numero, c.phone_number_id, c.nome, c.ultimo_contato, c.aguardando_menu, c.numero_empresa_exibicao,
             m.texto AS ultima_mensagem,
             m.hora AS ultima_hora,
             m.de AS ultimo_remetente,
             (SELECT COUNT(*) FROM mensagens WHERE numero = c.numero AND phone_number_id = c.phone_number_id) AS total_mensagens
      FROM contatos c
      LEFT JOIN LATERAL (
        SELECT texto, hora, de FROM mensagens
        WHERE numero = c.numero AND phone_number_id = c.phone_number_id
        ORDER BY hora DESC
        LIMIT 1
      ) m ON true
      ORDER BY m.hora DESC NULLS LAST
    `);

    const lista = r.rows.map(row => {
      const totalMensagens = Number(row.total_mensagens);
      const finalizado = Number(row.ultimo_contato) === 0 && totalMensagens > 0;
      return {
        numero: row.numero,
        phoneNumberId: row.phone_number_id,
        nome: row.nome,
        ultimaMensagem: row.ultima_mensagem || '',
        ultimaHora: row.ultima_hora ? Number(row.ultima_hora) : 0,
        ultimoRemetente: row.ultimo_remetente || null,
        totalMensagens,
        finalizado,
        aguardandoMenu: !finalizado && row.aguardando_menu,
        portal: row.numero_empresa_exibicao || 'Não identificado',
      };
    });

    res.json(lista);
  } catch (erro) {
    console.error('Erro ao listar conversas:', erro);
    res.status(500).json({ erro: 'Erro ao consultar o banco' });
  }
});

// Mostra o histórico de uma conversa específica (cliente + número da empresa)
app.get('/api/conversas/:phoneNumberId/:numero', checarSenha, async (req, res) => {
  try {
    const { numero, phoneNumberId } = req.params;
    const contato = await pool.query(
      `SELECT nome, ultimo_contato FROM contatos WHERE numero = $1 AND phone_number_id = $2`,
      [numero, phoneNumberId]
    );
    if (contato.rows.length === 0) {
      return res.status(404).json({ erro: 'Conversa não encontrada' });
    }

    const msgs = await pool.query(
      `SELECT de, texto, hora FROM mensagens WHERE numero = $1 AND phone_number_id = $2 ORDER BY hora ASC`,
      [numero, phoneNumberId]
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

// Envia uma resposta manual para uma conversa (cliente + número da empresa)
app.post('/api/enviar', checarSenha, async (req, res) => {
  const { numero, phoneNumberId, texto } = req.body;
  if (!numero || !texto) {
    return res.status(400).json({ erro: 'Preencha número e texto' });
  }

  const numeroEmpresa = phoneNumberId || PHONE_NUMBER_ID;

  try {
    await enviarMensagem(numero, texto, numeroEmpresa);
    await garantirContato(numero, null, numeroEmpresa, null);
    await salvarMensagem(numero, numeroEmpresa, 'empresa', texto);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao enviar mensagem manual:', erro);
    res.status(500).json({ erro: 'Falha ao enviar mensagem' });
  }
});

// Finaliza o atendimento de uma conversa: reseta o "último contato" pra que,
// se o cliente escrever de novo, o sistema trate como conversa nova e
// mande a saudação automática outra vez. O histórico de mensagens é mantido.
app.post('/api/conversas/:phoneNumberId/:numero/finalizar', checarSenha, async (req, res) => {
  const { numero, phoneNumberId } = req.params;

  try {
    const r = await pool.query(
      `UPDATE contatos SET ultimo_contato = 0, aguardando_menu = false, opcao_escolhida = NULL
       WHERE numero = $1 AND phone_number_id = $2`,
      [numero, phoneNumberId]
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

// ==========================================
// Arquivos do PWA — permitem "instalar" a inbox como um app no celular
// (Adicionar à tela inicial), com ícone e abrindo em tela cheia.
// ==========================================
app.get('/manifest.json', (req, res) => {
  res.json({
    name: 'Inbox WhatsApp',
    short_name: 'Inbox',
    start_url: '/inbox',
    scope: '/',
    display: 'standalone',
    background_color: '#075E54',
    theme_color: '#075E54',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
    ],
  });
});

// Ícone simples (balão de conversa verde) usado no manifest e na tela inicial
app.get('/icon.svg', (req, res) => {
  res.type('image/svg+xml').send(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" rx="96" fill="#075E54"/>
      <path fill="#25D366" d="M256 96c-88.4 0-160 65.4-160 146 0 45 22.9 85.3 59 111.8L140 416l72.8-33.7c13.9 3 28.5 4.6 43.2 4.6 88.4 0 160-65.4 160-146S344.4 96 256 96z"/>
      <circle cx="196" cy="238" r="20" fill="#075E54"/>
      <circle cx="256" cy="238" r="20" fill="#075E54"/>
      <circle cx="316" cy="238" r="20" fill="#075E54"/>
    </svg>
  `);
});

// Service worker mínimo — só existe pra satisfazer o requisito do navegador
// de "isso pode ser instalado como app". Não faz cache de nada.
app.get('/sw.js', (req, res) => {
  res.type('application/javascript').send(`
    self.addEventListener('install', () => self.skipWaiting());
    self.addEventListener('activate', () => self.clients.claim());
    self.addEventListener('fetch', () => {}); // sem cache offline por enquanto

    // Notificação push de verdade — chega mesmo com o app/aba fechado
    self.addEventListener('push', (event) => {
      let dados = {};
      try { dados = event.data ? event.data.json() : {}; } catch (e) { /* ignora payload inválido */ }

      event.waitUntil(
        self.registration.showNotification(dados.title || 'Nova mensagem', {
          body: dados.body || '',
          icon: '/icon.svg',
          badge: '/icon.svg',
          tag: dados.tag,
          renotify: true,
          vibrate: [200, 100, 200],
          data: dados.data || {},
        })
      );
    });

    // Ao tocar na notificação, abre (ou foca) a aba da inbox
    self.addEventListener('notificationclick', (event) => {
      event.notification.close();
      event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
          for (const cliente of lista) {
            if (cliente.url.includes('/inbox') && 'focus' in cliente) return cliente.focus();
          }
          if (self.clients.openWindow) return self.clients.openWindow('/inbox');
        })
      );
    });
  `);
});

const PAGINA_INBOX = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Inbox - DesejoChic</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="manifest" href="/manifest.json">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon.svg">
<meta name="theme-color" content="#075E54">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Inbox">
<style>
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body { font-family: -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; background: #f0f2f5; overscroll-behavior: none; }
  #login { max-width: 320px; margin: 100px auto; background: white; padding: 24px; border-radius: 8px; box-shadow: 0 1px 4px rgba(0,0,0,0.15); }
  #login input { width: 100%; padding: 10px; margin: 8px 0; border: 1px solid #ccc; border-radius: 6px; font-size: 16px; }
  #login button { width: 100%; padding: 10px; background: #25D366; color: white; border: none; border-radius: 6px; font-size: 15px; cursor: pointer; }
  #app { display: none; height: 100vh; height: 100dvh; }
  .container { display: flex; height: 100vh; height: 100dvh; }
  .sidebar { width: 320px; background: white; border-right: 1px solid #e0e0e0; overflow-y: auto; display: flex; flex-direction: column; flex-shrink: 0; }
  .sidebar h2 { padding: 16px; margin: 0; background: #075E54; color: white; font-size: 18px; }
  .seletor-portal { padding: 10px 12px; border-bottom: 1px solid #f0f0f0; }
  .seletor-portal select { width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid #ccc; font-size: 13px; background: #f7f7f7; }
  .btn-notificacoes { margin: 0 12px 10px 12px; padding: 8px 10px; border-radius: 8px; border: 1px solid #cfe9d8; background: #f0fdf4; color: #075E54; font-size: 12px; font-weight: 600; cursor: pointer; text-align: center; }
  .btn-notificacoes:hover { background: #e3fbe9; }
  .btn-notificacoes.ativado { display: none; }
  .abas-status { display: flex; gap: 6px; padding: 10px 12px; border-bottom: 1px solid #f0f0f0; }
  .aba-status { flex: 1; text-align: center; padding: 7px 4px; border-radius: 16px; font-size: 12px; font-weight: 600; cursor: pointer; background: #f0f2f5; color: #667781; white-space: nowrap; }
  .aba-status.ativa { background: #075E54; color: white; }
  .lista-conversas-scroll { flex: 1; overflow-y: auto; }
  .conversa-item { padding: 12px 16px; border-bottom: 1px solid #f0f0f0; cursor: pointer; }
  .conversa-item:hover { background: #f5f5f5; }
  .conversa-item.ativa { background: #e9edef; }
  .conversa-item .nome { font-weight: 600; font-size: 14px; }
  .conversa-item .preview { font-size: 13px; color: #667781; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .conversa-item .portal-tag { font-size: 11px; color: #075E54; background: #d9fdd3; display: inline-block; padding: 1px 8px; border-radius: 8px; margin-top: 4px; }
  .chat { flex: 1; display: flex; flex-direction: column; background: #efeae2; min-width: 0; height: 100%; }
  .chat-header { padding: 14px 16px; background: #075E54; color: white; font-weight: 600; display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
  .chat-header .nome-cliente { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chat-header .btn-voltar { display: none; background: none; border: none; color: white; font-size: 22px; cursor: pointer; padding: 0 4px 0 0; line-height: 1; }
  .chat-header .btn-finalizar { background: #ffffff22; border: 1px solid #ffffff55; color: white; padding: 6px 12px; border-radius: 16px; font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; flex-shrink: 0; }
  .chat-header .btn-finalizar:hover { background: #ffffff3a; }
  .mensagens { flex: 1; overflow-y: auto; padding: 16px; -webkit-overflow-scrolling: touch; }
  .msg { max-width: 65%; padding: 8px 12px; border-radius: 8px; margin-bottom: 8px; font-size: 14px; white-space: pre-wrap; word-wrap: break-word; }
  .msg.cliente { background: white; margin-right: auto; }
  .msg.empresa { background: #d9fdd3; margin-left: auto; }
  .msg .hora { font-size: 11px; color: #999; margin-top: 4px; text-align: right; }
  .enviar-area { display: flex; align-items: center; padding: 10px; background: #f0f2f5; gap: 8px; flex-shrink: 0; position: sticky; bottom: 0; }
  .enviar-area input { flex: 1; padding: 10px 14px; border-radius: 20px; border: 1px solid #ccc; font-size: 16px; min-width: 0; }
  .enviar-area button { padding: 10px 20px; background: #25D366; color: white; border: none; border-radius: 20px; cursor: pointer; flex-shrink: 0; }
  .btn-emoji { background: none; border: none; font-size: 22px; cursor: pointer; padding: 0 2px; flex-shrink: 0; line-height: 1; }
  .painel-emoji { position: absolute; bottom: 62px; right: 10px; background: white; border: 1px solid #ddd; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.15); padding: 8px; display: none; grid-template-columns: repeat(6, 1fr); gap: 4px; z-index: 20; }
  .painel-emoji.aberto { display: grid; }
  .painel-emoji span { font-size: 22px; cursor: pointer; text-align: center; padding: 4px; border-radius: 6px; }
  .painel-emoji span:hover { background: #f0f2f5; }
  .vazio { padding: 40px; text-align: center; color: #999; }
  .erro { color: #d32f2f; font-size: 13px; margin-top: 6px; }
  .badge-finalizado { text-align: center; margin: 12px auto; padding: 6px 14px; background: #d9fdd3; color: #075E54; border-radius: 12px; font-size: 12px; font-weight: 600; width: fit-content; }

  /* ---- Mobile: lista e chat ocupam a tela inteira, um de cada vez ---- */
  @media (max-width: 768px) {
    .container { position: relative; overflow: hidden; }
    .sidebar { width: 100%; position: absolute; inset: 0; z-index: 1; transition: transform 0.2s ease; }
    .chat { width: 100%; position: absolute; inset: 0; z-index: 2; transform: translateX(100%); transition: transform 0.2s ease; }
    .container.mostrando-chat .sidebar { transform: translateX(-100%); }
    .container.mostrando-chat .chat { transform: translateX(0); }
    .chat-header .btn-voltar { display: block; }
  }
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
      <h2>Conversas - <span id="nomeLojaAtual">Todos os números</span></h2>
      <div class="seletor-portal">
        <select id="seletorPortal" onchange="renderizarLista()">
          <option value="todos">Todos os números</option>
        </select>
      </div>
      <button id="btnNotificacoes" class="btn-notificacoes" onclick="pedirPermissaoNotificacao()">🔔 Ativar notificações</button>
      <div class="abas-status">
        <div class="aba-status ativa" data-aba="entrada" onclick="mudarAba('entrada')">Entrada <span id="contagemEntrada"></span></div>
        <div class="aba-status" data-aba="esperando" onclick="mudarAba('esperando')">Esperando <span id="contagemEsperando"></span></div>
        <div class="aba-status" data-aba="finalizados" onclick="mudarAba('finalizados')">Finalizados <span id="contagemFinalizados"></span></div>
      </div>
      <div class="lista-conversas-scroll" id="listaConversas"></div>
    </div>
    <div class="chat">
      <div id="chatVazio" class="vazio">Selecione uma conversa à esquerda</div>
      <div id="chatAberto" style="display:none; flex:1; display:flex; flex-direction:column; min-height:0;">
        <div class="chat-header">
          <button class="btn-voltar" onclick="fecharConversaMobile()">‹</button>
          <span id="chatNome" class="nome-cliente"></span>
          <button class="btn-finalizar" onclick="finalizarAtendimento()">Finalizar atendimento</button>
        </div>
        <div class="mensagens" id="mensagensArea"></div>
        <div style="position:relative;">
          <div class="painel-emoji" id="painelEmoji"></div>
          <div class="enviar-area">
            <button class="btn-emoji" onclick="alternarPainelEmoji()">😊</button>
            <input type="text" id="textoResposta" placeholder="Digite uma mensagem" onkeydown="if(event.key==='Enter') enviarResposta()">
            <button onclick="enviarResposta()">Enviar</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>

<script>
// Mapa número -> nome da loja, gerado automaticamente a partir da CONFIG_LOJAS
// lá no topo do arquivo (é só editar lá que aparece atualizado aqui também)
const NOMES_LOJAS = ${JSON.stringify(
  Object.fromEntries(Object.entries(CONFIG_LOJAS).map(([numero, cfg]) => [numero, cfg.nomeEmpresa]))
)};

let senha = '';
let numeroAtivo = null;
let phoneNumberIdAtivo = null;
let ultimaLista = [];
let abaAtiva = 'entrada';
let primeiroCarregamento = true;
const ultimaHoraConhecida = new Map(); // "phoneNumberId|numero" -> ultimaHora já vista

// Registra o service worker (necessário pra poder "instalar" a inbox como app)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Toca um "ding" curto usando Web Audio (não depende de nenhum arquivo de som)
function tocarSomNotificacao() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.3);
    });
  } catch (e) { /* navegador não suporta, ignora */ }
}

function atualizarBotaoNotificacao() {
  const btn = document.getElementById('btnNotificacoes');
  if (!('Notification' in window)) {
    btn.style.display = 'none';
    return;
  }
  btn.classList.toggle('ativado', Notification.permission === 'granted');
}

function pedirPermissaoNotificacao() {
  if (!('Notification' in window)) {
    alert('Seu navegador não suporta notificações.');
    return;
  }
  Notification.requestPermission().then(permissao => {
    atualizarBotaoNotificacao();
    if (permissao === 'granted') inscreverPush();
  });
}

// Converte a chave pública VAPID (base64) pro formato que o navegador espera
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

let pushAtivo = false;

// Inscreve este dispositivo pra receber notificações push de verdade,
// que chegam mesmo com o app/aba fechado
function inscreverPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    console.warn('Este navegador não suporta push de verdade — só notificação com o app aberto.');
    return;
  }

  fetch('/api/push-chave-publica', { headers: { 'x-admin-password': senha } })
    .then(r => r.json())
    .then(dados => navigator.serviceWorker.ready.then(reg =>
      reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(dados.chave),
      })
    ))
    .then(subscription => fetch('/api/push-inscrever', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
      body: JSON.stringify(subscription),
    }))
    .then(() => {
      pushAtivo = true;
      console.log('Inscrito em notificações push de verdade (funciona com o app fechado).');
    })
    .catch(erro => console.error('Erro ao se inscrever em push:', erro));
}

// Compara a lista nova com a última vista e toca som / notifica quando um
// CLIENTE (não você) manda mensagem nova numa conversa
function checarMensagensNovas(lista) {
  let temMensagemNova = false;

  lista.forEach(c => {
    const chave = c.phoneNumberId + '|' + c.numero;
    const horaAnterior = ultimaHoraConhecida.get(chave);
    const ehNova = horaAnterior !== undefined && c.ultimaHora > horaAnterior;

    if (!primeiroCarregamento && ehNova && c.ultimoRemetente === 'cliente') {
      temMensagemNova = true;
      mostrarNotificacaoBanner(c);
    }

    ultimaHoraConhecida.set(chave, c.ultimaHora);
  });

  if (temMensagemNova) tocarSomNotificacao();
  primeiroCarregamento = false;
}

// Mostra a notificação via service worker — isso é o que dá o visual de
// "banner" de verdade (com ícone, na central de notificações do celular),
// em vez de um alerta simples só dentro do navegador
function mostrarNotificacaoBanner(c) {
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    console.warn('Notificação não mostrada: permissão não concedida.');
    return;
  }
  // Se o push de verdade já está ativo, o servidor mesmo vai mandar a
  // notificação — evita mostrar duas (uma daqui, outra do push)
  if (pushAtivo) return;

  const titulo = c.nome + ' • ' + (NOMES_LOJAS[c.portal] || c.portal);
  const opcoes = {
    body: c.ultimaMensagem,
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: c.phoneNumberId + '|' + c.numero, // agrupa notificações da mesma conversa
    renotify: true,
    vibrate: [200, 100, 200],
    data: { numero: c.numero, phoneNumberId: c.phoneNumberId },
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then(reg => reg.showNotification(titulo, opcoes))
      .then(() => console.log('Notificação enviada via service worker.'))
      .catch(erro => {
        console.error('Falha ao notificar via service worker, tentando direto:', erro);
        try { new Notification(titulo, opcoes); } catch (e) { console.error('Falha também no modo direto:', e); }
      });
  } else {
    new Notification(titulo, opcoes);
  }
}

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
      atualizarBotaoNotificacao();
      if ('Notification' in window && Notification.permission === 'granted') inscreverPush();
      carregarConversas();
      setInterval(carregarConversas, 5000); // atualiza a lista a cada 5s
    })
    .catch(erro => {
      document.getElementById('erroLogin').textContent = erro.message;
    });
}

function mudarAba(aba) {
  abaAtiva = aba;
  document.querySelectorAll('.aba-status').forEach(el => {
    el.classList.toggle('ativa', el.dataset.aba === aba);
  });
  renderizarLista();
}

function carregarConversas() {
  fetch('/api/conversas', { headers: { 'x-admin-password': senha } })
    .then(r => r.json())
    .then(lista => {
      ultimaLista = lista;
      checarMensagensNovas(lista);
      atualizarSeletorPortal();
      renderizarLista();
      if (numeroAtivo) atualizarMensagensSeAberta();
    });
}

// Mantém as opções do seletor de portal atualizadas com os números que já
// receberam mensagem, sem perder a opção selecionada no momento
function atualizarSeletorPortal() {
  const select = document.getElementById('seletorPortal');
  const selecionadoAntes = select.value || 'todos';
  const portais = [...new Set(ultimaLista.map(c => c.portal))].sort();

  select.innerHTML = '<option value="todos">Todos os números</option>' +
    portais.map(p => '<option value="' + escapeHtml(p) + '">' + escapeHtml(NOMES_LOJAS[p] || p) + '</option>').join('');

  if ([...select.options].some(o => o.value === selecionadoAntes)) {
    select.value = selecionadoAntes;
  }
}

function renderizarLista() {
  const portalSelecionado = document.getElementById('seletorPortal').value || 'todos';
  const listaDoPortal = portalSelecionado === 'todos'
    ? ultimaLista
    : ultimaLista.filter(c => c.portal === portalSelecionado);

  document.getElementById('nomeLojaAtual').textContent = portalSelecionado === 'todos'
    ? 'Todos os números'
    : (NOMES_LOJAS[portalSelecionado] || portalSelecionado);

  const entrada = listaDoPortal.filter(c => !c.finalizado && !c.aguardandoMenu);
  const esperando = listaDoPortal.filter(c => !c.finalizado && c.aguardandoMenu);
  const finalizados = listaDoPortal.filter(c => c.finalizado);

  document.getElementById('contagemEntrada').textContent = entrada.length || '';
  document.getElementById('contagemEsperando').textContent = esperando.length || '';
  document.getElementById('contagemFinalizados').textContent = finalizados.length || '';

  const mapa = { entrada, esperando, finalizados };
  const listaFiltrada = mapa[abaAtiva] || [];

  const container = document.getElementById('listaConversas');
  container.innerHTML = '';

  if (listaFiltrada.length === 0) {
    container.innerHTML = '<div class="vazio" style="padding:24px 16px;">Nenhuma conversa aqui</div>';
    return;
  }

  listaFiltrada.forEach(c => {
    const div = document.createElement('div');
    const estaAtiva = c.numero === numeroAtivo && c.phoneNumberId === phoneNumberIdAtivo;
    div.className = 'conversa-item' + (estaAtiva ? ' ativa' : '');
    div.onclick = () => abrirConversa(c.numero, c.phoneNumberId, c.nome);
    div.innerHTML = '<div class="nome">' + escapeHtml(c.nome) + '</div>' +
      '<div class="preview">' + escapeHtml(c.ultimaMensagem) + '</div>' +
      (portalSelecionado === 'todos' ? '<div class="portal-tag">' + escapeHtml(NOMES_LOJAS[c.portal] || c.portal) + '</div>' : '');
    container.appendChild(div);
  });
}

function abrirConversa(numero, phoneNumberId, nome) {
  numeroAtivo = numero;
  phoneNumberIdAtivo = phoneNumberId;
  document.getElementById('chatVazio').style.display = 'none';
  document.getElementById('chatAberto').style.display = 'flex';
  document.getElementById('chatNome').textContent = nome + ' (' + numero + ')';
  document.querySelector('.container').classList.add('mostrando-chat'); // mobile: mostra a tela do chat
  carregarConversas();
  atualizarMensagensSeAberta();
}

// Mobile: volta pra lista de conversas sem perder a conversa selecionada
function fecharConversaMobile() {
  document.querySelector('.container').classList.remove('mostrando-chat');
}

function atualizarMensagensSeAberta() {
  if (!numeroAtivo || !phoneNumberIdAtivo) return;
  fetch('/api/conversas/' + encodeURIComponent(phoneNumberIdAtivo) + '/' + encodeURIComponent(numeroAtivo), { headers: { 'x-admin-password': senha } })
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

// ---- Seletor de emoji simples ----
const EMOJIS_COMUNS = ['😀','😂','😊','😍','👍','🙏','❤️','🎉','😉','😢','😮','🔥','✅','❌','⏰','📦','💳','🙌','😅','🤔'];

function alternarPainelEmoji() {
  const painel = document.getElementById('painelEmoji');
  if (!painel.classList.contains('aberto') && painel.innerHTML === '') {
    EMOJIS_COMUNS.forEach(e => {
      const span = document.createElement('span');
      span.textContent = e;
      span.onclick = () => inserirEmoji(e);
      painel.appendChild(span);
    });
  }
  painel.classList.toggle('aberto');
}

function inserirEmoji(emoji) {
  const input = document.getElementById('textoResposta');
  input.value += emoji;
  input.focus();
}

function enviarResposta() {
  const input = document.getElementById('textoResposta');
  const texto = input.value.trim();
  if (!texto || !numeroAtivo || !phoneNumberIdAtivo) return;
  document.getElementById('painelEmoji').classList.remove('aberto');

  fetch('/api/enviar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
    body: JSON.stringify({ numero: numeroAtivo, phoneNumberId: phoneNumberIdAtivo, texto }),
  })
    .then(r => r.json())
    .then(() => {
      input.value = '';
      atualizarMensagensSeAberta();
    })
    .catch(() => alert('Erro ao enviar mensagem'));
}

function finalizarAtendimento() {
  if (!numeroAtivo || !phoneNumberIdAtivo) return;
  if (!confirm('Finalizar este atendimento? Da próxima vez que esse cliente escrever, ele vai receber a mensagem de boas-vindas de novo, como se fosse uma conversa nova.')) {
    return;
  }

  fetch('/api/conversas/' + encodeURIComponent(phoneNumberIdAtivo) + '/' + encodeURIComponent(numeroAtivo) + '/finalizar', {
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
