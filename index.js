// Webhook do WhatsApp - Resposta automática de boas-vindas + Inbox simples
// DesejoChic / MultiPrazer / Satisfeel / Homem Alfa
// Agora com as conversas salvas em um banco Postgres (não some quando o servidor reinicia)
// E com suporte a envio/recebimento de fotos, vídeos, áudios e documentos

const express = require('express');
const { Pool } = require('pg');
const webpush = require('web-push');
const multer = require('multer');
const app = express();
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 16 * 1024 * 1024 } }); // até 16MB

app.set('trust proxy', 1);

// ==========================================
// CONFIGURAÇÕES
// ==========================================
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'meu_token_secreto_123';
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'troque_esta_senha';
const DATABASE_URL = process.env.DATABASE_URL;

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails('mailto:contato@desejochic.com.br', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
} else {
  console.error('ATENÇÃO: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY não configuradas. Notificações push não vão funcionar.');
}

function validarLimitesMenuTexto(configLojas) {
  const LIMITE_TITULO_LINHA = 24;
  const LIMITE_TEXTO_BOTAO = 20;
  let encontrouProblema = false;

  for (const [numero, config] of Object.entries(configLojas)) {
    if (!config.menuTexto) continue;

    for (const [idNo, no] of Object.entries(config.menuTexto)) {
      if (no.botao && no.botao.length > LIMITE_TEXTO_BOTAO) {
        encontrouProblema = true;
        console.error(
          `[VALIDAÇÃO MENU] ${config.nomeEmpresa} (${numero}) > nó "${idNo}": texto do botão "${no.botao}" tem ${no.botao.length} caracteres (limite: ${LIMITE_TEXTO_BOTAO}).`
        );
      }
      (no.linhas || []).forEach(linha => {
        if (linha.titulo && linha.titulo.length > LIMITE_TITULO_LINHA) {
          encontrouProblema = true;
          console.error(
            `[VALIDAÇÃO MENU] ${config.nomeEmpresa} (${numero}) > nó "${idNo}": título "${linha.titulo}" tem ${linha.titulo.length} caracteres (limite: ${LIMITE_TITULO_LINHA}). A lista inteira desse nó vai falhar ao enviar!`
          );
        }
      });
    }
  }

  if (!encontrouProblema) {
    console.log('[VALIDAÇÃO MENU] Todos os títulos de lista estão dentro do limite. ✅');
  }
}

const CONFIG_LOJAS = {
  '555199171251': {
    nomeEmpresa: 'DesejoChic',
    tipoFluxo: 'texto',
    mensagens: {
      boasVindas: `Olá! 😊 Obrigada por entrar em contato com a DesejoChic.

Atendimento: segunda à sexta, das 10h às 17h.`,
      menu: 'Como podemos te ajudar hoje?',
      vendas: 'Por favor, deixe sua mensagem abaixo que, assim que possível, um de nossos atendentes irá lhe retornar! *Tempo médio de resposta: 1-4h úteis*',
      posVenda: 'Para que possamos lhe dar um melhor atendimento, por favor, entre em contato pelo nosso e-mail de suporte: sac@desejochic.com.br\n\nOu preencha o formulário abaixo:\nhttps://www.desejochic.com.br/suporte-ao-cliente/',
      encerramento: 'Tudo bem, atendimento encerrado por aqui. Se precisar de algo, é só chamar de novo! 😊',
      naoEntendi: 'Não entendi, por favor, clique em um dos botões acima pra eu te ajudar melhor. 🙂',
      jaEscolheu: 'Você já selecionou uma opção nesta conversa. 😊',
    },
    menuTexto: {
      raiz: {
        corpo: `Olá! Eu sou a Chic, assistente virtual da DesejoChic 💜

Na nossa loja você encontra produtos originais, exclusivos e sigilo total em cada detalhe!

Escolha uma opção para prosseguir:`,
        corpoRepetido: 'Posso te ajudar com mais alguma coisa? Escolha uma opção:',
        botao: 'Ver opções',
        linhas: [
          { id: 'pedido', titulo: '🛍️ Vendas/Dúvidas' },
          { id: 'posvenda', titulo: '📦 Pós-venda' },
          { id: 'entrega', titulo: '🚚 Motoboy e retirada' },
          { id: 'duvidas', titulo: '❓ Dúvidas frequentes' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          pedido: { ir: 'pedido' },
          posvenda: {
            texto: `Para pedidos já finalizados, por favor, envie um e-mail para sac@desejochic.com.br com o número do seu pedido e uma descrição sobre a questão`,
            ir: 'livre',
          },
          entrega: {
            texto: `Atendemos todos os bairros de Porto Alegre através do motoboy, ou se preferir, você também pode retirar seu pedido em nossa loja! Todos os pedidos devem ser previamente realizados e pagos através do nosso site.

https://www.desejochic.com.br/entrega-expressa-motoboy/

Após a aprovação do pagamento nossos atendentes irão entrar em contato para combinar o horário e a data da entrega/retirada`,
            ir: 'raiz',
          },
          duvidas: { ir: 'duvidas' },
          finalizar: { especial: 'finalizar' },
        },
      },

      pedido: {
        corpo: 'Como você prefere prosseguir?',
        corpoRepetido: 'Deseja falar sobre algo a mais?',
        botao: 'Ver opções',
        linhas: [
          { id: 'catalogo', titulo: '🛒 Realizar Compra' },
          { id: 'buscar', titulo: '🔍 Recomendações' },
          { id: 'duvida_produto', titulo: '💬 Dúvida sobre produto' },
          { id: 'outra_duvida', titulo: '💬 Outra dúvida' },
          { id: 'menu_inicial', titulo: '🔙 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          catalogo: {
            texto: `Todas as compras são realizadas exclusivamente através do nosso site: www.desejochic.com.br.
Lá você vê fotos, opções, preços e confere nosso catálogo completo. E finaliza sua compra com total segurança e discrição!`,
            ir: 'pedido',
          },
          buscar: {
            texto: `Me conte em poucas palavras o que você procura 
(tipo de produto, uso, preferência de cor/tamanho, etc).

Assim um dos nossos atendentes vai te responder com sugestões ideais para você! 
Tempo de resposta médio: 1-4 horas úteis.`,
            ir: 'livre',
          },
          duvida_produto: {
            texto: `Claro! Para te ajudar melhor, por favor, me envie:

- Nome ou link do produto
- Sua dúvida (Exemplo: funcionamento, tamanho, material, bateria, etc.)

Um de nossos atendentes retornará sua mensagem em até 1-4 horas úteis.`,
            ir: 'livre',
          },
          outra_duvida: {
            texto: `Me conte brevemente sua dúvida que assim um dos nossos atendentes vai te responder assim que possível!
Tempo de resposta médio: 1-4 horas úteis.`,
            ir: 'livre',
          },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },

      duvidas: {
        corpo: 'Sobre o que você gostaria de saber?',
        corpoRepetido: 'Ficou com alguma dúvida?',
        botao: 'Ver opções',
        linhas: [
          { id: 'embalagem', titulo: '📦 Embalagem discreta' },
          { id: 'pagamento', titulo: '💳 Pagamento' },
          { id: 'frete', titulo: '🚚 Prazo e frete' },
          { id: 'trocas', titulo: '🔄 Trocas/devoluções' },
          { id: 'menu_inicial', titulo: '🔙 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          embalagem: {
            texto: `Sua privacidade é nossa prioridade, por isso enviamos nossos pedidos em embalagem neutra, sem qualquer identificação da loja por fora, e nota fiscal sem descrição do produto. O remetente do pacote é nossa razão social, "Nitt Tecnologia e Comércio".
Ninguém além de você sabe o que está na caixa! Na fatura do pagamento, a descrição consta como "Pedido Site"`,
            ir: 'duvidas',
          },
          pagamento: {
            texto: `Você pode pagar via PIX, com 10% de desconto, ou no cartão de crédito em até 12x, boleto bancário ou transferência bancária. Tudo diretamente em nosso site desejochic.com.br com segurança!`,
            ir: 'duvidas',
          },
          frete: {
            texto: `Possuímos frete é grátis* para todo o Brasil. O prazo de entrega varia conforme sua região e pode ser calculado na calculadora na página do produto ou durante a finalização da compra!`,
            ir: 'duvidas',
          },
          trocas: {
            texto: `Para saber mais sobre nossa política de trocas e devoluções acesse https://www.desejochic.com.br/trocas-e-devolucoes/`,
            ir: 'duvidas',
          },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },
    },
  },

  '5511912855054': {
    nomeEmpresa: 'MultiPrazer',
    tipoFluxo: 'texto',
    mensagens: {
      boasVindas: `Olá! 😊 Obrigada por entrar em contato com a MultiPrazer.

Atendimento: segunda à sexta, das 10h às 17h.`,
      menu: 'Como podemos te ajudar hoje?',
      vendas: 'Por favor, deixe sua mensagem abaixo que, assim que possível, um de nossos atendentes irá lhe retornar! *Tempo médio de resposta: 1-4h úteis*',
      posVenda: 'Para que possamos lhe dar um melhor atendimento, por favor, entre em contato pelo nosso e-mail de suporte: sac@multiprazer.com\n\nOu preencha o formulário abaixo:\nhttps://www.multiprazer.com.br/suporte-ao-cliente/',
      encerramento: 'Tudo bem, atendimento encerrado por aqui. Se precisar de algo, é só chamar de novo! 😊',
      naoEntendi: 'Não entendi, por favor, clique em um dos botões acima pra eu te ajudar melhor. 🙂',
      jaEscolheu: 'Você já selecionou uma opção nesta conversa. 😊',
    },
    menuTexto: {
      raiz: {
        corpo: `Olá! Eu sou a Nix, assistente virtual da MultiPrazer 💜

Na nossa loja você encontra produtos originais, exclusivos e sigilo total em cada detalhe!

Escolha uma opção para prosseguir:`,
        corpoRepetido: 'Posso te ajudar com mais alguma coisa? Escolha uma opção:',
        botao: 'Ver opções',
        linhas: [
          { id: 'pedido', titulo: '🛍️ Vendas/Dúvidas' },
          { id: 'posvenda', titulo: '📦 Pós-venda' },
          { id: 'entrega', titulo: '🚚 Motoboy e retirada' },
          { id: 'duvidas', titulo: '❓ Dúvidas frequentes' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          pedido: { ir: 'pedido' },
          posvenda: {
            texto: `Para pedidos já finalizados, por favor, envie um e-mail para sac@multiprazer.com com o número do seu pedido e uma descrição sobre a questão`,
            ir: 'livre',
          },
          entrega: {
            texto: `Atendemos todos os bairros de Porto Alegre através do motoboy, ou se preferir, você também pode retirar seu pedido em nossa loja! Todos os pedidos devem ser previamente realizados e pagos através do nosso site.

https://www.multiprazer.com.br/entrega-via-motoboy/

Após a aprovação do pagamento nossos atendentes irão entrar em contato para combinar o horário e a data da entrega/retirada`,
            ir: 'raiz',
          },
          duvidas: { ir: 'duvidas' },
          finalizar: { especial: 'finalizar' },
        },
      },

      pedido: {
        corpo: 'Como você prefere prosseguir?',
        corpoRepetido: 'Deseja falar sobre algo a mais?',
        botao: 'Ver opções',
        linhas: [
          { id: 'catalogo', titulo: '🛒 Realizar Compra' },
          { id: 'buscar', titulo: '🔍 Recomendações' },
          { id: 'duvida_produto', titulo: '💬 Dúvida sobre produto' },
          { id: 'outra_duvida', titulo: '💬 Outra dúvida' },
          { id: 'menu_inicial', titulo: '🔙 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          catalogo: {
            texto: `Todas as vendas são realizadas exclusivamente através do nosso sit: www.multiprazer.com.br.

Lá você vê fotos, opções, preço e confere nosso catálogo completo. E finaliza sua compra com total segurança e discrição!`,
            ir: 'pedido',
          },
          buscar: {
            texto: `Me conte em poucas palavras o que você procura 
(tipo de produto, uso, preferência de cor/tamanho, etc).

Assim um dos nossos atendentes vai te responder com sugestões ideais para você! 
Tempo de resposta médio: 1-4 horas úteis.`,
            ir: 'livre',
          },
          duvida_produto: {
            texto: `Claro! Para te ajudar melhor, por favor, me envie:

- Nome ou link do produto
- Sua dúvida (Exemplo: funcionamento, tamanho, material, bateria, etc.)

Um de nossos atendentes retornará sua mensagem em até 1-4 horas úteis.`,
            ir: 'livre',
          },
          outra_duvida: {
            texto: `Me conte em poucas palavras sua dúvida

Assim um dos nossos atendentes vai te responder o mais breve possível!
Tempo de resposta médio: 1-4 horas úteis.`,
            ir: 'livre',
          },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },

      duvidas: {
        corpo: 'Sobre o que você gostaria de saber?',
        corpoRepetido: 'Ficou com alguma dúvida?',
        botao: 'Ver opções',
        linhas: [
          { id: 'embalagem', titulo: '📦 Embalagem discreta' },
          { id: 'pagamento', titulo: '💳 Pagamento' },
          { id: 'frete', titulo: '🚚 Prazo e frete' },
          { id: 'trocas', titulo: '🔄 Trocas/devoluções' },
          { id: 'menu_inicial', titulo: '🔙 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          embalagem: {
            texto: `Sua privacidade é nossa prioridade, por isso enviamos nossos pedidos em embalagem neutra, sem qualquer identificação da loja por fora, e nota fiscal sem descrição do produto. O remetente do pacote é Nitt Tecnologia e Comércio.
Ninguém além de você sabe o que está na caixa! Na fatura do pagamento, a descrição consta como "Pedido Site"`,
            ir: 'duvidas',
          },
          pagamento: {
            texto: `Você pode pagar via PIX, com 10% de desconto, ou no cartão de crédito em até 12x, boleto bancário ou transferência bancária. Tudo diretamente em nosso site multiprazer.com.br com segurança!`,
            ir: 'duvidas',
          },
          frete: {
            texto: `Possuímos frete é grátis* para todo o Brasil. O prazo de entrega varia conforme sua região e pode ser calculado na calculadora na página do produto ou durante a finalização da compra!`,
            ir: 'duvidas',
          },
          trocas: {
            texto: `Para saber mais sobre nossa política de trocas e devoluções acesse https://www.multiprazer.com.br/trocas-e-devolucoes/`,
            ir: 'duvidas',
          },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },
    },
  },

  '5511922197120': {
    nomeEmpresa: 'Satisfeel',
    tipoFluxo: 'texto',
    mensagens: {
      boasVindas: `Olá! 😊 Obrigada por entrar em contato com a Satisfeel.

Atendimento: segunda à sexta, das 10h às 17h.`,
      menu: 'Como podemos te ajudar hoje?',
      vendas: 'Por favor, deixe sua mensagem abaixo que, assim que possível, um de nossos atendentes irá lhe retornar! *Tempo médio de resposta: 1-4h úteis*',
      posVenda: 'Para que possamos lhe dar um melhor atendimento, por favor, entre em contato pelo nosso e-mail de suporte: sac@satisfeel.com.br\n\nOu preencha o formulário abaixo:\nhttps://www.satisfeel.com.br/suporte-ao-cliente/',
      encerramento: 'Tudo bem, atendimento encerrado por aqui. Se precisar de algo, é só chamar de novo! 😊',
      naoEntendi: 'Não entendi, por favor, clique em um dos botões acima pra eu te ajudar melhor. 🙂',
      jaEscolheu: 'Você já selecionou uma opção nesta conversa. 😊',
    },
    menuTexto: {
      raiz: {
        corpo: `Olá! Eu sou a Feel, assistente virtual da Satisfeel 💜

Na nossa loja você encontra produtos originais, exclusivos e sigilo total em cada detalhe!

Escolha uma opção para prosseguir:`,
        corpoRepetido: 'Posso te ajudar com mais alguma coisa? Escolha uma opção:',
        botao: 'Ver opções',
        linhas: [
          { id: 'pedido', titulo: '🛍️ Vendas/Dúvidas' },
          { id: 'posvenda', titulo: '📦 Pós-venda' },
          { id: 'entrega', titulo: '🚚 Motoboy e retirada' },
          { id: 'duvidas', titulo: '❓ Dúvidas frequentes' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          pedido: { ir: 'pedido' },
          posvenda: {
            texto: `Para que possamos lhe atender melhor, por favor, envie um e-mail para sac@satisfeel.com.br com o número do seu pedido e uma descrição sobre a questão`,
            ir: 'livre',
          },
          entrega: {
            texto: `Atendemos todos os bairros de Porto Alegre através do motoboy, ou se preferir, você também pode retirar seu pedido em nossa loja! Todos os pedidos devem ser previamente realizados e pagos através do nosso site.

https://www.satisfeel.com.br/entrega-expressa-motoboy/

Após a aprovação do pagamento nossos atendentes irão entrar em contato para combinar o horário e a data da entrega/retirada`,
            ir: 'raiz',
          },
          duvidas: { ir: 'duvidas' },
          finalizar: { especial: 'finalizar' },
        },
      },

      pedido: {
        corpo: 'Como você prefere prosseguir?',
        corpoRepetido: 'Deseja falar sobre algo a mais?',
        botao: 'Ver opções',
        linhas: [
          { id: 'catalogo', titulo: '🛒 Realizar uma compra' },
          { id: 'buscar', titulo: '🔍 Recomendações' },
          { id: 'outra_duvida', titulo: '💬 Outra dúvida' },
          { id: 'duvida_produto', titulo: '💬 Dúvida sobre produto' },
          { id: 'menu_inicial', titulo: '🔙 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          catalogo: {
            texto: `Todos os pedidos são feitos exclusivamente através do nosso site: www.satisfeel.com.br.

Lá você vê fotos, opções, preço e consulta nosso catálogo completo. E finaliza sua compra com total segurança e discrição!`,
            ir: 'pedido',
          },
          buscar: {
            texto: `Me conte em poucas palavras o que você procura 
(tipo de produto, uso, preferência de cor/tamanho, etc).

Assim um dos nossos atendentes vai te responder com sugestões ideais para você! 
Tempo de resposta médio: 1-4 horas úteis.`,
            ir: 'livre',
          },
          duvida_produto: {
            texto: `Claro! Para te ajudar melhor, por favor, me envie:

- Nome ou link do produto
- Sua dúvida (Exemplo: funcionamento, tamanho, material, bateria, etc.)

Um de nossos atendentes retornará sua mensagem em até 1-4 horas úteis.`,
            ir: 'livre',
          },
          outra_duvida: {
            texto: `Para te ajudar melhor, por favor, me envie uma breve descrição da sua dúvida!
Assim, um de nossos atendentes retornará sua mensagem em até 1-4 horas úteis.`,
            ir: 'livre',
          },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },

      duvidas: {
        corpo: 'Sobre o que você gostaria de saber?',
        corpoRepetido: 'Ficou com alguma dúvida?',
        botao: 'Ver opções',
        linhas: [
          { id: 'embalagem', titulo: '📦 Embalagem discreta' },
          { id: 'pagamento', titulo: '💳 Pagamento' },
          { id: 'frete', titulo: '🚚 Prazo e frete' },
          { id: 'trocas', titulo: '🔄 Trocas/devoluções' },
          { id: 'menu_inicial', titulo: '🔙 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          embalagem: {
            texto: `Sua privacidade é nossa prioridade, por isso enviamos nossos pedidos em embalagem neutra, sem qualquer identificação da loja por fora, e nota fiscal sem descrição do produto. 
Ninguém além de você sabe o que está na caixa! Na fatura do pagamento, a descrição consta como "Pedido Site"`,
            ir: 'duvidas',
          },
          pagamento: {
            texto: `Você pode pagar via PIX, com 10% de desconto, ou no cartão de crédito em até 12x, boleto bancário ou transferência bancária. Tudo diretamente em nosso site satisfeel.com.br com segurança!`,
            ir: 'duvidas',
          },
          frete: {
            texto: `Possuímos frete é grátis* para todo o Brasil. O prazo de entrega varia conforme sua região e pode ser calculado na calculadora na página do produto ou durante a finalização da compra!`,
            ir: 'duvidas',
          },
          trocas: {
            texto: `Para saber mais sobre nossa política de trocas e devoluções acesse https://www.satisfeel.com.br/trocas-e-devolucoes/`,
            ir: 'duvidas',
          },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },
    },
  },

  '5511921960649': {
    nomeEmpresa: 'AlongaMax',
    tipoFluxo: 'texto',
    mensagens: {
      boasVindas: `Olá! Aqui é o atendimento do AlongaMax Oficial. 👋

O AlongaMax é distribuído com exclusividade no Brasil pela Sttinra Consultoria & Comércio Ltda. CNPJ 12.462.288/0001-03. Seus dados e sua privacidade ficam protegidos.`,
      menu: 'Escolha como podemos te ajudar:',
      vendas: `Conte brevemente sua dúvida e um atendente responde assim que possível. Tempo médio: 1 a 4 horas úteis.`,
      posVenda: `Para pedidos já finalizados, envie um e-mail para sac@alongamax.com.br com o número do pedido, o e-mail usado na compra e a descrição do que você precisa. Assim a resposta sai mais rápido.`,
      encerramento: `Tudo certo, atendimento encerrado. Quando precisar, é só chamar. Até a próxima.`,
      naoEntendi: `Não entendi. Clique em uma das opções acima para eu te ajudar melhor.`,
      jaEscolheu: `Você já selecionou uma opção nesta conversa. Se quiser voltar ao início, digite MENU.`,
    },
    menuTexto: {
      raiz: {
        corpo: `Olá! Aqui é o atendimento do AlongaMax Oficial. 👋
Atendimento: segunda a sexta, das 10h às 17h.

O AlongaMax é distribuído com exclusividade no Brasil pela Sttinra Consultoria & Comércio Ltda. CNPJ 12.462.288/0001-03. Seus dados e sua privacidade ficam protegidos.

Escolha como podemos te ajudar:`,
        corpoRepetido: 'Posso te ajudar com mais alguma coisa? Escolha uma opção:',
        botao: 'Ver opções',
        linhas: [
          { id: 'pedido', titulo: '🛍️ Compra e dúvidas' },
          { id: 'posvenda', titulo: '📦 Pós-venda' },
          { id: 'entrega', titulo: '🚚 Entrega e prazo' },
          { id: 'duvidas', titulo: '❓ Dúvidas frequentes' },
          { id: 'sobre', titulo: '🏢 Sobre o AlongaMax' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          pedido: { ir: 'pedido' },
          posvenda: {
            texto: `Para pedidos já finalizados, envie um e-mail para sac@alongamax.com.br com o número do pedido, o e-mail usado na compra e a descrição do que você precisa. Assim a resposta sai mais rápido.`,
            ir: 'livre',
          },
          entrega: {
            texto: `O frete é grátis para todo o Brasil, em todos os kits. O pedido vai em embalagem e fatura neutras, sem identificação do conteúdo ou da loja. O pedido precisa estar feito e pago no site oficial: https://www.alongamax.com.br. Para acompanhar sua compra, use o código de rastreamento enviado para o e-mail cadastrado durante a finalização da compra.`,
            ir: 'raiz',
          },
          duvidas: { ir: 'duvidas' },
          sobre: {
            texto: `O AlongaMax é um aparelho de tração gradual com fixação a vácuo, de uso em casa, pensado para homens que buscam um método consistente e discreto. No Brasil, a distribuição e o atendimento são feitos com exclusividade pela Sttinra Consultoria & Comércio Ltda, CNPJ 12.462.288/0001-03. Para quem prefere o site internacional, acesse www.alongamax.com. Você também encontra o manual de instruções e o passo a passo em 'Como usar o AlongaMax' no nosso site.`,
            ir: 'raiz',
          },
          finalizar: { especial: 'finalizar' },
        },
      },

      pedido: {
        corpo: 'Como você prefere prosseguir?',
        corpoRepetido: 'Deseja falar sobre algo a mais?',
        botao: 'Ver opções',
        linhas: [
          { id: 'comprar', titulo: '🛒 Quero comprar' },
          { id: 'kit', titulo: '🔍 Qual kit é o ideal?' },
          { id: 'duvida_produto', titulo: '💬 Dúvida do produto' },
          { id: 'outra_duvida', titulo: '💬 Outra dúvida' },
          { id: 'menu_inicial', titulo: '🔙 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          comprar: {
            texto: `Com o AlongaMax você escolhe o kit e recebe com discrição. Compre direto pelo site oficial: https://www.alongamax.com.br`,
            ir: 'pedido',
          },
          kit: {
            texto: `Conte em poucas palavras o que você busca (objetivo, rotina, se já usou algum aparelho). Um especialista do AlongaMax responde com a recomendação certa para o seu caso. Tempo médio de resposta: 1 a 4 horas úteis.`,
            ir: 'livre',
          },
          duvida_produto: {
            texto: `Qual é a sua dúvida (funcionamento, tamanho da ventosa, modos de uso, tempo de uso, material)? Escreva aqui e respondemos em até 1 a 4 horas úteis.`,
            ir: 'livre',
          },
          outra_duvida: {
            texto: `Conte brevemente sua dúvida e um atendente responde assim que possível. Tempo médio: 1 a 4 horas úteis.`,
            ir: 'livre',
          },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },

      duvidas: {
        corpo: 'Sobre o que você quer saber?',
        corpoRepetido: 'Ficou com alguma dúvida?',
        botao: 'Ver opções',
        linhas: [
          { id: 'comousar', titulo: '🧭 Como usar' },
          { id: 'tempo', titulo: '⏱️ Tempo e resultados' },
          { id: 'estudo', titulo: '🔬 Estudo clínico' },
          { id: 'pedidopag', titulo: '📦 Pedido e pagamento' },
          { id: 'menu_inicial', titulo: '🔙 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          comousar: { ir: 'comousar' },
          tempo: { ir: 'tempo' },
          estudo: { ir: 'estudo' },
          pedidopag: { ir: 'pedidopag' },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },

      comousar: {
        corpo: 'Sobre o uso, o que você quer saber?',
        corpoRepetido: 'Quer saber mais algo sobre o uso?',
        botao: 'Ver opções',
        linhas: [
          { id: 'formas', titulo: '🧩 Formas de uso' },
          { id: 'fixacao', titulo: '🔗 Como se fixa' },
          { id: 'vacuo', titulo: '🌀 Como crio o vácuo' },
          { id: 'tracao', titulo: '🎚️ Como ajusto a tração' },
          { id: 'modelos', titulo: '🔁 Ventosa ou cintas' },
          { id: 'tamanho', titulo: '📏 Tamanho da ventosa' },
          { id: 'maisuso', titulo: '➕ Mais sobre o uso' },
          { id: 'voltar_duvidas', titulo: '🔙 Dúvidas frequentes' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          formas: {
            texto: `Você pode usar o AlongaMax de 4 formas: com a ventosa e as hastes, ou com a cinta presa à coxa, à cintura ou ao pescoço. As cintas fazem parte do Kit AlongaMax Full Set e do Kit AlongaMax Belt Set. Use o AlongaMax deitado, sentado, trabalhando ou em tarefas do dia a dia, com discrição e conforto.`,
            ir: 'comousar',
          },
          fixacao: {
            texto: `A fixação do AlongaMax é feita por vácuo, com uma ventosa de silicone. Você cria o vácuo com a bomba manual, e é ele que mantém o aparelho no lugar. Diferente dos extensores comuns, que prendem com um anel na base, no AlongaMax a pressão é criada por você, aos poucos, e a válvula libera quando você quiser.`,
            ir: 'comousar',
          },
          vacuo: {
            texto: `Posicione a ventosa na glande e use a bomba manual do kit para criar o vácuo aos poucos, até sentir uma fixação firme. Para soltar, é só liberar o vácuo pela válvula. O kit inclui as ventosas P (33 mm), M (38 mm) e G (42 mm), para você escolher o tamanho ideal.`,
            ir: 'comousar',
          },
          tracao: {
            texto: `Gire as hastes reguláveis para escolher o comprimento e a intensidade da tração. Comece com uma tração leve e aumente aos poucos, conforme o seu pênis vai evoluindo.`,
            ir: 'comousar',
          },
          modelos: {
            texto: `Nas duas formas você usa a mesma ventosa de silicone, que fixa o aparelho por vácuo. A diferença está em como a tração é criada. Com as hastes, a tração vem das hastes reguláveis, que você gira para definir a intensidade. Com a cinta, a tração vem da própria cinta, que prende o aparelho ao seu corpo, na coxa, na cintura ou no pescoço, e dá mais liberdade de movimento. As cintas fazem parte do Kit AlongaMax Full Set e Kit AlongaMax Belt Set.`,
            ir: 'comousar',
          },
          tamanho: {
            texto: `Com o pênis ereto, meça com uma linha o perímetro da parte mais grossa da glande: até 11,5 cm, ventosa P (33 mm); de 11,5 a 13 cm, M (38 mm); acima de 13 cm, G (42 mm).`,
            ir: 'comousar',
          },
          maisuso: { ir: 'maisuso' },
          voltar_duvidas: { ir: 'duvidas' },
          finalizar: { especial: 'finalizar' },
        },
      },

      maisuso: {
        corpo: 'Mais sobre o uso:',
        corpoRepetido: 'Quer saber mais algo sobre o uso?',
        botao: 'Ver opções',
        linhas: [
          { id: 'comprimento', titulo: '📐 Comprimento máximo' },
          { id: 'retirar', titulo: '⏸️ Retirar durante o dia' },
          { id: 'higiene', titulo: '🧼 Higiene e guarda' },
          { id: 'voltar_uso', titulo: '🔙 Como usar' },
          { id: 'menu_inicial', titulo: '🏠 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          comprimento: {
            texto: `Com todas as hastes do kit, o comprimento máximo do AlongaMax é de 20,3 cm. Você monta apenas o comprimento de que precisa e aumenta aos poucos, conforme seu pênis for crescendo.`,
            ir: 'maisuso',
          },
          retirar: {
            texto: `Sim, e recomendamos retirar entre as sessões e descansar alguns minutos antes de usar de novo.`,
            ir: 'maisuso',
          },
          higiene: {
            texto: `Antes e depois de cada uso, lave o aparelho com água e sabão neutro e seque bem. Guarde o kit em um local protegido e seco.`,
            ir: 'maisuso',
          },
          voltar_uso: { ir: 'comousar' },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },

      tempo: {
        corpo: 'Sobre tempo e resultados:',
        corpoRepetido: 'Quer saber mais algo?',
        botao: 'Ver opções',
        linhas: [
          { id: 'horas', titulo: '🕒 Horas por dia' },
          { id: 'dormir', titulo: '😴 Usar enquanto durmo' },
          { id: 'resultado', titulo: '📈 Quando vejo resultado' },
          { id: 'voltar_duvidas', titulo: '🔙 Dúvidas frequentes' },
          { id: 'menu_inicial', titulo: '🏠 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          horas: {
            texto: `O objetivo é treinar pelo menos 3 horas por dia, em sessões de no mínimo 30 minutos e no máximo 3 horas. Seis horas por dia são ideais para o melhor resultado. Depois de 3 horas seguidas, faça uma pausa de meia hora.`,
            ir: 'tempo',
          },
          dormir: {
            texto: `É possível, mas com preparo. Antes, familiarize-se com o aparelho e com a tração certa para o seu caso, e teste durante o dia, várias vezes e sem interrupção, o mesmo tempo que pretende usar à noite. Como não dá para fazer pausas dormindo, isso precisa ser considerado.`,
            ir: 'tempo',
          },
          resultado: {
            texto: `Resultado real não acontece em uma semana. O corpo responde ao estímulo contínuo aos poucos, e os resultados dependem da regularidade do uso ao longo de meses. Desconfie de promessas de ganho rápido: o que funciona é usar o AlongaMax de forma constante, no tempo certo e com segurança.`,
            ir: 'tempo',
          },
          voltar_duvidas: { ir: 'duvidas' },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },

      estudo: {
        corpo: 'Sobre o estudo clínico:',
        corpoRepetido: 'Quer saber mais algo?',
        botao: 'Ver opções',
        linhas: [
          { id: 'comprovado', titulo: '🔬 É comprovado?' },
          { id: 'ganhos', titulo: '📊 Ganhos esperados' },
          { id: 'como_tracao', titulo: '⚙️ Como a tração atua' },
          { id: 'voltar_duvidas', titulo: '🔙 Dúvidas frequentes' },
          { id: 'menu_inicial', titulo: '🏠 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          comprovado: {
            texto: `O AlongaMax é testado e examinado clinicamente. O estudo e os detalhes estão na página 'Clinicamente Comprovado' do site: https://www.alongamax.com.br.`,
            ir: 'estudo',
          },
          ganhos: {
            texto: `Nos testes, o AlongaMax chegou a até 4,8 cm de comprimento e +2,5 cm de circunferência. Os resultados variam de pessoa para pessoa e dependem do uso regular, ao longo de meses, como orienta o manual. Detalhes na página 'Clinicamente Comprovado'.`,
            ir: 'estudo',
          },
          como_tracao: {
            texto: `A tração gradual estimula a expansão do tecido, com melhora da circulação e das ereções, e também ajuda em curvaturas, sem cirurgia, injeções ou medicação.`,
            ir: 'estudo',
          },
          voltar_duvidas: { ir: 'duvidas' },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },

      pedidopag: {
        corpo: 'Sobre pedido e pagamento:',
        corpoRepetido: 'Quer saber mais algo?',
        botao: 'Ver opções',
        linhas: [
          { id: 'embalagem', titulo: '📦 Embalagem discreta' },
          { id: 'pagamento', titulo: '💳 Pagamento' },
          { id: 'frete', titulo: '🚚 Frete' },
          { id: 'trocas', titulo: '🔄 Trocas e devoluções' },
          { id: 'voltar_duvidas', titulo: '🔙 Dúvidas frequentes' },
          { id: 'menu_inicial', titulo: '🏠 Menu inicial' },
          { id: 'finalizar', titulo: '✅ Finalizar' },
        ],
        opcoes: {
          embalagem: {
            texto: `Sua privacidade vem em primeiro lugar. O pedido vai em embalagem neutra, sem identificação do AlongaMax por fora, e a fatura não descreve o produto. O remetente é a Sttinra Consultoria & Comércio Ltda. Ninguém além de você sabe o que está na caixa.`,
            ir: 'pedidopag',
          },
          pagamento: {
            texto: `15% de desconto no Pix, ou parcelamento em até 12x no cartão de crédito, direto no site oficial.`,
            ir: 'pedidopag',
          },
          frete: {
            texto: `O envio é grátis para todo o Brasil, em embalagem 100% discreta.`,
            ir: 'pedidopag',
          },
          trocas: {
            texto: `Envie um e-mail para sac@alongamax.com.br com o número do pedido e o e-mail da compra. A política completa está em 'Trocas e Devoluções' no site.`,
            ir: 'pedidopag',
          },
          voltar_duvidas: { ir: 'duvidas' },
          menu_inicial: { especial: 'menu_inicial' },
          finalizar: { especial: 'finalizar' },
        },
      },
    },
  },
};

const CONFIG_LOJA_PADRAO = CONFIG_LOJAS['555199171251'];

// ==========================================
// FUNCIONÁRIOS — pra poder atribuir uma conversa a alguém específico da
// equipe, igual a Umbler. É só editar essa lista (nome de cada um) e salvar
// o arquivo — não precisa mexer em mais nada.
// ==========================================
const FUNCIONARIOS = ['João', 'Maria', 'Ana'];

validarLimitesMenuTexto(CONFIG_LOJAS);

const TEMPLATES_DISPONIVEIS = [
  { nome: 'hello_world', idioma: 'en_US', parametros: [], label: 'hello_world (teste, sem variáveis)' },
  {
    nome: 'status_pedido_atualizado',
    idioma: 'pt_BR',
    parametros: ['nome', 'pedido', 'status', 'rastreio'],
    label: 'Status do pedido atualizado',
  },
  {
    nome: 'retirada',
    idioma: 'pt_BR',
    // Esse modelo foi criado no Gerenciador do WhatsApp usando variável
    // posicional ({{1}}), não variável nomeada ({{nome}}) — por isso tem
    // "posicional: true" aqui embaixo. O "pedido" é só o nome que a GENTE
    // usa pra identificar o campo no formulário; não precisa bater com nada
    // configurado na Meta.
    parametros: ['pedido'],
    posicional: true,
    label: 'Pedido pronto para retirada',
  },
];

function pegarConfigLoja(numeroExibicao) {
  return CONFIG_LOJAS[numeroExibicao] || CONFIG_LOJA_PADRAO;
}

const HORAS_PARA_RESETAR = 24;

if (!DATABASE_URL) {
  console.error('ATENÇÃO: variável DATABASE_URL não configurada. O servidor vai travar ao tentar salvar mensagens.');
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  // Neon/Render exigem SSL. Postgres instalado no próprio VPS normalmente não
  // tem SSL, então nesse caso defina DATABASE_SSL=false no .env.
  ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
});

async function iniciarBanco() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS contatos (
      numero TEXT NOT NULL,
      nome TEXT,
      ultimo_contato BIGINT
    );
  `);
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS aguardando_menu BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS opcao_escolhida TEXT;`);
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS phone_number_id TEXT;`);
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS numero_empresa_exibicao TEXT;`);
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS bloqueado BOOLEAN NOT NULL DEFAULT false;`);

  await pool.query(`ALTER TABLE contatos DROP CONSTRAINT IF EXISTS contatos_pkey;`);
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
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS phone_number_id TEXT;`);
  await pool.query(`UPDATE mensagens SET phone_number_id = $1 WHERE phone_number_id IS NULL`, [PHONE_NUMBER_ID || 'desconhecido']);
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'texto';`);
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS midia_dados BYTEA;`);
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS midia_mime TEXT;`);
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS midia_nome TEXT;`);
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS wamid TEXT;`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_mensagens_wamid ON mensagens(wamid);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_mensagens_midia_hora ON mensagens(hora) WHERE midia_dados IS NOT NULL;`);
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS reacao_cliente TEXT;`);
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS reacao_empresa TEXT;`);
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS resposta_para_id INTEGER;`);
  // status_envio: enviado/entregue/lida/falhou — vem dos avisos de status que a
  // Meta manda pra QUALQUER mensagem desse número, mesmo as que outro sistema
  // mandou (tipo um plugin de loja usando o mesmo número)
  await pool.query(`ALTER TABLE mensagens ADD COLUMN IF NOT EXISTS status_envio TEXT;`);
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS estado_menu_texto TEXT;`);
  // coluna_manual: quando preenchido, força a conversa numa aba específica
  // (entrada/esperando/finalizados), ignorando a lógica automática do bot —
  // permite arrastar/mover a conversa manualmente, igual a Umbler
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS coluna_manual TEXT;`);
  // atribuido_a: nome do funcionário responsável por essa conversa
  await pool.query(`ALTER TABLE contatos ADD COLUMN IF NOT EXISTS atribuido_a TEXT;`);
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

async function salvarMensagem(numero, phoneNumberId, de, texto, midia, extra) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  const r = await pool.query(
    `INSERT INTO mensagens (numero, phone_number_id, de, texto, hora, tipo, midia_dados, midia_mime, midia_nome, wamid, resposta_para_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      numero,
      idEmpresa,
      de,
      texto,
      Date.now(),
      midia?.tipo || 'texto',
      midia?.dados || null,
      midia?.mime || null,
      midia?.nome || null,
      extra?.wamid || null,
      extra?.respostaParaId || null,
    ]
  );
  return r.rows[0].id;
}

async function pegarIdPeloWamid(wamid) {
  if (!wamid) return null;
  const r = await pool.query(`SELECT id FROM mensagens WHERE wamid = $1 LIMIT 1`, [wamid]);
  return r.rows[0]?.id || null;
}

async function definirWamid(mensagemId, wamid) {
  if (!wamid) return;
  await pool.query(`UPDATE mensagens SET wamid = $1 WHERE id = $2`, [wamid, mensagemId]);
}

// A Meta manda esse aviso pra QUALQUER mensagem enviada por esse número —
// mesmo as que a gente não mandou pela nossa própria inbox (ex: enviadas
// por um plugin de loja usando o mesmo WhatsApp Business). Isso serve pra
// confirmar que uma mensagem de fato saiu, foi entregue e foi lida.
async function tratarAtualizacaoDeStatus(status, value) {
  const wamid = status.id;
  if (!wamid) return;

  const numeroCliente = status.recipient_id;
  const phoneNumberId = value?.metadata?.phone_number_id || PHONE_NUMBER_ID;
  const numeroEmpresaExibicao = value?.metadata?.display_phone_number;
  const statusTexto = status.status; // sent, delivered, read, failed

  let idMensagem = await pegarIdPeloWamid(wamid);

  // Não temos essa mensagem salva — provavelmente foi enviada por outro
  // sistema (ex: o plugin da loja), não pela nossa inbox. Registra ela
  // agora mesmo assim, pra você conseguir ver que ela existiu.
  if (!idMensagem) {
    await garantirContato(numeroCliente, null, phoneNumberId, numeroEmpresaExibicao);
    idMensagem = await salvarMensagem(
      numeroCliente,
      phoneNumberId,
      'empresa',
      '[Mensagem enviada por outro sistema — ex: plugin da loja]',
      null,
      { wamid }
    );
  }

  await pool.query(`UPDATE mensagens SET status_envio = $1 WHERE id = $2`, [statusTexto, idMensagem]);

  if (statusTexto === 'failed' && status.errors?.[0]?.title) {
    await pool.query(
      `UPDATE mensagens SET texto = texto || $1 WHERE id = $2`,
      [' — ⚠️ ' + status.errors[0].title, idMensagem]
    );
  }
}

async function definirReacaoPorWamid(wamid, de, emoji) {
  const coluna = de === 'cliente' ? 'reacao_cliente' : 'reacao_empresa';
  await pool.query(`UPDATE mensagens SET ${coluna} = $1 WHERE wamid = $2`, [emoji || null, wamid]);
}

async function pegarEstadoContato(numero, phoneNumberId) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  const r = await pool.query(
    `SELECT ultimo_contato, aguardando_menu, opcao_escolhida, numero_empresa_exibicao, bloqueado, estado_menu_texto
     FROM contatos WHERE numero = $1 AND phone_number_id = $2`,
    [numero, idEmpresa]
  );
  if (!r.rows[0]) return null;
  return {
    ultimoContato: Number(r.rows[0].ultimo_contato),
    aguardandoMenu: r.rows[0].aguardando_menu,
    opcaoEscolhida: r.rows[0].opcao_escolhida,
    numeroEmpresaExibicao: r.rows[0].numero_empresa_exibicao,
    bloqueado: r.rows[0].bloqueado,
    estadoMenuTexto: r.rows[0].estado_menu_texto,
  };
}

async function definirEstadoMenuTexto(numero, phoneNumberId, estadoMenuTexto) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  const precisaDeAtendente = estadoMenuTexto === 'livre';
  await pool.query(
    `UPDATE contatos SET estado_menu_texto = $1, aguardando_menu = $2 WHERE numero = $3 AND phone_number_id = $4`,
    [estadoMenuTexto, !precisaDeAtendente, numero, idEmpresa]
  );
}

async function atualizarUltimoContato(numero, phoneNumberId, timestamp) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  await pool.query(
    `UPDATE contatos SET ultimo_contato = $1 WHERE numero = $2 AND phone_number_id = $3`,
    [timestamp, numero, idEmpresa]
  );
}

async function definirEstadoMenu(numero, phoneNumberId, aguardandoMenu, opcaoEscolhida) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  await pool.query(
    `UPDATE contatos SET aguardando_menu = $1, opcao_escolhida = $2 WHERE numero = $3 AND phone_number_id = $4`,
    [aguardandoMenu, opcaoEscolhida, numero, idEmpresa]
  );
}

async function definirBloqueio(numero, phoneNumberId, bloqueado) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  const r = await pool.query(
    `UPDATE contatos SET bloqueado = $1 WHERE numero = $2 AND phone_number_id = $3`,
    [bloqueado, numero, idEmpresa]
  );
  return r.rowCount > 0;
}

// Apaga uma conversa por completo: todas as mensagens dela e o contato em si.
// Não tem como desfazer depois — por isso a confirmação fica na tela (front-end).
async function apagarConversa(numero, phoneNumberId) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  await pool.query(`DELETE FROM mensagens WHERE numero = $1 AND phone_number_id = $2`, [numero, idEmpresa]);
  const r = await pool.query(`DELETE FROM contatos WHERE numero = $1 AND phone_number_id = $2`, [numero, idEmpresa]);
  return r.rowCount > 0;
}

// Move a conversa manualmente pra uma coluna específica (entrada/esperando/
// finalizados), ou tira o controle manual e volta pro automático (null)
async function definirColunaManual(numero, phoneNumberId, coluna) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  const r = await pool.query(
    `UPDATE contatos SET coluna_manual = $1 WHERE numero = $2 AND phone_number_id = $3`,
    [coluna || null, numero, idEmpresa]
  );
  return r.rowCount > 0;
}

// Atribui (ou remove, se nome for null) um funcionário responsável pela conversa
async function definirAtribuido(numero, phoneNumberId, nomeFuncionario) {
  const idEmpresa = phoneNumberId || PHONE_NUMBER_ID || 'desconhecido';
  const r = await pool.query(
    `UPDATE contatos SET atribuido_a = $1 WHERE numero = $2 AND phone_number_id = $3`,
    [nomeFuncionario || null, numero, idEmpresa]
  );
  return r.rowCount > 0;
}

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

async function notificarTodosPorPush(payload) {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return;

  const r = await pool.query(`SELECT endpoint, subscription FROM push_subscriptions`);
  const corpo = JSON.stringify(payload);

  for (const linha of r.rows) {
    try {
      await webpush.sendNotification(linha.subscription, corpo);
    } catch (erro) {
      if (erro.statusCode === 404 || erro.statusCode === 410) {
        await removerInscricaoPush(linha.endpoint);
      } else {
        console.error('Erro ao enviar push para', linha.endpoint, ':', erro.message);
      }
    }
  }
}

async function baixarMidiaWhatsApp(mediaId) {
  const metaResp = await fetch(`https://graph.facebook.com/v20.0/${mediaId}`, {
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
  });
  const metaDados = await metaResp.json();
  if (!metaResp.ok) throw new Error(JSON.stringify(metaDados));

  const arquivoResp = await fetch(metaDados.url, {
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
  });
  if (!arquivoResp.ok) throw new Error('Falha ao baixar o arquivo de mídia');

  const buffer = Buffer.from(await arquivoResp.arrayBuffer());
  return { dados: buffer, mime: metaDados.mime_type };
}

async function subirMidiaParaMeta(buffer, mime, numeroEmpresa) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('file', new Blob([buffer], { type: mime }));

  const resposta = await fetch(`https://graph.facebook.com/v20.0/${numeroEmpresa || PHONE_NUMBER_ID}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
    body: form,
  });
  const dados = await resposta.json();
  if (!resposta.ok) throw new Error(JSON.stringify(dados));
  return dados.id;
}

function tipoWhatsAppPorMime(mime) {
  if (!mime) return 'document';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

function legendaPadraoPorTipo(tipo) {
  const mapa = { image: '📷 Foto', video: '🎥 Vídeo', audio: '🎵 Áudio', document: '📎 Documento', sticker: '😀 Figurinha' };
  return mapa[tipo] || '';
}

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

const TIPOS_DE_MIDIA = ['image', 'video', 'audio', 'document', 'sticker'];

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  ultimaAtividadeMs = Date.now();

  try {
    const entry = req.body.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;
    const mensagem = value?.messages?.[0];

    // ---- Aviso de status de entrega (enviado/entregue/lida/falhou) ----
    // Isso chega pra QUALQUER mensagem enviada por esse número, inclusive
    // as que vieram de outro sistema (ex: plugin da loja)
    const statusAtualizacao = value?.statuses?.[0];
    if (!mensagem && statusAtualizacao) {
      await tratarAtualizacaoDeStatus(statusAtualizacao, value);
      return;
    }

    if (!mensagem) return;

    const numeroCliente = mensagem.from;
    const nomeCliente = value?.contacts?.[0]?.profile?.name;
    const phoneNumberId = value?.metadata?.phone_number_id || PHONE_NUMBER_ID;
    const numeroEmpresaExibicao = value?.metadata?.display_phone_number;
    const wamidRecebido = mensagem.id || null;

    if (mensagem.type === 'reaction') {
      await definirReacaoPorWamid(mensagem.reaction?.message_id, 'cliente', mensagem.reaction?.emoji || null);
      return;
    }

    await garantirContato(numeroCliente, nomeCliente, phoneNumberId, numeroEmpresaExibicao);
    const estado = await pegarEstadoContato(numeroCliente, phoneNumberId);
    const numeroEmpresa = phoneNumberId;
    const configLoja = pegarConfigLoja(numeroEmpresaExibicao || estado?.numeroEmpresaExibicao);
    const msg = configLoja.mensagens;

    const respostaParaId = mensagem.context?.id ? await pegarIdPeloWamid(mensagem.context.id) : null;

    if (estado?.bloqueado) {
      if (mensagem.type === 'interactive' && mensagem.interactive?.type === 'button_reply') {
        await salvarMensagem(numeroCliente, phoneNumberId, 'cliente', `Selecionou: ${mensagem.interactive.button_reply.title}`, null, { wamid: wamidRecebido, respostaParaId });
      } else if (TIPOS_DE_MIDIA.includes(mensagem.type)) {
        const campoMidia = mensagem[mensagem.type] || {};
        await salvarMensagem(numeroCliente, phoneNumberId, 'cliente', campoMidia.caption || legendaPadraoPorTipo(mensagem.type), null, { wamid: wamidRecebido, respostaParaId });
      } else {
        await salvarMensagem(numeroCliente, phoneNumberId, 'cliente', mensagem.text?.body || '[mensagem sem texto: ' + mensagem.type + ']', null, { wamid: wamidRecebido, respostaParaId });
      }
      return;
    }

    await marcarComoLida(wamidRecebido, numeroEmpresa);

    if (mensagem.type === 'interactive' && mensagem.interactive?.type === 'list_reply' && configLoja.tipoFluxo === 'texto') {
      const idEscolhido = mensagem.interactive.list_reply.id;
      const tituloEscolhido = mensagem.interactive.list_reply.title;

      await salvarMensagem(numeroCliente, phoneNumberId, 'cliente', `Selecionou: ${tituloEscolhido}`, null, { wamid: wamidRecebido, respostaParaId });
      notificarTodosPorPush({
        title: (nomeCliente || numeroCliente) + ' • ' + configLoja.nomeEmpresa,
        body: `Selecionou: ${tituloEscolhido}`,
        tag: phoneNumberId + '|' + numeroCliente,
        data: { numero: numeroCliente, phoneNumberId },
      }).catch(erro => console.error('Erro ao notificar por push:', erro));

      await tratarFluxoTextoOpcao(numeroCliente, phoneNumberId, numeroEmpresa, configLoja, estado, idEscolhido);
      return;
    }

    if (mensagem.type === 'interactive' && mensagem.interactive?.type === 'button_reply') {
      const botaoId = mensagem.interactive.button_reply.id;
      const botaoTitulo = mensagem.interactive.button_reply.title;

      await salvarMensagem(numeroCliente, phoneNumberId, 'cliente', `Selecionou: ${botaoTitulo}`, null, { wamid: wamidRecebido, respostaParaId });
      notificarTodosPorPush({
        title: (nomeCliente || numeroCliente) + ' • ' + configLoja.nomeEmpresa,
        body: `Selecionou: ${botaoTitulo}`,
        tag: phoneNumberId + '|' + numeroCliente,
        data: { numero: numeroCliente, phoneNumberId },
      }).catch(erro => console.error('Erro ao notificar por push:', erro));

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

    let textoRecebido;
    let midiaRecebida = null;

    if (TIPOS_DE_MIDIA.includes(mensagem.type)) {
      const campoMidia = mensagem[mensagem.type] || {};
      textoRecebido = campoMidia.caption || '';
      try {
        const baixada = await baixarMidiaWhatsApp(campoMidia.id);
        midiaRecebida = {
          tipo: mensagem.type,
          dados: baixada.dados,
          mime: baixada.mime,
          nome: campoMidia.filename || null,
        };
      } catch (erroMidia) {
        console.error('Erro ao baixar mídia recebida:', erroMidia);
        textoRecebido = textoRecebido || '[Não foi possível baixar o arquivo enviado pelo cliente]';
      }
    } else {
      textoRecebido = mensagem.text?.body || '[mensagem sem texto: ' + mensagem.type + ']';
    }

    await salvarMensagem(numeroCliente, phoneNumberId, 'cliente', textoRecebido, midiaRecebida, { wamid: wamidRecebido, respostaParaId });
    notificarTodosPorPush({
      title: (nomeCliente || numeroCliente) + ' • ' + configLoja.nomeEmpresa,
      body: textoRecebido || legendaPadraoPorTipo(mensagem.type),
      tag: phoneNumberId + '|' + numeroCliente,
      data: { numero: numeroCliente, phoneNumberId },
    }).catch(erro => console.error('Erro ao notificar por push:', erro));

    if (configLoja.tipoFluxo === 'texto') {
      await tratarFluxoTextoMensagem(numeroCliente, phoneNumberId, numeroEmpresa, configLoja, estado, textoRecebido);
      return;
    }

    if (estado?.aguardandoMenu && !estado?.opcaoEscolhida) {
      await atualizarUltimoContato(numeroCliente, phoneNumberId, Date.now());
      await enviarMensagem(numeroCliente, msg.naoEntendi, numeroEmpresa);
      await salvarMensagem(numeroCliente, phoneNumberId, 'empresa', msg.naoEntendi);
      await enviarMenu(numeroCliente, numeroEmpresa, configLoja);
      return;
    }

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

async function enviarMenu(numero, numeroEmpresa, configLoja) {
  await enviarBotoes(numero, configLoja.mensagens.menu, [
    { id: 'vendas', titulo: 'Vendas' },
    { id: 'pos_venda', titulo: 'Pós-venda' },
    { id: 'encerrar', titulo: 'Encerrar atendimento' },
  ], numeroEmpresa);
  await salvarMensagem(numero, numeroEmpresa, 'empresa', '[Menu enviado: Vendas / Pós-venda / Encerrar atendimento]');
  await definirEstadoMenu(numero, numeroEmpresa, true, null);
}

async function enviarNoMenuTexto(numero, phoneNumberId, numeroEmpresa, no, repetido) {
  const corpo = (repetido && no.corpoRepetido) ? no.corpoRepetido : no.corpo;
  await enviarLista(numero, numeroEmpresa, corpo, no.botao, no.linhas);
  await salvarMensagem(numero, phoneNumberId, 'empresa', '[Menu enviado: ' + no.linhas.map(l => l.titulo).join(' / ') + ']');
}

async function finalizarAtendimentoTexto(numeroCliente, phoneNumberId, numeroEmpresa, configLoja) {
  const encerramento = configLoja.mensagens?.encerramento || 'Atendimento encerrado. Se precisar, é só chamar de novo! 😊';
  await enviarMensagem(numeroCliente, encerramento, numeroEmpresa);
  await salvarMensagem(numeroCliente, phoneNumberId, 'empresa', encerramento);
  await pool.query(`UPDATE contatos SET ultimo_contato = 0 WHERE numero = $1 AND phone_number_id = $2`, [numeroCliente, phoneNumberId]);
  await definirEstadoMenuTexto(numeroCliente, phoneNumberId, 'raiz');
}

function normalizarTexto(t) {
  return (t || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function encontrarOpcaoPorTexto(noAtual, textoDigitado) {
  const alvo = normalizarTexto(textoDigitado);
  if (!alvo) return null;

  let melhorId = null;
  let melhorPontuacao = 0;

  for (const linha of (noAtual.linhas || [])) {
    const tituloNormalizado = normalizarTexto(linha.titulo);
    if (!tituloNormalizado) continue;

    let pontuacao = 0;
    if (tituloNormalizado === alvo) {
      pontuacao = 100;
    } else if (tituloNormalizado.includes(alvo) || alvo.includes(tituloNormalizado)) {
      pontuacao = 80;
    } else {
      const palavrasTitulo = tituloNormalizado.split(' ');
      const palavrasAlvo = alvo.split(' ');
      const bateAlgumaPalavra = palavrasAlvo.some(p =>
        p.length >= 4 && palavrasTitulo.some(pt => pt.length >= 4 && (pt.includes(p) || p.includes(pt)))
      );
      if (bateAlgumaPalavra) pontuacao = 50;
    }

    if (pontuacao > melhorPontuacao) {
      melhorPontuacao = pontuacao;
      melhorId = linha.id;
    }
  }

  return melhorPontuacao >= 50 ? melhorId : null;
}

async function tratarFluxoTextoMensagem(numeroCliente, phoneNumberId, numeroEmpresa, configLoja, estado, textoRecebido) {
  const menu = configLoja.menuTexto;
  const agora = Date.now();
  const horasDesdeUltimoContato = estado?.ultimoContato ? (agora - estado.ultimoContato) / (1000 * 60 * 60) : Infinity;
  await atualizarUltimoContato(numeroCliente, phoneNumberId, agora);

  if (horasDesdeUltimoContato >= HORAS_PARA_RESETAR) {
    await enviarNoMenuTexto(numeroCliente, phoneNumberId, numeroEmpresa, menu.raiz);
    await definirEstadoMenuTexto(numeroCliente, phoneNumberId, 'raiz');
    return;
  }

  const comando = (textoRecebido || '').trim().toLowerCase();

  if (comando === 'menu') {
    const estadoAntesDoComando = estado?.estadoMenuTexto || 'raiz';
    const veioDeOutroNo = estadoAntesDoComando !== 'raiz';
    await enviarNoMenuTexto(numeroCliente, phoneNumberId, numeroEmpresa, menu.raiz, veioDeOutroNo);
    await definirEstadoMenuTexto(numeroCliente, phoneNumberId, 'raiz');
    return;
  }

  if (comando === 'finalizar') {
    await finalizarAtendimentoTexto(numeroCliente, phoneNumberId, numeroEmpresa, configLoja);
    return;
  }

  const estadoAtual = estado?.estadoMenuTexto || 'raiz';

  if (estadoAtual === 'livre') {
    return;
  }

  const noAtual = menu[estadoAtual] || menu.raiz;

  const idEncontrado = encontrarOpcaoPorTexto(noAtual, textoRecebido);
  if (idEncontrado) {
    await tratarFluxoTextoOpcao(numeroCliente, phoneNumberId, numeroEmpresa, configLoja, estado, idEncontrado);
    return;
  }

  const aviso = 'Por favor, toque em uma das opções do menu abaixo 👇 (ou digite *menu* pra recomeçar)';
  await enviarMensagem(numeroCliente, aviso, numeroEmpresa);
  await salvarMensagem(numeroCliente, phoneNumberId, 'empresa', aviso);
  await enviarNoMenuTexto(numeroCliente, phoneNumberId, numeroEmpresa, noAtual, true);
}

async function tratarFluxoTextoOpcao(numeroCliente, phoneNumberId, numeroEmpresa, configLoja, estado, idEscolhido) {
  const menu = configLoja.menuTexto;
  const estadoAtual = estado?.estadoMenuTexto || 'raiz';

  await atualizarUltimoContato(numeroCliente, phoneNumberId, Date.now());

  if (estadoAtual === 'livre') {
    const aviso = 'Você já está em atendimento com o nosso time — aguarde nosso retorno por aqui mesmo. 😊\n\nSe quiser encerrar, digite *finalizar*.';
    await enviarMensagem(numeroCliente, aviso, numeroEmpresa);
    await salvarMensagem(numeroCliente, phoneNumberId, 'empresa', aviso);
    return;
  }

  const noAtual = menu[estadoAtual] || menu.raiz;
  const opcao = noAtual.opcoes?.[idEscolhido];

  if (!opcao) {
    await enviarNoMenuTexto(numeroCliente, phoneNumberId, numeroEmpresa, menu.raiz);
    await definirEstadoMenuTexto(numeroCliente, phoneNumberId, 'raiz');
    return;
  }

  if (opcao.especial === 'finalizar') {
    await finalizarAtendimentoTexto(numeroCliente, phoneNumberId, numeroEmpresa, configLoja);
    return;
  }

  if (opcao.especial === 'menu_inicial') {
    const veioDeOutroNo = estadoAtual !== 'raiz';
    await enviarNoMenuTexto(numeroCliente, phoneNumberId, numeroEmpresa, menu.raiz, veioDeOutroNo);
    await definirEstadoMenuTexto(numeroCliente, phoneNumberId, 'raiz');
    return;
  }

  const proximoEstado = opcao.ir;

  if (opcao.texto) {
    await enviarMensagem(numeroCliente, opcao.texto, numeroEmpresa);
    await salvarMensagem(numeroCliente, phoneNumberId, 'empresa', opcao.texto);
  }

  if (proximoEstado !== 'livre' && menu[proximoEstado]) {
    const repetido = proximoEstado === estadoAtual;
    await enviarNoMenuTexto(numeroCliente, phoneNumberId, numeroEmpresa, menu[proximoEstado], repetido);
  }

  await definirEstadoMenuTexto(numeroCliente, phoneNumberId, proximoEstado);
}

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
      await pool.query(`UPDATE contatos SET ultimo_contato = 0 WHERE numero = $1 AND phone_number_id = $2`, [numero, phoneNumberId]);
      break;
    default:
      resposta = msg.naoEntendi;
  }

  await enviarMensagem(numero, resposta, numeroEmpresa);
  await salvarMensagem(numero, phoneNumberId, 'empresa', resposta);
}

async function enviarMensagem(para, texto, numeroEmpresa, respostaWamid) {
  const url = `https://graph.facebook.com/v20.0/${numeroEmpresa || PHONE_NUMBER_ID}/messages`;

  const corpo = {
    messaging_product: 'whatsapp',
    to: para,
    type: 'text',
    text: { body: texto },
  };
  if (respostaWamid) corpo.context = { message_id: respostaWamid };

  const resposta = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(corpo),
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

async function enviarMensagemMidia(para, numeroEmpresa, tipo, mediaId, legenda, nomeArquivo, respostaWamid) {
  const url = `https://graph.facebook.com/v20.0/${numeroEmpresa || PHONE_NUMBER_ID}/messages`;

  const corpoMidia = { id: mediaId };
  if (legenda && (tipo === 'image' || tipo === 'video' || tipo === 'document')) corpoMidia.caption = legenda;
  if (tipo === 'document' && nomeArquivo) corpoMidia.filename = nomeArquivo;

  const corpo = {
    messaging_product: 'whatsapp',
    to: para,
    type: tipo,
    [tipo]: corpoMidia,
  };
  if (respostaWamid) corpo.context = { message_id: respostaWamid };

  const resposta = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(corpo),
  });

  const dados = await resposta.json();
  if (!resposta.ok) {
    console.error('Erro ao enviar mídia:', dados);
    throw new Error(JSON.stringify(dados));
  } else {
    console.log('Mídia enviada para', para);
  }
  return dados;
}

async function enviarReacao(para, numeroEmpresa, wamidAlvo, emoji) {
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
      type: 'reaction',
      reaction: { message_id: wamidAlvo, emoji: emoji || '' },
    }),
  });

  const dados = await resposta.json();
  if (!resposta.ok) {
    console.error('Erro ao enviar reação:', dados);
    throw new Error(JSON.stringify(dados));
  } else {
    console.log('Reação enviada para', para);
  }
  return dados;
}

async function marcarComoLida(wamid, numeroEmpresa) {
  if (!wamid) return;
  try {
    const resposta = await fetch(`https://graph.facebook.com/v20.0/${numeroEmpresa || PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: wamid,
      }),
    });
    if (!resposta.ok) {
      const dados = await resposta.json().catch(() => ({}));
      console.error('Erro ao marcar como lida:', dados);
    }
  } catch (erro) {
    console.error('Erro ao marcar como lida:', erro);
  }
}

async function enviarLista(para, numeroEmpresa, corpoTexto, textoBotao, linhas) {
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
        type: 'list',
        body: { text: corpoTexto },
        action: {
          button: textoBotao,
          sections: [{
            title: 'Opções',
            rows: linhas.map(l => ({ id: l.id, title: l.titulo, description: l.descricao || undefined })),
          }],
        },
      },
    }),
  });

  const dados = await resposta.json();
  if (!resposta.ok) {
    console.error('Erro ao enviar lista:', dados);
    throw new Error(JSON.stringify(dados));
  } else {
    console.log('Lista enviada para', para);
  }
  return dados;
}

async function enviarTemplate(para, numeroEmpresa, nomeTemplate, idioma, chavesParametros, valoresNomeados, posicional) {
  const url = `https://graph.facebook.com/v20.0/${numeroEmpresa || PHONE_NUMBER_ID}/messages`;

  // Modelos criados com variável nomeada na Meta (tipo {{nome}}) precisam do
  // campo "parameter_name". Modelos criados com variável numerada (tipo
  // {{1}}) NÃO podem ter "parameter_name" — só o texto, na ordem certa.
  const components = (chavesParametros && chavesParametros.length > 0)
    ? [{
        type: 'body',
        parameters: chavesParametros.map(chave => posicional
          ? {
              type: 'text',
              text: String(valoresNomeados?.[chave] ?? ''),
            }
          : {
              type: 'text',
              parameter_name: chave,
              text: String(valoresNomeados?.[chave] ?? ''),
            }),
      }]
    : [];

  const resposta = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: para,
      type: 'template',
      template: { name: nomeTemplate, language: { code: idioma }, components },
    }),
  });

  const dados = await resposta.json();
  if (!resposta.ok) {
    console.error('Erro ao enviar template:', dados);
    throw new Error(JSON.stringify(dados));
  } else {
    console.log('Template enviado para', para);
  }
  return dados;
}

const MAX_TENTATIVAS = 5;
const JANELA_MINUTOS = 10;
const BLOQUEIO_MINUTOS = 15;

const tentativasPorIp = new Map();

function checarSenha(req, res, next) {
  const ip = req.ip;
  const agora = Date.now();
  const estado = tentativasPorIp.get(ip) || { erros: 0, primeiraTentativa: agora, bloqueadoAte: null };

  if (estado.bloqueadoAte && agora < estado.bloqueadoAte) {
    const minutosRestantes = Math.ceil((estado.bloqueadoAte - agora) / 60000);
    return res.status(429).json({ erro: `Muitas tentativas erradas. Tente novamente em ${minutosRestantes} min.` });
  }

  const senha = req.headers['x-admin-password'];

  if (senha !== ADMIN_PASSWORD) {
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

  tentativasPorIp.delete(ip);
  next();
}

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

const TEMPO_INATIVIDADE_MS = 30 * 60 * 1000;

// Economia de computação do banco (Neon): o banco só "dorme" se ficar uns 5
// minutos sem receber nenhuma consulta. Antes, a verificação de inatividade
// consultava o banco a cada 5 min, 24h por dia, e ele nunca dormia — isso
// estourou a cota mensal de horas do plano gratuito. Agora essa verificação
// só roda enquanto houver atividade recente (mensagens chegando no webhook).
let ultimaAtividadeMs = Date.now();
const MARGEM_VERIFICACAO_MS = 10 * 60 * 1000;

const MENSAGEM_ENCERRAMENTO_INATIVIDADE = `Como não recebemos um retorno à nossa última mensagem, este atendimento será encerrado.
Não se preocupe! Caso ainda precise de ajuda ou tenha qualquer dúvida, basta entrar em contato conosco novamente. Será um prazer atendê-lo(a).
Agradecemos pelo contato e desejamos um excelente dia! 😊`;

async function verificarConversasInativas() {
  // Sem mensagens novas há tempo suficiente: não consulta o banco, pra ele poder dormir
  if (Date.now() - ultimaAtividadeMs > TEMPO_INATIVIDADE_MS + MARGEM_VERIFICACAO_MS) return;
  try {
    const limite = Date.now() - TEMPO_INATIVIDADE_MS;
    // Proteção reforçada: NUNCA encerra automaticamente quem está bloqueado
    // ou que foi movido manualmente pra "Entrada" — mesmo que o estado_menu_texto
    // interno esteja desatualizado por algum motivo, essas duas condições
    // aqui garantem que a conversa não seja tocada de jeito nenhum.
    const r = await pool.query(
      `SELECT numero, phone_number_id, numero_empresa_exibicao FROM contatos
       WHERE estado_menu_texto IS NOT NULL
         AND estado_menu_texto != 'livre'
         AND bloqueado = false
         AND (coluna_manual IS NULL OR coluna_manual != 'entrada')
         AND ultimo_contato > 0
         AND ultimo_contato < $1`,
      [limite]
    );

    for (const linha of r.rows) {
      const configLoja = pegarConfigLoja(linha.numero_empresa_exibicao);
      if (configLoja.tipoFluxo !== 'texto') continue;

      try {
        await enviarMensagem(linha.numero, MENSAGEM_ENCERRAMENTO_INATIVIDADE, linha.phone_number_id);
        await salvarMensagem(linha.numero, linha.phone_number_id, 'empresa', MENSAGEM_ENCERRAMENTO_INATIVIDADE);
        await pool.query(
          `UPDATE contatos SET ultimo_contato = 0, estado_menu_texto = 'raiz' WHERE numero = $1 AND phone_number_id = $2`,
          [linha.numero, linha.phone_number_id]
        );
        console.log('Atendimento encerrado por inatividade:', linha.numero);
      } catch (erro) {
        console.error('Erro ao encerrar atendimento por inatividade:', erro);
      }
    }
  } catch (erro) {
    console.error('Erro ao verificar conversas inativas:', erro);
  }
}

setInterval(verificarConversasInativas, 5 * 60 * 1000);

// ==========================================
// LIMPEZA AUTOMÁTICA DE MÍDIAS
// Fotos, vídeos, áudios e documentos ficam guardados dentro do banco
// (coluna midia_dados) e enchem a cota do plano gratuito muito rápido.
// A cada poucas horas, o servidor apaga SÓ o arquivo das mídias com mais
// de MIDIA_HORAS_RETENCAO horas. O texto/legenda e o histórico da conversa
// continuam intactos.
// ==========================================
const MIDIA_HORAS_RETENCAO = 24;
const INTERVALO_LIMPEZA_MS = 30 * 60 * 1000; // confere a cada 30 min (leve: usa índice parcial)
const LOTE_LIMPEZA = 50; // apaga poucas por vez pra nunca travar o banco

let limpezaRodando = false;
async function limparMidiasAntigas() {
  if (limpezaRodando) return;
  limpezaRodando = true;
  try {
    const limite = Date.now() - MIDIA_HORAS_RETENCAO * 60 * 60 * 1000;
    let total = 0;
    // Em lotes pequenos, com pausa entre eles; só toca no que já venceu.
    for (let i = 0; i < 200; i++) {
      const r = await pool.query(
        `UPDATE mensagens SET midia_dados = NULL
         WHERE id IN (
           SELECT id FROM mensagens
           WHERE midia_dados IS NOT NULL AND hora < $1
           ORDER BY hora LIMIT ${LOTE_LIMPEZA}
         )`,
        [limite]
      );
      total += r.rowCount;
      if (r.rowCount < LOTE_LIMPEZA) break;
      await new Promise(ok => setTimeout(ok, 200));
    }
    if (total > 0) console.log(`[LIMPEZA] ${total} mídia(s) com mais de ${MIDIA_HORAS_RETENCAO}h removida(s).`);
  } catch (erro) {
    console.error('Erro ao limpar mídias antigas:', erro.message);
  } finally {
    limpezaRodando = false;
  }
}

setInterval(limparMidiasAntigas, INTERVALO_LIMPEZA_MS);

app.get('/api/conversas', checarSenha, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT c.numero, c.phone_number_id, c.nome, c.ultimo_contato, c.aguardando_menu, c.numero_empresa_exibicao, c.bloqueado,
             c.coluna_manual, c.atribuido_a,
             m.texto AS ultima_mensagem,
             m.hora AS ultima_hora,
             m.de AS ultimo_remetente,
             m.tipo AS ultimo_tipo,
             (SELECT COUNT(*) FROM mensagens WHERE numero = c.numero AND phone_number_id = c.phone_number_id) AS total_mensagens
      FROM contatos c
      LEFT JOIN LATERAL (
        SELECT texto, hora, de, tipo FROM mensagens
        WHERE numero = c.numero AND phone_number_id = c.phone_number_id
        ORDER BY hora DESC
        LIMIT 1
      ) m ON true
      ORDER BY m.hora DESC NULLS LAST
    `);

    const lista = r.rows.map(row => {
      const totalMensagens = Number(row.total_mensagens);
      const finalizado = Number(row.ultimo_contato) === 0 && totalMensagens > 0;
      const aguardandoMenu = !finalizado && row.aguardando_menu;
      // A coluna manual (se tiver sido definida) sempre vence a lógica automática
      const colunaAutomatica = finalizado ? 'finalizados' : (aguardandoMenu ? 'esperando' : 'entrada');
      const coluna = row.coluna_manual || colunaAutomatica;
      return {
        numero: row.numero,
        phoneNumberId: row.phone_number_id,
        nome: row.nome,
        ultimaMensagem: row.ultima_mensagem || legendaPadraoPorTipo(row.ultimo_tipo),
        ultimaHora: row.ultima_hora ? Number(row.ultima_hora) : 0,
        ultimoRemetente: row.ultimo_remetente || null,
        totalMensagens,
        finalizado,
        aguardandoMenu,
        coluna,
        movidaManualmente: !!row.coluna_manual,
        atribuidoA: row.atribuido_a || null,
        portal: row.numero_empresa_exibicao || 'Não identificado',
        bloqueado: row.bloqueado,
      };
    });

    res.json(lista);
  } catch (erro) {
    console.error('Erro ao listar conversas:', erro);
    res.status(500).json({ erro: 'Erro ao consultar o banco' });
  }
});

app.get('/api/conversas/:phoneNumberId/:numero', checarSenha, async (req, res) => {
  try {
    const { numero, phoneNumberId } = req.params;
    const contato = await pool.query(
      `SELECT nome, ultimo_contato, bloqueado, coluna_manual, atribuido_a FROM contatos WHERE numero = $1 AND phone_number_id = $2`,
      [numero, phoneNumberId]
    );
    if (contato.rows.length === 0) {
      return res.status(404).json({ erro: 'Conversa não encontrada' });
    }

    const msgs = await pool.query(
      `SELECT id, de, texto, hora, tipo, midia_mime, midia_nome, reacao_cliente, reacao_empresa, resposta_para_id, status_envio, (midia_dados IS NOT NULL) AS tem_midia FROM mensagens
       WHERE numero = $1 AND phone_number_id = $2 ORDER BY hora ASC`,
      [numero, phoneNumberId]
    );

    res.json({
      nome: contato.rows[0].nome,
      finalizado: Number(contato.rows[0].ultimo_contato) === 0 && msgs.rows.length > 0,
      bloqueado: contato.rows[0].bloqueado,
      colunaManual: contato.rows[0].coluna_manual,
      atribuidoA: contato.rows[0].atribuido_a,
      mensagens: msgs.rows.map(m => ({
        id: m.id,
        de: m.de,
        texto: m.texto,
        hora: Number(m.hora),
        tipo: m.tipo || 'texto',
        midiaMime: m.midia_mime,
        midiaNome: m.midia_nome,
        reacaoCliente: m.reacao_cliente,
        reacaoEmpresa: m.reacao_empresa,
        respostaParaId: m.resposta_para_id,
        statusEnvio: m.status_envio,
        temMidia: m.tem_midia,
      })),
    });
  } catch (erro) {
    console.error('Erro ao buscar conversa:', erro);
    res.status(500).json({ erro: 'Erro ao consultar o banco' });
  }
});

app.get('/api/midia/:id', checarSenha, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT midia_dados, midia_mime, midia_nome FROM mensagens WHERE id = $1`,
      [req.params.id]
    );
    if (!r.rows[0] || !r.rows[0].midia_dados) {
      return res.status(404).send('Mídia não encontrada');
    }
    res.set('Content-Type', r.rows[0].midia_mime || 'application/octet-stream');
    if (r.rows[0].midia_nome) {
      res.set('Content-Disposition', `inline; filename="${r.rows[0].midia_nome}"`);
    }
    res.send(r.rows[0].midia_dados);
  } catch (erro) {
    console.error('Erro ao servir mídia:', erro);
    res.status(500).send('Erro ao carregar mídia');
  }
});

app.post('/api/enviar', checarSenha, async (req, res) => {
  const { numero, phoneNumberId, texto, respostaParaId } = req.body;
  if (!numero || !texto) {
    return res.status(400).json({ erro: 'Preencha número e texto' });
  }

  const numeroEmpresa = phoneNumberId || PHONE_NUMBER_ID;

  try {
    const wamidResposta = respostaParaId ? await pegarWamidPeloId(respostaParaId) : null;
    const dadosEnvio = await enviarMensagem(numero, texto, numeroEmpresa, wamidResposta);
    await garantirContato(numero, null, numeroEmpresa, null);
    const idSalvo = await salvarMensagem(numero, numeroEmpresa, 'empresa', texto, null, { respostaParaId });
    await definirWamid(idSalvo, dadosEnvio?.messages?.[0]?.id);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao enviar mensagem manual:', erro);
    res.status(500).json({ erro: 'Falha ao enviar mensagem. Se esse cliente nunca falou com você (ou faz mais de 24h), a Meta exige uma mensagem de modelo aprovada pra iniciar contato.' });
  }
});

app.post('/api/enviar-midia', checarSenha, upload.single('arquivo'), async (req, res) => {
  const { numero, phoneNumberId, legenda, respostaParaId } = req.body;
  const arquivo = req.file;

  if (!numero || !arquivo) {
    return res.status(400).json({ erro: 'Preencha número e escolha um arquivo' });
  }

  const numeroEmpresa = phoneNumberId || PHONE_NUMBER_ID;
  const tipo = tipoWhatsAppPorMime(arquivo.mimetype);

  try {
    const wamidResposta = respostaParaId ? await pegarWamidPeloId(respostaParaId) : null;
    const mediaId = await subirMidiaParaMeta(arquivo.buffer, arquivo.mimetype, numeroEmpresa);
    const dadosEnvio = await enviarMensagemMidia(numero, numeroEmpresa, tipo, mediaId, legenda, arquivo.originalname, wamidResposta);
    await garantirContato(numero, null, numeroEmpresa, null);
    const idSalvo = await salvarMensagem(numero, numeroEmpresa, 'empresa', legenda || '', {
      tipo,
      dados: arquivo.buffer,
      mime: arquivo.mimetype,
      nome: arquivo.originalname,
    }, { respostaParaId });
    await definirWamid(idSalvo, dadosEnvio?.messages?.[0]?.id);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao enviar mídia:', erro);
    res.status(500).json({ erro: 'Falha ao enviar arquivo' });
  }
});

app.post('/api/reagir', checarSenha, async (req, res) => {
  const { numero, phoneNumberId, mensagemId, emoji } = req.body;
  if (!numero || !mensagemId) {
    return res.status(400).json({ erro: 'Faltou número ou mensagem' });
  }

  const numeroEmpresa = phoneNumberId || PHONE_NUMBER_ID;

  try {
    const wamidAlvo = await pegarWamidPeloId(mensagemId);
    if (!wamidAlvo) {
      return res.status(400).json({ erro: 'Essa mensagem ainda não tem um ID do WhatsApp (tenta de novo em alguns segundos)' });
    }
    await enviarReacao(numero, numeroEmpresa, wamidAlvo, emoji);
    await pool.query(`UPDATE mensagens SET reacao_empresa = $1 WHERE id = $2`, [emoji || null, mensagemId]);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao reagir:', erro);
    res.status(500).json({ erro: 'Falha ao reagir à mensagem' });
  }
});

async function pegarWamidPeloId(id) {
  if (!id) return null;
  const r = await pool.query(`SELECT wamid FROM mensagens WHERE id = $1`, [id]);
  return r.rows[0]?.wamid || null;
}

app.get('/api/templates', checarSenha, (req, res) => {
  res.json(TEMPLATES_DISPONIVEIS);
});

app.post('/api/enviar-template', checarSenha, async (req, res) => {
  const { numero, phoneNumberId, templateNome, valores } = req.body;
  if (!numero || !templateNome) {
    return res.status(400).json({ erro: 'Preencha número e escolha o modelo' });
  }

  const template = TEMPLATES_DISPONIVEIS.find(t => t.nome === templateNome);
  if (!template) {
    return res.status(400).json({ erro: 'Modelo não encontrado' });
  }

  const faltando = template.parametros.filter(chave => !valores?.[chave]);
  if (faltando.length > 0) {
    return res.status(400).json({ erro: 'Preencha os campos: ' + faltando.join(', ') });
  }

  const numeroEmpresa = phoneNumberId || PHONE_NUMBER_ID;

  try {
    await enviarTemplate(numero, numeroEmpresa, template.nome, template.idioma, template.parametros, valores, template.posicional);
    await garantirContato(numero, null, numeroEmpresa, null);
    const resumo = template.parametros.map(chave => chave + ': ' + valores[chave]).join(' | ');
    const textoSalvo = '[Modelo: ' + template.label + ']' + (resumo ? ' ' + resumo : '');
    await salvarMensagem(numero, numeroEmpresa, 'empresa', textoSalvo);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao enviar template:', erro);
    res.status(500).json({ erro: 'Falha ao enviar modelo. Confira se ele já foi aprovado pela Meta.' });
  }
});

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

app.post('/api/conversas/:phoneNumberId/:numero/bloquear', checarSenha, async (req, res) => {
  const { numero, phoneNumberId } = req.params;
  try {
    const encontrou = await definirBloqueio(numero, phoneNumberId, true);
    if (!encontrou) return res.status(404).json({ erro: 'Conversa não encontrada' });
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao bloquear contato:', erro);
    res.status(500).json({ erro: 'Falha ao bloquear contato' });
  }
});

app.post('/api/conversas/:phoneNumberId/:numero/desbloquear', checarSenha, async (req, res) => {
  const { numero, phoneNumberId } = req.params;
  try {
    const encontrou = await definirBloqueio(numero, phoneNumberId, false);
    if (!encontrou) return res.status(404).json({ erro: 'Conversa não encontrada' });
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao desbloquear contato:', erro);
    res.status(500).json({ erro: 'Falha ao desbloquear contato' });
  }
});

// Apaga uma conversa específica por completo (mensagens + o contato)
app.delete('/api/conversas/:phoneNumberId/:numero', checarSenha, async (req, res) => {
  const { numero, phoneNumberId } = req.params;
  try {
    const encontrou = await apagarConversa(numero, phoneNumberId);
    if (!encontrou) return res.status(404).json({ erro: 'Conversa não encontrada' });
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao apagar conversa:', erro);
    res.status(500).json({ erro: 'Falha ao apagar conversa' });
  }
});

// Apaga de uma vez TODAS as conversas que estão na aba "Finalizados"
// (usa a mesma lógica de coluna do /api/conversas: manual tem prioridade)
app.post('/api/conversas/apagar-finalizadas', checarSenha, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT c.numero, c.phone_number_id FROM contatos c
      WHERE COALESCE(
        c.coluna_manual,
        CASE WHEN c.ultimo_contato = 0
               AND (SELECT COUNT(*) FROM mensagens m WHERE m.numero = c.numero AND m.phone_number_id = c.phone_number_id) > 0
             THEN 'finalizados' ELSE 'outro' END
      ) = 'finalizados'
    `);

    let apagadas = 0;
    for (const linha of r.rows) {
      await apagarConversa(linha.numero, linha.phone_number_id);
      apagadas++;
    }
    res.json({ sucesso: true, apagadas });
  } catch (erro) {
    console.error('Erro ao apagar conversas finalizadas:', erro);
    res.status(500).json({ erro: 'Falha ao apagar conversas finalizadas' });
  }
});

// Lista os nomes dos funcionários disponíveis pra atribuir uma conversa
app.get('/api/funcionarios', checarSenha, (req, res) => {
  res.json(FUNCIONARIOS);
});

// Move a conversa manualmente pra uma coluna (entrada/esperando/finalizados),
// ou tira o controle manual mandando coluna: null (volta a decidir sozinho)
app.post('/api/conversas/:phoneNumberId/:numero/mover', checarSenha, async (req, res) => {
  const { numero, phoneNumberId } = req.params;
  const { coluna } = req.body;

  const colunasValidas = ['entrada', 'esperando', 'finalizados'];
  if (coluna !== null && !colunasValidas.includes(coluna)) {
    return res.status(400).json({ erro: 'Coluna inválida. Use entrada, esperando, finalizados ou null.' });
  }

  try {
    const encontrou = await definirColunaManual(numero, phoneNumberId, coluna);
    if (!encontrou) return res.status(404).json({ erro: 'Conversa não encontrada' });

    // IMPORTANTE: só mudar a etiqueta da aba não bastava — o bot continuava
    // respondendo e até encerrando por inatividade sozinho, porque ele decide
    // isso pelo estado_menu_texto, não pela coluna visual. Então aqui a gente
    // também muda o estado de verdade, pra "Mover para" ter efeito real:
    if (coluna === 'entrada') {
      // "Entrada" = precisa de atendente humano = bot fica calado
      await definirEstadoMenuTexto(numero, phoneNumberId, 'livre');
    } else if (coluna === 'esperando') {
      // "Esperando" = bot volta a cuidar da conversa, do menu inicial
      await definirEstadoMenuTexto(numero, phoneNumberId, 'raiz');
    } else if (coluna === 'finalizados') {
      // "Finalizados" = encerra de verdade (igual o botão "Finalizar atendimento")
      await pool.query(`UPDATE contatos SET ultimo_contato = 0 WHERE numero = $1 AND phone_number_id = $2`, [numero, phoneNumberId]);
      await definirEstadoMenuTexto(numero, phoneNumberId, 'raiz');
    }
    // coluna === null ("Automático"): só tira o controle manual, sem mexer
    // no estado atual do bot — ele continua de onde estava.

    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao mover conversa:', erro);
    res.status(500).json({ erro: 'Falha ao mover conversa' });
  }
});

// Atribui (ou remove, mandando funcionario: null) um responsável pela conversa
app.post('/api/conversas/:phoneNumberId/:numero/atribuir', checarSenha, async (req, res) => {
  const { numero, phoneNumberId } = req.params;
  const { funcionario } = req.body;

  try {
    const encontrou = await definirAtribuido(numero, phoneNumberId, funcionario);
    if (!encontrou) return res.status(404).json({ erro: 'Conversa não encontrada' });
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao atribuir conversa:', erro);
    res.status(500).json({ erro: 'Falha ao atribuir conversa' });
  }
});

app.get('/api/push-chave-publica', checarSenha, (req, res) => {
  if (!VAPID_PUBLIC_KEY) {
    return res.status(500).json({ erro: 'Push não configurado no servidor' });
  }
  res.json({ chave: VAPID_PUBLIC_KEY });
});

app.post('/api/push-inscrever', checarSenha, async (req, res) => {
  try {
    await salvarInscricaoPush(req.body);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao salvar inscrição de push:', erro);
    res.status(500).json({ erro: 'Falha ao salvar inscrição' });
  }
});

app.post('/api/push-desinscrever', checarSenha, async (req, res) => {
  try {
    if (req.body.endpoint) await removerInscricaoPush(req.body.endpoint);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao remover inscrição de push:', erro);
    res.status(500).json({ erro: 'Falha ao remover inscrição' });
  }
});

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

app.get('/inbox', (req, res) => {
  res.send(PAGINA_INBOX);
});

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

app.get('/sw.js', (req, res) => {
  res.type('application/javascript').send(`
    self.addEventListener('install', () => self.skipWaiting());
    self.addEventListener('activate', () => self.clients.claim());
    self.addEventListener('fetch', () => {});

    self.addEventListener('push', (event) => {
      let dados = {};
      try { dados = event.data ? event.data.json() : {}; } catch (e) { }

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
<title>Inbox</title>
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
  .btn-nova-conversa { width: 100%; margin-top: 8px; padding: 9px; border-radius: 8px; border: none; background: #25D366; color: white; font-weight: 600; font-size: 13px; cursor: pointer; }
  .btn-nova-conversa:hover { background: #1fb959; }
  .btn-apagar-massa { width: 100%; margin-top: 6px; padding: 8px; border-radius: 8px; border: 1px solid #f0b4b4; background: #fff0f0; color: #b71c1c; font-weight: 600; font-size: 12px; cursor: pointer; }
  .btn-apagar-massa:hover { background: #ffe0e0; }
  .chat-header .btn-apagar { background: #d32f2f55; border: 1px solid #ffffff55; color: white; padding: 6px 10px; border-radius: 16px; font-size: 15px; cursor: pointer; flex-shrink: 0; line-height: 1; }
  .chat-header .btn-apagar:hover { background: #d32f2f88; }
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
  .chat-header .btn-finalizar, .chat-header .btn-bloquear { background: #ffffff22; border: 1px solid #ffffff55; color: white; padding: 6px 12px; border-radius: 16px; font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; flex-shrink: 0; }
  .chat-header .btn-finalizar:hover, .chat-header .btn-bloquear:hover { background: #ffffff3a; }
  .chat-header .btn-bloquear.ativo { background: #d32f2f66; border-color: #ffffff88; }
  .aviso-bloqueado { text-align: center; margin: 12px auto; padding: 6px 14px; background: #fde2e2; color: #b71c1c; border-radius: 12px; font-size: 12px; font-weight: 600; width: fit-content; }
  .conversa-item .selo-bloqueado { font-size: 11px; color: #b71c1c; background: #fde2e2; display: inline-block; padding: 1px 8px; border-radius: 8px; margin-top: 4px; margin-left: 4px; }
  .conversa-item .selo-manual { font-size: 11px; color: #8a6d00; background: #fff6da; display: inline-block; padding: 1px 8px; border-radius: 8px; margin-top: 4px; margin-left: 4px; }
  .conversa-item .selo-atribuido { font-size: 11px; color: #075E54; background: #d9fdd3; display: inline-block; padding: 1px 8px; border-radius: 8px; margin-top: 4px; margin-left: 4px; }
  .chat-header .seletor-cabecalho { background: #ffffff22; border: 1px solid #ffffff55; color: white; padding: 6px 8px; border-radius: 16px; font-size: 12px; cursor: pointer; flex-shrink: 0; }
  .chat-header .seletor-cabecalho option { color: #111; }
  .mensagens { flex: 1; overflow-y: auto; padding: 16px; -webkit-overflow-scrolling: touch; }
  .msg-linha { display: flex; margin-bottom: 10px; }
  .msg-linha.cliente { justify-content: flex-start; }
  .msg-linha.empresa { justify-content: flex-end; }
  .msg { max-width: 65%; padding: 6px 9px 8px 9px; border-radius: 8px; font-size: 14px; white-space: pre-wrap; word-wrap: break-word; position: relative; box-shadow: 0 1px 1px rgba(0,0,0,0.08); }
  .msg.cliente { background: white; border-top-left-radius: 2px; }
  .msg.empresa { background: #d9fdd3; border-top-right-radius: 2px; }
  .msg .hora { font-size: 11px; color: #999; margin-top: 2px; text-align: right; }
  .msg img, .msg video { max-width: 100%; border-radius: 8px; display: block; margin-bottom: 4px; }
  .msg audio { display: block; margin-bottom: 4px; max-width: 100%; }
  .msg .link-arquivo { display: inline-flex; align-items: center; gap: 6px; color: #075E54; font-weight: 600; text-decoration: none; }
  .msg-citacao { background: rgba(0,0,0,0.06); border-left: 3px solid #075E54; border-radius: 6px; padding: 5px 8px; margin-bottom: 5px; font-size: 12.5px; color: #555; cursor: pointer; max-height: 44px; overflow: hidden; }
  .msg-citacao .citacao-nome { font-weight: 700; color: #075E54; }
  .msg-acoes { position: absolute; top: -14px; right: 4px; display: none; gap: 2px; background: white; border-radius: 14px; box-shadow: 0 1px 4px rgba(0,0,0,0.2); padding: 2px 4px; }
  .msg:hover .msg-acoes { display: flex; }
  .msg-acoes button { background: none; border: none; cursor: pointer; font-size: 14px; padding: 2px 4px; line-height: 1; }
  .msg-reacoes { position: absolute; bottom: -10px; right: 6px; background: white; border-radius: 10px; box-shadow: 0 1px 3px rgba(0,0,0,0.2); padding: 1px 5px; font-size: 12px; display: flex; gap: 2px; }
  .enviar-area { display: flex; align-items: flex-end; padding: 10px; background: #f0f2f5; gap: 8px; flex-shrink: 0; position: sticky; bottom: 0; }
  .enviar-area textarea { flex: 1; padding: 10px 14px; border-radius: 20px; border: 1px solid #ccc; font-size: 16px; min-width: 0; font-family: inherit; resize: none; max-height: 120px; line-height: 1.3; }
  .enviar-area button { padding: 10px 20px; background: #25D366; color: white; border: none; border-radius: 20px; cursor: pointer; flex-shrink: 0; }
  .btn-emoji, .btn-anexo { background: none; border: none; font-size: 22px; cursor: pointer; padding: 4px 2px; flex-shrink: 0; line-height: 1; }
  .painel-emoji { position: absolute; bottom: 62px; right: 10px; background: white; border: 1px solid #ddd; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.15); padding: 8px; display: none; grid-template-columns: repeat(6, 1fr); gap: 4px; z-index: 20; }
  .painel-emoji.aberto { display: grid; }
  .painel-emoji span { font-size: 22px; cursor: pointer; text-align: center; padding: 4px; border-radius: 6px; }
  .painel-emoji span:hover { background: #f0f2f5; }
  #painelReacao { grid-template-columns: repeat(6, 1fr); bottom: auto; right: auto; }
  .barra-respondendo { display: flex; align-items: center; justify-content: space-between; background: #f0f2f5; border-left: 4px solid #075E54; border-radius: 6px; padding: 6px 10px; margin: 0 10px 6px 10px; }
  .barra-respondendo-titulo { font-size: 11px; font-weight: 700; color: #075E54; }
  .barra-respondendo-texto { font-size: 12.5px; color: #555; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
  .barra-respondendo-fechar { background: none; border: none; cursor: pointer; font-size: 15px; color: #667781; }
  .modal-previa-midia { max-width: 420px; }
  .modal-previa-midia img, .modal-previa-midia video { max-width: 100%; max-height: 320px; border-radius: 8px; display: block; margin: 0 auto; }
  .vazio { padding: 40px; text-align: center; color: #999; }
  .erro { color: #d32f2f; font-size: 13px; margin-top: 6px; }
  .badge-finalizado { text-align: center; margin: 12px auto; padding: 6px 14px; background: #d9fdd3; color: #075E54; border-radius: 12px; font-size: 12px; font-weight: 600; width: fit-content; }

  .modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: none; align-items: center; justify-content: center; z-index: 100; padding: 16px; }
  .modal-overlay.aberto { display: flex; }
  .modal-caixa { background: white; border-radius: 10px; padding: 20px; width: 100%; max-width: 360px; }
  .modal-caixa h3 { margin: 0 0 4px 0; }
  .modal-caixa label { display: block; font-size: 12px; color: #667781; margin-top: 12px; margin-bottom: 4px; font-weight: 600; }
  .modal-caixa input, .modal-caixa select, .modal-caixa textarea { width: 100%; padding: 8px 10px; border-radius: 6px; border: 1px solid #ccc; font-size: 14px; font-family: inherit; }
  .modal-caixa textarea { resize: vertical; }
  .aviso-modal { font-size: 11px; color: #8a6d00; background: #fff6da; padding: 8px; border-radius: 6px; margin-top: 14px; line-height: 1.4; }
  .modal-botoes { display: flex; gap: 8px; margin-top: 16px; }
  .modal-botoes button { flex: 1; padding: 10px; border-radius: 6px; border: none; cursor: pointer; font-weight: 600; }
  .modal-botoes button.cancelar { background: #f0f2f5; color: #333; }
  .modal-botoes button.confirmar { background: #25D366; color: white; }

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
        <button class="btn-nova-conversa" onclick="abrirModalNovaConversa()">+ Nova conversa</button>
      </div>
      <button id="btnNotificacoes" class="btn-notificacoes" onclick="pedirPermissaoNotificacao()">🔔 Ativar notificações</button>
      <div class="abas-status">
        <div class="aba-status ativa" data-aba="entrada" onclick="mudarAba('entrada')">Entrada <span id="contagemEntrada"></span></div>
        <div class="aba-status" data-aba="esperando" onclick="mudarAba('esperando')">Esperando <span id="contagemEsperando"></span></div>
        <div class="aba-status" data-aba="finalizados" onclick="mudarAba('finalizados')">Finalizados <span id="contagemFinalizados"></span></div>
      </div>
      <button id="btnApagarFinalizadas" class="btn-apagar-massa" style="display:none; margin: 0 12px 8px 12px; width: calc(100% - 24px);" onclick="apagarTodasFinalizadas()">🗑️ Apagar todas as finalizadas</button>
      <div class="lista-conversas-scroll" id="listaConversas"></div>
    </div>
    <div class="chat">
      <div id="chatVazio" class="vazio">Selecione uma conversa à esquerda</div>
      <div id="chatAberto" style="display:none; flex:1; display:flex; flex-direction:column; min-height:0;">
        <div class="chat-header">
          <button class="btn-voltar" onclick="fecharConversaMobile()">‹</button>
          <span id="chatNome" class="nome-cliente"></span>
          <select class="seletor-cabecalho" id="seletorMoverColuna" onchange="moverConversaSelecionada()" title="Mover pra outra aba">
            <option value="">Mover para...</option>
            <option value="entrada">📥 Entrada</option>
            <option value="esperando">⏳ Esperando</option>
            <option value="finalizados">✅ Finalizados</option>
            <option value="automatico">🤖 Automático</option>
          </select>
          <select class="seletor-cabecalho" id="seletorAtribuir" onchange="atribuirConversaSelecionada()" title="Atribuir a um funcionário">
            <option value="">Atribuir a...</option>
          </select>
          <button class="btn-bloquear" id="btnBloquear" onclick="alternarBloqueio()">🚫 Bloquear</button>
          <button class="btn-finalizar" onclick="finalizarAtendimento()">Finalizar atendimento</button>
          <button class="btn-apagar" onclick="apagarConversaAtual()" title="Apagar esta conversa">🗑️</button>
        </div>
        <div class="mensagens" id="mensagensArea"></div>
        <div style="position:relative;">
          <div class="painel-emoji" id="painelEmoji"></div>
          <div class="painel-emoji" id="painelReacao"></div>
          <div class="barra-respondendo" id="barraRespondendo" style="display:none;">
            <div class="barra-respondendo-conteudo">
              <div class="barra-respondendo-titulo">Respondendo</div>
              <div class="barra-respondendo-texto" id="barraRespondendoTexto"></div>
            </div>
            <button class="barra-respondendo-fechar" onclick="cancelarResposta()">✕</button>
          </div>
          <input type="file" id="inputArquivo" style="display:none" onchange="arquivoSelecionadoParaPreview()">
          <div class="enviar-area">
            <button class="btn-anexo" onclick="document.getElementById('inputArquivo').click()" title="Anexar arquivo">📎</button>
            <button class="btn-emoji" onclick="alternarPainelEmoji()">😊</button>
            <textarea id="textoResposta" rows="1" placeholder="Digite uma mensagem" onkeydown="tratarTeclaTexto(event)" oninput="autoRedimensionarTextarea(this)"></textarea>
            <button onclick="enviarResposta()">Enviar</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="modal-overlay" id="modalPreviaMidia">
    <div class="modal-caixa modal-previa-midia">
      <h3>Enviar arquivo</h3>
      <div id="previaMidiaConteudo"></div>
      <label>Legenda (opcional)</label>
      <textarea id="legendaMidiaInput" rows="2" placeholder="Escreva uma legenda..."></textarea>
      <div class="modal-botoes">
        <button class="cancelar" onclick="cancelarPreviaMidia()">Cancelar</button>
        <button class="confirmar" onclick="confirmarEnvioMidia()">Enviar</button>
      </div>
    </div>
  </div>
</div>

<div class="modal-overlay" id="modalNovaConversa">
  <div class="modal-caixa">
    <h3>Nova conversa</h3>
    <label>Número do cliente (com código do país, só números)</label>
    <input type="text" id="novoNumeroInput" placeholder="Ex: 5511999998888">
    <label>Enviar a partir de</label>
    <select id="novoPortalSelect"></select>

    <label>Tipo de envio</label>
    <select id="novoTipoEnvioSelect" onchange="atualizarTipoEnvioModal()">
      <option value="livre">Mensagem livre (só funciona se já falou nas últimas 24h)</option>
      <option value="template">Modelo aprovado (funciona com qualquer contato)</option>
    </select>

    <div id="blocoMensagemLivre">
      <label>Mensagem</label>
      <textarea id="novaMensagemInput" rows="3" placeholder="Escreva a primeira mensagem..."></textarea>
    </div>

    <div id="blocoTemplate" style="display:none;">
      <label>Modelo</label>
      <select id="novoTemplateSelect" onchange="renderizarParametrosTemplate()"></select>
      <div id="blocoParametrosTemplate"></div>
    </div>

    <div class="aviso-modal" id="avisoModalEnvio">⚠️ Isso só funciona se esse número já falou com você nas últimas 24h. Pra números que nunca entraram em contato, escolha "Modelo aprovado" acima.</div>
    <div class="modal-botoes">
      <button class="cancelar" onclick="fecharModalNovaConversa()">Cancelar</button>
      <button class="confirmar" onclick="enviarNovaConversa()">Iniciar conversa</button>
    </div>
  </div>
</div>

<script>
const NOMES_LOJAS = ${JSON.stringify(
  Object.fromEntries(Object.entries(CONFIG_LOJAS).map(([numero, cfg]) => [numero, cfg.nomeEmpresa]))
)};

let senha = '';
let numeroAtivo = null;
let phoneNumberIdAtivo = null;
let ultimaLista = [];
let abaAtiva = 'entrada';
let primeiroCarregamento = true;
let contatoBloqueado = false;
const ultimaHoraConhecida = new Map();
const cacheMidiaUrls = new Map();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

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
  } catch (e) { }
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

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

let pushAtivo = false;

function inscreverPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    console.warn('Este navegador não suporta push de verdade.');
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
      console.log('Inscrito em notificações push.');
    })
    .catch(erro => console.error('Erro ao se inscrever em push:', erro));
}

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

function mostrarNotificacaoBanner(c) {
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    console.warn('Notificação não mostrada: permissão não concedida.');
    return;
  }
  if (pushAtivo) return;

  const titulo = c.nome + ' • ' + (NOMES_LOJAS[c.portal] || c.portal);
  const opcoes = {
    body: c.ultimaMensagem,
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: c.phoneNumberId + '|' + c.numero,
    renotify: true,
    vibrate: [200, 100, 200],
    data: { numero: c.numero, phoneNumberId: c.phoneNumberId },
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then(reg => reg.showNotification(titulo, opcoes))
      .then(() => console.log('Notificação enviada via service worker.'))
      .catch(erro => {
        console.error('Falha ao notificar via service worker:', erro);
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
      setInterval(carregarConversas, 5000);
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
  document.getElementById('btnApagarFinalizadas').style.display = aba === 'finalizados' ? 'block' : 'none';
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

function obterMapaPortalParaPhoneNumberId() {
  const mapa = {};
  ultimaLista.forEach(c => {
    if (!mapa[c.portal]) mapa[c.portal] = c.phoneNumberId;
  });
  return mapa;
}

let templatesDisponiveis = [];

function abrirModalNovaConversa() {
  const mapa = obterMapaPortalParaPhoneNumberId();
  const select = document.getElementById('novoPortalSelect');
  const entradas = Object.entries(mapa);

  if (entradas.length === 0) {
    alert('Ainda não há nenhum número com conversas pra escolher. Espere pelo menos uma mensagem chegar em algum dos seus números primeiro.');
    return;
  }

  select.innerHTML = entradas.map(([portal, phoneNumberId]) =>
    '<option value="' + escapeHtml(phoneNumberId) + '">' + escapeHtml(NOMES_LOJAS[portal] || portal) + '</option>'
  ).join('');

  document.getElementById('novoNumeroInput').value = '';
  document.getElementById('novaMensagemInput').value = '';
  document.getElementById('novoTipoEnvioSelect').value = 'livre';
  atualizarTipoEnvioModal();

  fetch('/api/templates', { headers: { 'x-admin-password': senha } })
    .then(r => r.json())
    .then(lista => {
      templatesDisponiveis = lista;
      const templateSelect = document.getElementById('novoTemplateSelect');
      templateSelect.innerHTML = lista.map(t => '<option value="' + escapeHtml(t.nome) + '">' + escapeHtml(t.label) + '</option>').join('');
      renderizarParametrosTemplate();
    })
    .catch(() => { templatesDisponiveis = []; });

  document.getElementById('modalNovaConversa').classList.add('aberto');
}

function renderizarParametrosTemplate() {
  const nomeSelecionado = document.getElementById('novoTemplateSelect').value;
  const template = templatesDisponiveis.find(t => t.nome === nomeSelecionado);
  const container = document.getElementById('blocoParametrosTemplate');
  container.innerHTML = '';
  if (!template || template.parametros.length === 0) return;

  template.parametros.forEach(chave => {
    const label = document.createElement('label');
    label.textContent = chave.charAt(0).toUpperCase() + chave.slice(1);
    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'paramTemplate_' + chave;
    input.placeholder = 'Valor de ' + chave;
    container.appendChild(label);
    container.appendChild(input);
  });
}

function atualizarTipoEnvioModal() {
  const tipo = document.getElementById('novoTipoEnvioSelect').value;
  document.getElementById('blocoMensagemLivre').style.display = tipo === 'livre' ? 'block' : 'none';
  document.getElementById('blocoTemplate').style.display = tipo === 'template' ? 'block' : 'none';
  document.getElementById('avisoModalEnvio').textContent = tipo === 'livre'
    ? '⚠️ Isso só funciona se esse número já falou com você nas últimas 24h. Pra números que nunca entraram em contato, escolha "Modelo aprovado" acima.'
    : '✅ Modelos aprovados funcionam com qualquer contato, mesmo quem nunca falou com você.';
}

function fecharModalNovaConversa() {
  document.getElementById('modalNovaConversa').classList.remove('aberto');
}

function enviarNovaConversa() {
  const numero = document.getElementById('novoNumeroInput').value.trim().replace(/\\D/g, '');
  const phoneNumberId = document.getElementById('novoPortalSelect').value;
  const tipoEnvio = document.getElementById('novoTipoEnvioSelect').value;

  if (!numero || !phoneNumberId) {
    alert('Preenche o número e escolhe o portal.');
    return;
  }

  if (tipoEnvio === 'template') {
    const templateNome = document.getElementById('novoTemplateSelect').value;
    const template = templatesDisponiveis.find(t => t.nome === templateNome);
    if (!templateNome || !template) {
      alert('Escolhe um modelo.');
      return;
    }

    const valores = {};
    let faltouAlgum = false;
    template.parametros.forEach(chave => {
      const valor = (document.getElementById('paramTemplate_' + chave)?.value || '').trim();
      if (!valor) faltouAlgum = true;
      valores[chave] = valor;
    });
    if (faltouAlgum) {
      alert('Preenche todos os campos do modelo.');
      return;
    }

    fetch('/api/enviar-template', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
      body: JSON.stringify({ numero, phoneNumberId, templateNome, valores }),
    })
      .then(r => r.json())
      .then(dados => {
        if (dados.sucesso) {
          fecharModalNovaConversa();
          carregarConversas();
          abrirConversa(numero, phoneNumberId, numero);
        } else {
          alert(dados.erro || 'Erro ao iniciar conversa.');
        }
      })
      .catch(() => alert('Erro ao iniciar conversa'));
    return;
  }

  const texto = document.getElementById('novaMensagemInput').value.trim();
  if (!texto) {
    alert('Escreve a mensagem.');
    return;
  }

  fetch('/api/enviar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
    body: JSON.stringify({ numero, phoneNumberId, texto }),
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) {
        fecharModalNovaConversa();
        carregarConversas();
        abrirConversa(numero, phoneNumberId, numero);
      } else {
        alert(dados.erro || 'Erro ao iniciar conversa.');
      }
    })
    .catch(() => alert('Erro ao iniciar conversa'));
}

function renderizarLista() {
  const portalSelecionado = document.getElementById('seletorPortal').value || 'todos';
  const listaDoPortal = portalSelecionado === 'todos'
    ? ultimaLista
    : ultimaLista.filter(c => c.portal === portalSelecionado);

  document.getElementById('nomeLojaAtual').textContent = portalSelecionado === 'todos'
    ? 'Todos os números'
    : (NOMES_LOJAS[portalSelecionado] || portalSelecionado);

  const entrada = listaDoPortal.filter(c => c.coluna === 'entrada');
  const esperando = listaDoPortal.filter(c => c.coluna === 'esperando');
  const finalizados = listaDoPortal.filter(c => c.coluna === 'finalizados');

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
      (portalSelecionado === 'todos' ? '<div class="portal-tag">' + escapeHtml(NOMES_LOJAS[c.portal] || c.portal) + '</div>' : '') +
      (c.bloqueado ? '<div class="selo-bloqueado">🚫 Bloqueado</div>' : '') +
      (c.movidaManualmente ? '<div class="selo-manual">✋ Movida manualmente</div>' : '') +
      (c.atribuidoA ? '<div class="selo-atribuido">👤 ' + escapeHtml(c.atribuidoA) + '</div>' : '');
    container.appendChild(div);
  });
}

let funcionariosDisponiveis = [];

function abrirConversa(numero, phoneNumberId, nome) {
  numeroAtivo = numero;
  phoneNumberIdAtivo = phoneNumberId;
  document.getElementById('chatVazio').style.display = 'none';
  document.getElementById('chatAberto').style.display = 'flex';
  document.getElementById('chatNome').textContent = nome + ' (' + numero + ')';
  document.querySelector('.container').classList.add('mostrando-chat');
  carregarConversas();
  carregarFuncionarios();
  atualizarMensagensSeAberta();
}

// Busca a lista de funcionários (uma vez só, fica em cache) e preenche o seletor
function carregarFuncionarios() {
  if (funcionariosDisponiveis.length > 0) return;
  fetch('/api/funcionarios', { headers: { 'x-admin-password': senha } })
    .then(r => r.json())
    .then(lista => {
      funcionariosDisponiveis = lista;
      const select = document.getElementById('seletorAtribuir');
      select.innerHTML = '<option value="">Atribuir a...</option>' +
        lista.map(nome => '<option value="' + escapeHtml(nome) + '">👤 ' + escapeHtml(nome) + '</option>').join('') +
        '<option value="__ninguem__">🚫 Ninguém (remover)</option>';
    })
    .catch(() => { funcionariosDisponiveis = []; });
}

// Move a conversa aberta pra outra coluna (ou volta ao automático)
function moverConversaSelecionada() {
  const select = document.getElementById('seletorMoverColuna');
  const valor = select.value;
  select.value = '';
  if (!valor || !numeroAtivo || !phoneNumberIdAtivo) return;

  const coluna = valor === 'automatico' ? null : valor;

  fetch('/api/conversas/' + encodeURIComponent(phoneNumberIdAtivo) + '/' + encodeURIComponent(numeroAtivo) + '/mover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
    body: JSON.stringify({ coluna }),
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) {
        carregarConversas();
      } else {
        alert(dados.erro || 'Erro ao mover conversa');
      }
    })
    .catch(() => alert('Erro ao mover conversa'));
}

// Atribui a conversa aberta a um funcionário (ou remove a atribuição)
function atribuirConversaSelecionada() {
  const select = document.getElementById('seletorAtribuir');
  const valor = select.value;
  select.value = '';
  if (!valor || !numeroAtivo || !phoneNumberIdAtivo) return;

  const funcionario = valor === '__ninguem__' ? null : valor;

  fetch('/api/conversas/' + encodeURIComponent(phoneNumberIdAtivo) + '/' + encodeURIComponent(numeroAtivo) + '/atribuir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
    body: JSON.stringify({ funcionario }),
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) {
        carregarConversas();
      } else {
        alert(dados.erro || 'Erro ao atribuir conversa');
      }
    })
    .catch(() => alert('Erro ao atribuir conversa'));
}

function fecharConversaMobile() {
  document.querySelector('.container').classList.remove('mostrando-chat');
}

function carregarMidiaEm(elemento, mensagemId, atributo) {
  if (cacheMidiaUrls.has(mensagemId)) {
    elemento[atributo] = cacheMidiaUrls.get(mensagemId);
    return;
  }
  fetch('/api/midia/' + mensagemId, { headers: { 'x-admin-password': senha } })
    .then(r => r.blob())
    .then(blob => {
      const url = URL.createObjectURL(blob);
      cacheMidiaUrls.set(mensagemId, url);
      elemento[atributo] = url;
    })
    .catch(() => {});
}

function elementoMidia(m) {
  const container = document.createElement('div');

  // Mídia já apagada pela limpeza automática (mais de 3 dias)
  if (m.temMidia === false) {
    container.textContent = '🕒 Mídia removida automaticamente (mais de 3 dias)';
    container.style.cssText = 'font-size:12px;color:#8a6d00;background:#fff6da;padding:6px 8px;border-radius:6px;margin-bottom:4px;';
    return container;
  }

  if (m.tipo === 'image' || m.tipo === 'sticker') {
    const img = document.createElement('img');
    carregarMidiaEm(img, m.id, 'src');
    container.appendChild(img);
  } else if (m.tipo === 'video') {
    const video = document.createElement('video');
    video.controls = true;
    carregarMidiaEm(video, m.id, 'src');
    container.appendChild(video);
  } else if (m.tipo === 'audio') {
    const audio = document.createElement('audio');
    audio.controls = true;
    carregarMidiaEm(audio, m.id, 'src');
    container.appendChild(audio);
  } else {
    const link = document.createElement('a');
    link.className = 'link-arquivo';
    link.textContent = '📎 ' + (m.midiaNome || 'Arquivo');
    link.target = '_blank';
    carregarMidiaEm(link, m.id, 'href');
    container.appendChild(link);
  }

  return container;
}

function atualizarBotaoBloqueio() {
  const btn = document.getElementById('btnBloquear');
  btn.textContent = contatoBloqueado ? '✅ Desbloquear' : '🚫 Bloquear';
  btn.classList.toggle('ativo', contatoBloqueado);
}

let mensagensCarregadas = [];
let respostaAtivaId = null;

function textoResumoMensagem(m) {
  if (!m) return '';
  if (m.tipo && m.tipo !== 'texto') return legendaResumoTipo(m.tipo) + (m.texto ? ' ' + m.texto : '');
  return m.texto || '';
}

function legendaResumoTipo(tipo) {
  const mapa = { image: '📷 Foto', video: '🎥 Vídeo', audio: '🎵 Áudio', document: '📎 Documento', sticker: '😀 Figurinha' };
  return mapa[tipo] || '';
}

// Mostra um selinho de status (✓ enviado, ✓✓ entregue, ✓✓ azul = lida, ⚠️ falhou)
// pra mensagens da empresa — inclusive as que vieram de outro sistema (ex: loja)
function textoStatusEnvio(m) {
  if (m.de !== 'empresa' || !m.statusEnvio) return '';
  const mapa = {
    sent: ' ✓',
    delivered: ' ✓✓',
    read: ' ✓✓ (lida)',
    failed: ' ⚠️ falhou',
  };
  return mapa[m.statusEnvio] || '';
}

function atualizarMensagensSeAberta() {
  if (!numeroAtivo || !phoneNumberIdAtivo) return;
  fetch('/api/conversas/' + encodeURIComponent(phoneNumberIdAtivo) + '/' + encodeURIComponent(numeroAtivo), { headers: { 'x-admin-password': senha } })
    .then(r => r.json())
    .then(dados => {
      contatoBloqueado = !!dados.bloqueado;
      atualizarBotaoBloqueio();
      mensagensCarregadas = dados.mensagens;

      const area = document.getElementById('mensagensArea');
      const rolarParaFinal = (area.scrollTop + area.clientHeight >= area.scrollHeight - 40);
      area.innerHTML = '';

      dados.mensagens.forEach(m => {
        const linha = document.createElement('div');
        linha.className = 'msg-linha ' + m.de;

        const div = document.createElement('div');
        div.className = 'msg ' + m.de;

        const acoes = document.createElement('div');
        acoes.className = 'msg-acoes';
        const btnResponder = document.createElement('button');
        btnResponder.textContent = '↩️';
        btnResponder.title = 'Responder';
        btnResponder.onclick = (ev) => { ev.stopPropagation(); responderMensagem(m.id); };
        const btnReagir = document.createElement('button');
        btnReagir.textContent = '😊';
        btnReagir.title = 'Reagir';
        btnReagir.onclick = (ev) => { ev.stopPropagation(); abrirPainelReacao(m.id, ev); };
        acoes.appendChild(btnResponder);
        acoes.appendChild(btnReagir);
        div.appendChild(acoes);

        if (m.respostaParaId) {
          const original = mensagensCarregadas.find(x => x.id === m.respostaParaId);
          const citacao = document.createElement('div');
          citacao.className = 'msg-citacao';
          citacao.innerHTML = '<div class="citacao-nome">' + (original ? (original.de === 'cliente' ? 'Cliente' : 'Você') : 'Mensagem') + '</div>' +
            escapeHtml(textoResumoMensagem(original).slice(0, 120));
          citacao.onclick = () => rolarAteMensagem(m.respostaParaId);
          div.appendChild(citacao);
        }

        if (m.tipo && m.tipo !== 'texto') {
          div.appendChild(elementoMidia(m));
          if (m.texto) {
            const legenda = document.createElement('div');
            legenda.textContent = m.texto;
            div.appendChild(legenda);
          }
        } else {
          const textoDiv = document.createElement('div');
          textoDiv.innerHTML = escapeHtml(m.texto);
          div.appendChild(textoDiv);
        }

        const horaDiv = document.createElement('div');
        horaDiv.className = 'hora';
        horaDiv.textContent = new Date(m.hora).toLocaleString('pt-BR') + textoStatusEnvio(m);
        div.appendChild(horaDiv);

        if (m.reacaoCliente || m.reacaoEmpresa) {
          const reacoes = document.createElement('div');
          reacoes.className = 'msg-reacoes';
          if (m.reacaoCliente) reacoes.appendChild(document.createTextNode(m.reacaoCliente));
          if (m.reacaoEmpresa) reacoes.appendChild(document.createTextNode(m.reacaoEmpresa));
          div.appendChild(reacoes);
        }

        div.id = 'msg-' + m.id;
        linha.appendChild(div);
        area.appendChild(linha);
      });
      if (dados.bloqueado) {
        const aviso = document.createElement('div');
        aviso.className = 'aviso-bloqueado';
        aviso.textContent = '🚫 Contato bloqueado — o bot não responde automaticamente';
        area.appendChild(aviso);
      }
      if (dados.finalizado) {
        const badge = document.createElement('div');
        badge.className = 'badge-finalizado';
        badge.textContent = '✅ Atendimento finalizado';
        area.appendChild(badge);
      }
      if (rolarParaFinal) area.scrollTop = area.scrollHeight;
    });
}

const EMOJIS_COMUNS = ['😀','😂','😊','😍','👍','🙏','❤️','🎉','😉','😢','😮','🔥','✅','❌','⏰','📦','💳','🙌','😅','🤔'];
const EMOJIS_REACAO = ['👍','❤️','😂','😮','😢','🙏'];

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
  autoRedimensionarTextarea(input);
}

function tratarTeclaTexto(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    enviarResposta();
  }
}

function autoRedimensionarTextarea(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

function responderMensagem(mensagemId) {
  const original = mensagensCarregadas.find(m => m.id === mensagemId);
  if (!original) return;
  respostaAtivaId = mensagemId;
  document.getElementById('barraRespondendoTexto').textContent = textoResumoMensagem(original);
  document.getElementById('barraRespondendo').style.display = 'flex';
  document.getElementById('textoResposta').focus();
}

function cancelarResposta() {
  respostaAtivaId = null;
  document.getElementById('barraRespondendo').style.display = 'none';
}

function rolarAteMensagem(mensagemId) {
  const el = document.getElementById('msg-' + mensagemId);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

let mensagemParaReagir = null;

function abrirPainelReacao(mensagemId, event) {
  mensagemParaReagir = mensagemId;
  const painel = document.getElementById('painelReacao');
  painel.innerHTML = '';
  EMOJIS_REACAO.forEach(e => {
    const span = document.createElement('span');
    span.textContent = e;
    span.onclick = () => reagirMensagem(e);
    painel.appendChild(span);
  });

  const botao = event.currentTarget;
  const areaEnvio = document.querySelector('.enviar-area').getBoundingClientRect();
  const posicaoBotao = botao.getBoundingClientRect();
  painel.style.left = Math.max(10, posicaoBotao.left - areaEnvio.left - 100) + 'px';
  painel.classList.add('aberto');
}

function reagirMensagem(emoji) {
  const painel = document.getElementById('painelReacao');
  painel.classList.remove('aberto');
  if (!mensagemParaReagir || !numeroAtivo || !phoneNumberIdAtivo) return;

  fetch('/api/reagir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
    body: JSON.stringify({ numero: numeroAtivo, phoneNumberId: phoneNumberIdAtivo, mensagemId: mensagemParaReagir, emoji }),
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) atualizarMensagensSeAberta();
      else alert(dados.erro || 'Erro ao reagir');
    })
    .catch(() => alert('Erro ao reagir'))
    .finally(() => { mensagemParaReagir = null; });
}

function enviarResposta() {
  const input = document.getElementById('textoResposta');
  const texto = input.value.trim();
  if (!texto || !numeroAtivo || !phoneNumberIdAtivo) return;
  document.getElementById('painelEmoji').classList.remove('aberto');

  fetch('/api/enviar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': senha },
    body: JSON.stringify({ numero: numeroAtivo, phoneNumberId: phoneNumberIdAtivo, texto, respostaParaId: respostaAtivaId }),
  })
    .then(r => r.json())
    .then(() => {
      input.value = '';
      autoRedimensionarTextarea(input);
      cancelarResposta();
      atualizarMensagensSeAberta();
    })
    .catch(() => alert('Erro ao enviar mensagem'));
}

let arquivoParaEnviar = null;

function arquivoSelecionadoParaPreview() {
  const inputArquivo = document.getElementById('inputArquivo');
  const arquivo = inputArquivo.files[0];
  if (!arquivo) return;
  arquivoParaEnviar = arquivo;

  const conteudo = document.getElementById('previaMidiaConteudo');
  conteudo.innerHTML = '';

  if (arquivo.type.startsWith('image/')) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(arquivo);
    conteudo.appendChild(img);
  } else if (arquivo.type.startsWith('video/')) {
    const video = document.createElement('video');
    video.src = URL.createObjectURL(arquivo);
    video.controls = true;
    conteudo.appendChild(video);
  } else if (arquivo.type.startsWith('audio/')) {
    const audio = document.createElement('audio');
    audio.src = URL.createObjectURL(arquivo);
    audio.controls = true;
    conteudo.appendChild(audio);
  } else {
    const p = document.createElement('div');
    p.textContent = '📎 ' + arquivo.name;
    conteudo.appendChild(p);
  }

  document.getElementById('legendaMidiaInput').value = '';
  document.getElementById('modalPreviaMidia').classList.add('aberto');
}

function cancelarPreviaMidia() {
  document.getElementById('modalPreviaMidia').classList.remove('aberto');
  document.getElementById('inputArquivo').value = '';
  arquivoParaEnviar = null;
}

function confirmarEnvioMidia() {
  if (!arquivoParaEnviar || !numeroAtivo || !phoneNumberIdAtivo) return;

  const legenda = document.getElementById('legendaMidiaInput').value.trim();

  const form = new FormData();
  form.append('numero', numeroAtivo);
  form.append('phoneNumberId', phoneNumberIdAtivo);
  form.append('legenda', legenda);
  form.append('arquivo', arquivoParaEnviar);
  if (respostaAtivaId) form.append('respostaParaId', respostaAtivaId);

  fetch('/api/enviar-midia', {
    method: 'POST',
    headers: { 'x-admin-password': senha },
    body: form,
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) {
        cancelarPreviaMidia();
        cancelarResposta();
        atualizarMensagensSeAberta();
      } else {
        alert(dados.erro || 'Erro ao enviar arquivo');
      }
    })
    .catch(() => alert('Erro ao enviar arquivo'));
}

function finalizarAtendimento() {
  if (!numeroAtivo || !phoneNumberIdAtivo) return;
  if (!confirm('Finalizar este atendimento? Da próxima vez que esse cliente escrever, ele vai receber a mensagem de boas-vindas de novo.')) {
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

// Apaga a conversa aberta por completo (mensagens + contato) — só do nosso
// lado, não mexe em nada no celular do cliente. Não tem como desfazer.
function apagarConversaAtual() {
  if (!numeroAtivo || !phoneNumberIdAtivo) return;
  if (!confirm('Apagar esta conversa por completo? Isso remove todo o histórico da sua inbox e NÃO pode ser desfeito.\\n\\n(Isso não apaga nada no WhatsApp do cliente — só some daqui do seu painel.)')) {
    return;
  }

  fetch('/api/conversas/' + encodeURIComponent(phoneNumberIdAtivo) + '/' + encodeURIComponent(numeroAtivo), {
    method: 'DELETE',
    headers: { 'x-admin-password': senha },
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) {
        numeroAtivo = null;
        phoneNumberIdAtivo = null;
        document.getElementById('chatAberto').style.display = 'none';
        document.getElementById('chatVazio').style.display = 'block';
        document.querySelector('.container').classList.remove('mostrando-chat');
        carregarConversas();
      } else {
        alert(dados.erro || 'Erro ao apagar conversa');
      }
    })
    .catch(() => alert('Erro ao apagar conversa'));
}

// Apaga de uma vez todas as conversas que estão na aba "Finalizados"
function apagarTodasFinalizadas() {
  if (!confirm('Apagar TODAS as conversas finalizadas de uma vez? Isso é permanente e não pode ser desfeito.\\n\\n(Só apaga da sua inbox — não mexe em nada no WhatsApp dos clientes.)')) {
    return;
  }

  fetch('/api/conversas/apagar-finalizadas', {
    method: 'POST',
    headers: { 'x-admin-password': senha },
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) {
        alert(dados.apagadas + ' conversa(s) apagada(s).');
        if (numeroAtivo) {
          numeroAtivo = null;
          phoneNumberIdAtivo = null;
          document.getElementById('chatAberto').style.display = 'none';
          document.getElementById('chatVazio').style.display = 'block';
          document.querySelector('.container').classList.remove('mostrando-chat');
        }
        carregarConversas();
      } else {
        alert(dados.erro || 'Erro ao apagar conversas finalizadas');
      }
    })
    .catch(() => alert('Erro ao apagar conversas finalizadas'));
}

function alternarBloqueio() {
  if (!numeroAtivo || !phoneNumberIdAtivo) return;

  const acao = contatoBloqueado ? 'desbloquear' : 'bloquear';
  const mensagemConfirmacao = contatoBloqueado
    ? 'Desbloquear este contato? O bot volta a responder normalmente pra ele.'
    : 'Bloquear este contato? O bot para de responder automaticamente (saudação, menu, etc). Você ainda pode responder manualmente se quiser.';

  if (!confirm(mensagemConfirmacao)) return;

  fetch('/api/conversas/' + encodeURIComponent(phoneNumberIdAtivo) + '/' + encodeURIComponent(numeroAtivo) + '/' + acao, {
    method: 'POST',
    headers: { 'x-admin-password': senha },
  })
    .then(r => r.json())
    .then(dados => {
      if (dados.sucesso) {
        atualizarMensagensSeAberta();
        carregarConversas();
      } else {
        alert(dados.erro || 'Erro ao atualizar bloqueio');
      }
    })
    .catch(() => alert('Erro ao atualizar bloqueio'));
}

function escapeHtml(texto) {
  const div = document.createElement('div');
  div.textContent = texto || '';
  return div.innerHTML;
}
</script>

</body>
</html>`;

app.get('/', (req, res) => {
  res.send('Webhook do WhatsApp rodando ✅ — acesse /inbox para ver as conversas.');
});

const PORT = process.env.PORT || 3000;

iniciarBanco()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Servidor rodando na porta ${PORT}`);
      limparMidiasAntigas();
    });
  })
  .catch(erro => {
    console.error('Erro ao iniciar o banco de dados:', erro);
    process.exit(1);
  });
