let getSessao, atualizarEstado, adicionarHistorico, limparSessao;
let sendMessage = async () => ({ ok: false });
try { ({ getSessao, atualizarEstado, adicionarHistorico, limparSessao } = require('./sessions')); } catch(e) { console.error('[Chatbot] Erro ao carregar sessions:', e.message); }
try { sendMessage = require('./service').sendMessage; } catch(e) { console.error('[Chatbot] Erro ao carregar service:', e.message); }
let db = null;
try { db = require('../database').db; } catch(e) { console.error('[Chatbot] Erro ao carregar database:', e.message); }
const { loadConfig, calcularTaxaEntrega, formatarMoeda, getServerHost, montarLinkCardapio, normalize } = require('../utils');

let ioRef = null;
function setIO(io) { ioRef = io; }

async function sendAndEmit(telefone, texto, tipoMsg) {
  const resultado = await sendMessage(telefone, texto);
  if (ioRef) {
    ioRef.emit('whatsapp:chat', {
      telefone,
      mensagem: texto,
      tipo: tipoMsg || 'enviado'
    });
  }
  if (!resultado || !resultado.ok) {
    console.error('[Chatbot] Falha ao enviar mensagem para', telefone, ':', resultado);
  }
  return resultado;
}

function getSaudacao() {
  const hora = new Date().getHours();
  if (hora >= 5 && hora < 12) return 'Bom dia';
  if (hora >= 12 && hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

function isHorarioFuncionamento() {
  const config = loadConfig();
  const wa = config.whatsapp || {};
  const agora = new Date();
  const dia = agora.getDay();
  const hora = agora.getHours();
  const minutos = agora.getMinutes();
  const horaAtual = hora + minutos / 60;

  if (dia === 0) {
    const inicio = parseFloat(wa.horario_domingo_inicio || '8') || 8;
    const fim = parseFloat(wa.horario_domingo_fim || '18') || 18;
    return horaAtual >= inicio && horaAtual < fim;
  }
  const inicio = parseFloat(wa.horario_inicio || '8') || 8;
  const fim = parseFloat(wa.horario_fim || '22') || 22;
  return horaAtual >= inicio && horaAtual < fim;
}

function getHorarioFuncionamento() {
  const config = loadConfig();
  const wa = config.whatsapp || {};
  const iniSeg = wa.horario_inicio || '8';
  const fimSeg = wa.horario_fim || '22';
  const iniDom = wa.horario_domingo_inicio || '8';
  const fimDom = wa.horario_domingo_fim || '18';
  return `Segunda a Sabado das ${iniSeg}h as ${fimSeg}h | Domingo das ${iniDom}h as ${fimDom}h`;
}

function isTransbordo(texto) {
  const t = normalize(texto);
  return t === '0' || t.includes('atendente') || t.includes('operador') || t.includes('humano') || t.includes('pessoa');
}

function parseQuantidade(texto) {
  const t = normalize(texto);
  const mapa = {
    'um': 1, 'uma': 1, '1': 1, 'um': 1,
    'dois': 2, 'duas': 2, '2': 2,
    'tres': 3, '3': 3,
    'quatro': 4, '4': 4,
    'cinco': 5, '5': 5,
    'seis': 6, '6': 6,
    'sete': 7, '7': 7,
    'oito': 8, '8': 8,
    'nove': 9, '9': 9,
    'dez': 10, '10': 10
  };
  if (mapa[t]) return mapa[t];
  const num = parseInt(t);
  if (!isNaN(num) && num > 0 && num <= 100) return num;
  return 1;
}

function buscarProdutos(termo) {
  if (!db) return [];
  const t = normalize(termo);
  try {
    const produtos = db.prepare('SELECT p.*, e.qtd_cheios, e.qtd_vazios FROM produtos p LEFT JOIN estoque e ON p.id = e.produto_id WHERE p.ativo = 1').all();
    const encontrados = [];
    for (const p of produtos) {
      const nome = normalize(p.nome);
      if (nome.includes(t) || t.includes(nome)) {
        encontrados.push(p);
        continue;
      }
      const palavrasNome = nome.split(/\s+/);
      const palavrasInput = t.split(/\s+/);
      let todosInputEncontrados = true;
      for (const wi of palavrasInput) {
        if (/^\d+$/.test(wi)) continue;
        let encontrado = false;
        for (const wn of palavrasNome) {
          if (wn.includes(wi) || wi.includes(wn)) { encontrado = true; break; }
        }
        if (!encontrado) { todosInputEncontrados = false; break; }
      }
      if (todosInputEncontrados && palavrasInput.some(w => !/^\d+$/.test(w))) {
        encontrados.push(p);
      }
    }
    return encontrados;
  } catch (e) {
    console.error('[Chatbot] Erro ao buscar produtos:', e.message);
    return [];
  }
}

function buscarClientePorTelefone(telefone) {
  if (!db) return null;
  try {
    return db.prepare('SELECT * FROM clientes WHERE telefone = ?').get(telefone);
  } catch (e) { return null; }
}

function criarCliente(dados) {
  if (!db) return null;
  try {
    const existente = db.prepare('SELECT * FROM clientes WHERE telefone = ?').get(dados.telefone);
    if (existente) {
      return existente;
    }
    const r = db.prepare('INSERT INTO clientes (nome, telefone, endereco, bairro, ponto_referencia) VALUES (?, ?, ?, ?, ?)').run(dados.nome, dados.telefone, dados.endereco || '', dados.bairro || '', dados.ponto_referencia || '');
    return db.prepare('SELECT * FROM clientes WHERE id = ?').get(r.lastInsertRowid);
  } catch (e) {
    console.error('[Chatbot] Erro ao criar cliente:', e.message);
    return null;
  }
}

function getBairros() {
  if (!db) return [];
  try {
    return db.prepare('SELECT nome, taxa_entrega FROM bairros ORDER BY nome').all();
  } catch (e) { return []; }
}

function montarResumo(sessao) {
  let texto = '*Resumo do Pedido:*\n\n';
  sessao.itensPedido.forEach((item, i) => {
    texto += `${item.quantidade}x ${item.nome} - ${formatarMoeda(item.subtotal)}\n`;
    if (item.troca_vasilhame) texto += `  (Troca vasilhame)\n`;
  });
  texto += `\n*Produtos: ${formatarMoeda(sessao.valorTotal)}*\n`;
  if (sessao.tipoEntrega === 'ENTREGA') {
    const taxa = calcularTaxaEntrega(db, sessao.dadosCliente.bairro);
    texto += `Taxa entrega (${sessao.dadosCliente.bairro || 'N/A'}): ${formatarMoeda(taxa)}\n`;
    texto += `*Total: ${formatarMoeda(sessao.valorTotal + taxa)}*\n`;
  } else {
    texto += `*Total: ${formatarMoeda(sessao.valorTotal)}*\n`;
  }
  texto += `\nPagamento: ${sessao.formaPagamento || 'A definir'}\n`;
  if (sessao.formaPagamento === 'Dinheiro' && sessao.trocoPara) {
    texto += `Troco para: ${formatarMoeda(sessao.trocoPara)}\n`;
  }
  if (sessao.tipoEntrega === 'ENTREGA') {
    texto += `\nEndereco: ${sessao.dadosCliente.endereco || ''}, ${sessao.dadosCliente.bairro || ''}\n`;
    if (sessao.dadosCliente.ponto_referencia) texto += `Referencia: ${sessao.dadosCliente.ponto_referencia}\n`;
  }
  return texto;
}

async function criarPedidoAPI(sessao) {
  if (!db) {
    console.error('[Chatbot] Database nao disponivel para criar pedido');
    return null;
  }
  try {
    const cliente = criarCliente(sessao.dadosCliente);
    if (!cliente) return null;

    const taxa = sessao.tipoEntrega === 'ENTREGA' ? calcularTaxaEntrega(db, sessao.dadosCliente.bairro) : 0;

    // Validar estoque antes de processar
    for (const item of sessao.itensPedido) {
      if (item.troca_vasilhame) continue;
      const estoque = db.prepare('SELECT qtd_cheios FROM estoque WHERE produto_id = ?').get(item.produto_id);
      const disponivel = estoque ? estoque.qtd_cheios : 0;
      if (disponivel < item.quantidade) {
        console.error(`[Chatbot] Estoque insuficiente para produto ${item.produto_id}: disponivel ${disponivel}, solicitado ${item.quantidade}`);
        return null;
      }
    }

    const formaMap = {
      'PIX': 'PIX',
      'Dinheiro': 'Dinheiro',
      'Cartao Credito': 'Cartao_Credito',
      'Cartao Debito': 'Cartao_Debito',
      'Cartao_Credito': 'Cartao_Credito',
      'Cartao_Debito': 'Cartao_Debito',
      'A_Prazo': 'A_Prazo',
      'Bonificacao': 'Bonificacao'
    };

    const createPedido = db.transaction(() => {
      let valor_produtos = 0;
      for (const item of sessao.itensPedido) {
        valor_produtos += item.preco_unitario * item.quantidade;
      }
      const valor_total = valor_produtos + taxa;

      const r = db.prepare('INSERT INTO vendas (cliente_id, valor_produtos, taxa_entrega, valor_total, forma_pagamento, valor_troco, origem, status, data_hora) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        cliente.id, valor_produtos, taxa, valor_total,
        formaMap[sessao.formaPagamento] || sessao.formaPagamento,
        sessao.formaPagamento === 'Dinheiro' && sessao.trocoPara ? sessao.trocoPara - valor_total : 0,
        'WhatsApp', 'Pendente',
        new Date().toISOString().replace('T', ' ').substring(0, 19)
      );

      const vendaId = r.lastInsertRowid;

      for (const item of sessao.itensPedido) {
        db.prepare('INSERT INTO itens_venda (venda_id, produto_id, quantidade, preco_unitario, tipo_vasilhame) VALUES (?, ?, ?, ?, ?)').run(
          vendaId, item.produto_id, item.quantidade, item.preco_unitario,
          item.troca_vasilhame ? 'Troca' : 'Venda_Completa'
        );
        db.prepare('UPDATE estoque SET qtd_cheios = qtd_cheios - ? WHERE produto_id = ?').run(item.quantidade, item.produto_id);
        if (item.troca_vasilhame) {
          db.prepare('UPDATE estoque SET qtd_vazios = qtd_vazios + ? WHERE produto_id = ?').run(item.quantidade, item.produto_id);
        }
      }

      db.prepare('UPDATE clientes SET data_ultimo_pedido = CURRENT_TIMESTAMP WHERE id = ?').run(cliente.id);

      return { venda_id: vendaId, cliente: cliente.nome, total: valor_total };
    });

    return createPedido();
  } catch (e) {
    console.error('[Chatbot] Erro ao criar pedido:', e.message);
    return null;
  }
}

async function processarMensagem(telefone, texto, io) {
  const config = loadConfig();
  const waAtivo = config.whatsapp?.ativo !== false;

  if (!waAtivo) {
    console.log('[Chatbot] WhatsApp desativado na config. Ignorando mensagem de', telefone);
    return;
  }

  if (!db) {
    console.error('[Chatbot] Database nao disponivel');
    await sendAndEmit(telefone, 'Sistema temporariamente indisponivel. Tente novamente em instantes.');
    return;
  }
  if (!getSessao || !atualizarEstado || !adicionarHistorico || !limparSessao) {
    console.error('[Chatbot] Modulos de sessao nao disponiveis');
    await sendAndEmit(telefone, 'Sistema temporariamente indisponivel. Tente novamente em instantes.');
    return;
  }
  const sessao = getSessao(telefone);
  adicionarHistorico(telefone, 'recebido', texto);

  if (isTransbordo(texto)) {
    await sendAndEmit(telefone, 'Estou transferindo seu atendimento para um de nossos operadores. Aguarde um instante!');
    adicionarHistorico(telefone, 'enviado', 'Transbordo acionado');
    if (io) io.emit('whatsapp:chat', { telefone, mensagem: '[TRANSBORDO] Cliente pediu atendente', tipo: 'sistema' });
    limparSessao(telefone);
    return;
  }

  if (normalize(texto) === 'cancelar' || normalize(texto) === 'voltar') {
    limparSessao(telefone);
    await sendAndEmit(telefone, 'Pedido cancelado. Como posso ajudar?');
    adicionarHistorico(telefone, 'enviado', 'Pedido cancelado');
    return;
  }

  if (normalize(texto) === 'cardapio' || normalize(texto) === 'cardápio' || normalize(texto) === 'lista' || normalize(texto) === 'produtos' || normalize(texto) === 'opcoes' || normalize(texto) === 'menu') {
    const config = loadConfig();
    const nomeEmpresa = config.empresa?.nome_fantasia || config.empresa?.razao_social || 'Deposito';
    await sendAndEmit(telefone, `Digite o numero desejado para ser atendido:\n\n*1* - Fazer Pedido\n*2* - Falar com o ${nomeEmpresa}\n*3* - Finalizar Atendimento`);
    adicionarHistorico(telefone, 'enviado', 'Menu principal enviado');
    atualizarEstado(telefone, 'MENU_PRINCIPAL');
    return;
  }

  switch (sessao.estado) {
    case 'SAUDACAO': {
      if (!isHorarioFuncionamento()) {
        await sendAndEmit(telefone, `O deposito esta fechado no momento.\nHorario de funcionamento: ${getHorarioFuncionamento()}\n\nDeseja deixar um agendamento para a abertura? (Sim/Nao)`);
        adicionarHistorico(telefone, 'enviado', 'Fora de horario');
        atualizarEstado(telefone, 'AGENDAMENTO');
        return;
      }

      const config = loadConfig();
      const nomeEmpresa = config.empresa?.nome_fantasia || config.empresa?.razao_social || 'Deposito';
      const clienteExistente = buscarClientePorTelefone(telefone);
      if (clienteExistente) {
        sessao.dadosCliente.nome = clienteExistente.nome;
        sessao.dadosCliente.endereco = clienteExistente.endereco;
        sessao.dadosCliente.bairro = clienteExistente.bairro;
        sessao.dadosCliente.ponto_referencia = clienteExistente.ponto_referencia;
      }
      const host = getServerHost();
      const saudacao = getSaudacao();
      await sendAndEmit(telefone, `${saudacao}! Bem vindo(a) ao *${nomeEmpresa}*! 😊\n\nAcesse nosso cardapio digital para escolher seus produtos e forma de pagamento.`);
      adicionarHistorico(telefone, 'enviado', 'Saudacao enviada');
      await sendAndEmit(telefone, `${montarLinkCardapio(telefone)}`);
      adicionarHistorico(telefone, 'enviado', 'Link cardapio enviado');
      atualizarEstado(telefone, 'AGUARDANDO_MENU');
      return;
    }

    case 'AGUARDANDO_MENU': {
      const t = normalize(texto);
      const config = loadConfig();
      const nomeEmpresa = config.empresa?.nome_fantasia || config.empresa?.razao_social || 'Deposito';
      const host = getServerHost();

      if (t === '0' || t.includes('atendente') || t.includes('operador') || t.includes('humano') || t.includes('pessoa')) {
        await sendAndEmit(telefone, 'Estou transferindo seu atendimento para um de nossos operadores. Aguarde um instante!');
        adicionarHistorico(telefone, 'enviado', 'Transbordo acionado');
        if (io) io.emit('whatsapp:chat', { telefone, mensagem: '[TRANSBORDO] Cliente pediu atendente', tipo: 'sistema' });
        limparSessao(telefone);
        return;
      }

      if (t === 'cancelar' || t === 'encerrar' || t === 'sair') {
        await sendAndEmit(telefone, 'Atendimento encerrado. Volte sempre!');
        adicionarHistorico(telefone, 'enviado', 'Atendimento encerrado pelo cliente');
        limparSessao(telefone);
        return;
      }

      await sendAndEmit(telefone, `Acesse nosso cardapio digital para fazer seu pedido. Seu pedido sera processado automaticamente!\n\n*0* - Falar com atendente\n*cancelar* - Encerrar atendimento`);
      adicionarHistorico(telefone, 'enviado', 'Instrucao reenviada');
      await sendAndEmit(telefone, `${montarLinkCardapio(telefone)}`);
      adicionarHistorico(telefone, 'enviado', 'Link cardapio reenviado');
      return;
    }

    case 'MENU_PRINCIPAL': {
      const t = normalize(texto);
      const config = loadConfig();
      const nomeEmpresa = config.empresa?.nome_fantasia || config.empresa?.razao_social || 'Deposito';
      const host = getServerHost();

      if (t === '1') {
        await sendAndEmit(telefone, `Acesse nosso cardapio digital para fazer seu pedido.`);
        adicionarHistorico(telefone, 'enviado', 'Instrucao menu');
        await sendAndEmit(telefone, `${montarLinkCardapio(telefone)}`);
        adicionarHistorico(telefone, 'enviado', 'Link menu enviado');
        limparSessao(telefone);
      } else if (t === '2') {
        await sendAndEmit(telefone, `Entre em contato diretamente com o *${nomeEmpresa}*:\n\nTelefone: ${config.empresa?.telefone || 'Nao informado'}\nEmail: ${config.empresa?.email || 'Nao informado'}`);
        adicionarHistorico(telefone, 'enviado', 'Contato enviado');
        limparSessao(telefone);
      } else if (t === '3') {
        await sendAndEmit(telefone, 'Obrigado pela preferencia! Volte sempre!');
        adicionarHistorico(telefone, 'enviado', 'Atendimento finalizado');
        limparSessao(telefone);
      } else {
        await sendAndEmit(telefone, `Opcao invalida.\n\nDigite:\n*1* - Fazer Pedido\n*2* - Falar com o ${nomeEmpresa}\n*3* - Finalizar Atendimento`);
        adicionarHistorico(telefone, 'enviado', 'Opcao invalida menu');
      }
      return;
    }

    case 'AGENDAMENTO': {
      const t = normalize(texto);
      if (t === 'sim' || t === 's') {
        await sendAndEmit(telefone, 'Horario de funcionamento:\n' + getHorarioFuncionamento() + '\n\nAguuardamos voce na abertura! Para que horario deseja agendar?');
        adicionarHistorico(telefone, 'enviado', 'Agendamento registrado');
        limparSessao(telefone);
      } else {
        await sendAndEmit(telefone, 'Certo! Estamos a disposicao. Bons momentos!');
        adicionarHistorico(telefone, 'enviado', 'Encerrado sem agendamento');
        limparSessao(telefone);
      }
      return;
    }

    case 'PEDIDO': {
      if (!sessao.dadosCliente.nome) {
        if (texto.length > 1 && texto.length < 100) {
          sessao.dadosCliente.nome = texto;
          try {
            const produtos = db.prepare('SELECT p.*, e.qtd_cheios FROM produtos p LEFT JOIN estoque e ON p.id = e.produto_id WHERE p.ativo = 1 ORDER BY p.categoria, p.nome').all();
            let msg = `Ola ${texto}! Bem vindo(a)!\n\n*Produtos disponiveis:*\n\n`;
            let catAtual = '';
            produtos.forEach((p, i) => {
              if (p.categoria !== catAtual) {
                catAtual = p.categoria;
                msg += `\n*${catAtual}:*\n`;
              }
              const est = (p.qtd_cheios != null && p.qtd_cheios > 0) ? `(${p.qtd_cheios} disp.)` : '(sem estoque)';
              msg += `*${i + 1}.* ${p.nome} - ${formatarMoeda(p.preco_venda)} ${est}\n`;
            });
            msg += `\nEnvie o *numero* do produto e a *quantidade*.\nEx: *1 3* (3x Agua 20L)\nOu *1* (1x do produto 1)`;
            sessao.produtoAtual = { opcoes: produtos };
            await sendAndEmit(telefone, msg);
            adicionarHistorico(telefone, 'enviado', 'Catalogo enviado apos nome');
            atualizarEstado(telefone, 'SELECAO_PRODUTO');
          } catch (e) {
            await sendAndEmit(telefone, `Ola ${texto}! Envie seu pedido (produto e quantidade).\n\nExemplo: *2 aguas 20L*\n\nOu digite *cardapio* para ver os produtos.`);
            adicionarHistorico(telefone, 'enviado', 'Nome salvo, pedindo pedido');
            atualizarEstado(telefone, 'PEDIDO');
          }
        } else {
          await sendAndEmit(telefone, 'Por favor, informe seu nome:');
          adicionarHistorico(telefone, 'enviado', 'Nome invalido, tentando novamente');
        }
        return;
      }

      const txtNorm = normalize(texto);
      if (txtNorm === 'finalizar' || txtNorm === 'fechar' || txtNorm === 'concluir') {
        if (sessao.itensPedido.length === 0) {
          await sendAndEmit(telefone, 'Seu pedido esta vazio. Envie o produto desejado.');
          adicionarHistorico(telefone, 'enviado', 'Pedido vazio ao finalizar');
          return;
        }
        await sendAndEmit(telefone, 'Pedido para *entrega* ou *retirada* no balcao?\n\n*1.* Entrega\n*2.* Retirada');
        adicionarHistorico(telefone, 'enviado', 'Pedindo tipo de pedido');
        atualizarEstado(telefone, 'TIPO_PEDIDO');
        return;
      }

      const quantExtraida = parseQuantidade(texto);
      const produtos = buscarProdutos(texto);
      if (produtos.length === 0) {
        await sendAndEmit(telefone, 'Nao encontrei esse produto. Envie o nome e a quantidade.\n\nOu digite *cardapio* para ver os produtos disponiveis.');
        adicionarHistorico(telefone, 'enviado', 'Produto nao encontrado');
        return;
      }

      if (produtos.length === 1) {
        const p = produtos[0];
        const quant = quantExtraida;
        const temVasilhameVazio = p.requer_vasilhame;

        if (temVasilhameVazio) {
          sessao.produtoAtual = { ...p, quantidade: quant };
          await sendAndEmit(telefone, `${p.nome} - ${formatarMoeda(p.preco_venda)}\n\nVoce tem o casco/vasilhame vazio para troca?\n\n*Sim* - Refil (troca)\n*Nao* - Refil + vasilhame novo`);
          adicionarHistorico(telefone, 'enviado', 'Perguntando sobre vasilhame');
          atualizarEstado(telefone, 'VASILHAME');
        } else {
          const subtotal = p.preco_venda * quant;
          sessao.itensPedido.push({
            produto_id: p.id, nome: p.nome, quantidade: quant,
            preco_unitario: p.preco_venda, subtotal, troca_vasilhame: false
          });
          sessao.valorTotal += subtotal;
          await sendAndEmit(telefone, `${quant}x ${p.nome} - ${formatarMoeda(subtotal)}\n\nTotal parcial: ${formatarMoeda(sessao.valorTotal)}\n\nEnvie mais itens ou digite *finalizar*.`);
          adicionarHistorico(telefone, 'enviado', 'Item adicionado ao pedido');
        }
      } else {
        let msg = 'Encontrei varios produtos:\n\n';
        produtos.forEach((p, i) => {
          msg += `*${i + 1}.* ${p.nome} - ${formatarMoeda(p.preco_venda)}\n`;
        });
        msg += '\nEnvie o *numero* do produto desejado:';
        sessao.produtoAtual = { opcoes: produtos, quantidade: quantExtraida };
        await sendAndEmit(telefone, msg);
        adicionarHistorico(telefone, 'enviado', 'Lista de produtos para selecao');
        atualizarEstado(telefone, 'SELECAO_PRODUTO');
      }
      return;
    }

    case 'SELECAO_PRODUTO': {
      const txtNorm2 = normalize(texto);
      if (txtNorm2 === 'finalizar' || txtNorm2 === 'fechar' || txtNorm2 === 'concluir') {
        if (sessao.itensPedido.length === 0) {
          await sendAndEmit(telefone, 'Seu pedido esta vazio. Envie o produto desejado.');
          adicionarHistorico(telefone, 'enviado', 'Pedido vazio ao finalizar');
          return;
        }
        await sendAndEmit(telefone, 'Pedido para *entrega* ou *retirada* no balcao?\n\n*1.* Entrega\n*2.* Retirada');
        adicionarHistorico(telefone, 'enviado', 'Pedindo tipo de pedido');
        atualizarEstado(telefone, 'TIPO_PEDIDO');
        return;
      }

      if (sessao.produtoAtual && sessao.produtoAtual.opcoes) {
        const partes = normalize(texto).split(/\s+/);
        const idx = parseInt(partes[0]) - 1;
        const quant = partes.length > 1 ? parseInt(partes[1]) || 1 : 1;

        if (idx >= 0 && idx < sessao.produtoAtual.opcoes.length) {
          const p = sessao.produtoAtual.opcoes[idx];
          if (p.requer_vasilhame) {
            sessao.produtoAtual = { ...p, quantidade: quant };
            await sendAndEmit(telefone, `${p.nome} - ${formatarMoeda(p.preco_venda)}\n\nVoce tem o casco/vasilhame vazio para troca?\n\n*Sim* - Refil (troca)\n*Nao* - Refil + vasilhame novo`);
            adicionarHistorico(telefone, 'enviado', 'Perguntando sobre vasilhame');
            atualizarEstado(telefone, 'VASILHAME');
          } else {
            const subtotal = p.preco_venda * quant;
            sessao.itensPedido.push({
              produto_id: p.id, nome: p.nome, quantidade: quant,
              preco_unitario: p.preco_venda, subtotal, troca_vasilhame: false
            });
            sessao.valorTotal += subtotal;
            await sendAndEmit(telefone, `${quant}x ${p.nome} - ${formatarMoeda(subtotal)}\n\nTotal parcial: ${formatarMoeda(sessao.valorTotal)}`);
            adicionarHistorico(telefone, 'enviado', 'Item adicionado');

            const opcoes = sessao.produtoAtual.opcoes;
            let msg = '\n*Envie outro numero + quantidade* ou *finalizar*:\n\n';
            opcoes.forEach((p2, i) => {
              const est = (p2.qtd_cheios != null && p2.qtd_cheios > 0) ? `(${p2.qtd_cheios} disp.)` : '(sem estoque)';
              msg += `*${i + 1}.* ${p2.nome} - ${formatarMoeda(p2.preco_venda)} ${est}\n`;
            });
            await sendAndEmit(telefone, msg);
            sessao.produtoAtual = { opcoes: opcoes };
          }
        } else {
          await sendAndEmit(telefone, 'Numero invalido. Envie o numero do produto:');
          adicionarHistorico(telefone, 'enviado', 'Numero invalido');
        }
      }
      return;
    }

    case 'VASILHAME': {
      const t = normalize(texto);
      const p = sessao.produtoAtual;
      const quant = p.quantidade || 1;
      const temVasilhame = t === 'sim' || t === 's' || t === 'tenho' || t === 'com casco';

      const subtotal = p.preco_venda * quant;
      sessao.itensPedido.push({
        produto_id: p.id, nome: p.nome, quantidade: quant,
        preco_unitario: p.preco_venda, subtotal, troca_vasilhame: temVasilhame
      });
      sessao.valorTotal += subtotal;

      const msgVas = temVasilhame ? 'Refil com troca de vasilhame.' : 'Refil + vasilhame novo.';
      await sendAndEmit(telefone, `${quant}x ${p.nome} - ${formatarMoeda(subtotal)}\n${msgVas}\n\nTotal parcial: ${formatarMoeda(sessao.valorTotal)}\n\nEnvie mais itens ou digite *finalizar*.`);
      adicionarHistorico(telefone, 'enviado', 'Item adicionado com vasilhame: ' + msgVas);
      sessao.produtoAtual = null;
      atualizarEstado(telefone, 'PEDIDO');
      return;
    }

    case 'TIPO_PEDIDO': {
      const t = normalize(texto);
      if (t === '1' || t.includes('entrega') || t === 'e') {
        sessao.tipoEntrega = 'ENTREGA';
        await sendAndEmit(telefone, 'Informe seu endereco completo:\n\n*Rua, Numero - Bairro*\nEx: Rua das Flores, 123 - Souza');
        adicionarHistorico(telefone, 'enviado', 'Tipo: Entrega, pedindo endereco');
        atualizarEstado(telefone, 'ENDERECO');
      } else if (t === '2' || t.includes('retirada') || t.includes('balcao') || t.includes('balcão') || t === 'r') {
        sessao.tipoEntrega = 'RETIRADA';
        sessao.dadosCliente.endereco = 'Retirada no balcao';
        sessao.dadosCliente.bairro = '';
        sessao.formaPagamento = null;
        await sendAndEmit(telefone, 'Pedido para *retirada* no balcao.\n\nQual a forma de pagamento?\n\n*1.* PIX\n*2.* Dinheiro\n*3.* Cartao Credito\n*4.* Cartao Debito');
        adicionarHistorico(telefone, 'enviado', 'Tipo: Retirada, pedindo pagamento');
        atualizarEstado(telefone, 'PAGAMENTO');
      } else {
        await sendAndEmit(telefone, 'Opcao invalida.\n\n*1.* Entrega\n*2.* Retirada no balcao');
        adicionarHistorico(telefone, 'enviado', 'Opcao invalida tipo pedido');
      }
      return;
    }

    case 'ENDERECO': {
      if (texto.length < 5) {
        await sendAndEmit(telefone, 'Endereco incompleto. Informe *Rua, Numero - Bairro*');
        adicionarHistorico(telefone, 'enviado', 'Endereco incompleto');
        return;
      }

      const partes = texto.split(/[-,]/);
      let rua = '', numero = '', bairro = '';

      if (partes.length >= 2) {
        const ruaNum = partes[0].trim().split(/\s+/);
        numero = ruaNum.pop() || '';
        rua = ruaNum.join(' ');
        bairro = partes.slice(1).join(' ').trim();
      } else {
        rua = texto;
      }

      sessao.dadosCliente.endereco = texto;
      sessao.dadosCliente.bairro = bairro;
      sessao.tipoEntrega = 'ENTREGA';

      const bairros = getBairros();
      const bairroEncontrado = bairros.find(b => normalize(b.nome) === normalize(bairro));
      if (!bairroEncontrado && bairros.length > 0) {
        let msg = 'Bairros com taxa de entrega:\n';
        bairros.forEach(b => {
          msg += `  ${b.nome}: ${formatarMoeda(b.taxa_entrega)}\n`;
        });
        msg += '\nConfirme o *bairro* correto:';
        sessao.produtoAtual = { bairros };
        await sendAndEmit(telefone, msg);
        adicionarHistorico(telefone, 'enviado', 'Listando bairros');
        atualizarEstado(telefone, 'CONFIRMAR_BAIRRO');
      } else {
        sessao.formaPagamento = null;
        await sendAndEmit(telefone, `Endereco: ${texto}\n\nQual a forma de pagamento?\n\n*1.* PIX\n*2.* Dinheiro\n*3.* Cartao Credito\n*4.* Cartao Debito`);
        adicionarHistorico(telefone, 'enviado', 'Endereco salvo, pedindo pagamento');
        atualizarEstado(telefone, 'PAGAMENTO');
      }
      return;
    }

    case 'CONFIRMAR_BAIRRO': {
      const t = normalize(texto);
      const bairros = sessao.produtoAtual?.bairros || [];
      const encontrado = bairros.find(b => normalize(b.nome) === t);
      if (encontrado) {
        sessao.dadosCliente.bairro = encontrado.nome;
        sessao.formaPagamento = null;
        await sendAndEmit(telefone, `Bairro: ${encontrado.nome} - Taxa: ${formatarMoeda(encontrado.taxa_entrega)}\n\nQual a forma de pagamento?\n\n*1.* PIX\n*2.* Dinheiro\n*3.* Cartao Credito\n*4.* Cartao Debito`);
        adicionarHistorico(telefone, 'enviado', 'Bairro confirmado, pedindo pagamento');
        atualizarEstado(telefone, 'PAGAMENTO');
      } else {
        await sendAndEmit(telefone, 'Bairro nao encontrado. Envie o nome do bairro:');
        adicionarHistorico(telefone, 'enviado', 'Bairro nao encontrado');
      }
      return;
    }

    case 'PAGAMENTO': {
      const t = normalize(texto);
      const config = loadConfig();
      let forma = null;
      if (t === '1' || t.includes('pix')) {
        forma = 'PIX';
      } else if (t === '2' || t.includes('dinheiro') || t.includes('dinhe')) {
        forma = 'Dinheiro';
      } else if (t === '3' || t.includes('credito') || t.includes('crédito')) {
        forma = 'Cartao Credito';
      } else if (t === '4' || t.includes('debito') || t.includes('débito')) {
        forma = 'Cartao Debito';
      }

      if (!forma) {
        await sendAndEmit(telefone, 'Opcao invalida.\n\n*1.* PIX\n*2.* Dinheiro\n*3.* Cartao Credito\n*4.* Cartao Debito');
        adicionarHistorico(telefone, 'enviado', 'Forma pagamento invalida');
        return;
      }

      sessao.formaPagamento = forma;

      if (forma === 'PIX') {
        const pix = config.pix || {};
        let msgPix = 'Pagamento via *PIX*\n\n';
        if (pix.chave_pix) {
          msgPix += `Chave: ${pix.chave_pix}\n`;
          if (pix.banco_pix) msgPix += `Banco: ${pix.banco_pix}\n`;
          if (pix.descricao_pix) msgPix += `Descricao: ${pix.descricao_pix}\n`;
        } else {
          msgPix += 'Chave PIX nao configurada. Consulte o deposito.\n';
        }
        msgPix += '\nO pedido sera despachado assim que o pagamento for confirmado.';
        await sendAndEmit(telefone, msgPix);
        adicionarHistorico(telefone, 'enviado', 'PIX enviado');
        sessao.formaPagamento = forma;
      } else if (forma === 'Dinheiro') {
        await sendAndEmit(telefone, 'Precisa de troco para quanto?');
        adicionarHistorico(telefone, 'enviado', 'Pedindo troco');
        atualizarEstado(telefone, 'TROCO');
        return;
      }

      const resumo = montarResumo(sessao);
      await sendAndEmit(telefone, resumo + '\n\nConfirma o pedido? *Sim* ou *Nao*');
      adicionarHistorico(telefone, 'enviado', 'Resumo enviado');
      atualizarEstado(telefone, 'CONFIRMACAO');
      return;
    }

    case 'TROCO': {
      const valor = parseFloat(normalize(texto).replace(',', '.'));
      if (isNaN(valor) || valor <= 0) {
        await sendAndEmit(telefone, 'Valor invalido. Informe o valor para troco (ex: 50):');
        adicionarHistorico(telefone, 'enviado', 'Troco invalido');
        return;
      }
      sessao.trocoPara = valor;

      const resumo = montarResumo(sessao);
      await sendAndEmit(telefone, resumo + '\n\nConfirma o pedido? *Sim* ou *Nao*');
      adicionarHistorico(telefone, 'enviado', 'Resumo com troco enviado');
      atualizarEstado(telefone, 'CONFIRMACAO');
      return;
    }

    case 'CONFIRMACAO': {
      const t = normalize(texto);
      if (t === 'sim' || t === 's' || t === 'confirmo' || t === 'confirmar') {
        const resultado = await criarPedidoAPI(sessao);
        if (resultado) {
          await sendAndEmit(telefone, `Pedido *#${resultado.venda_id}* realizado com sucesso!\n\nCliente: ${resultado.cliente}\nTotal: ${formatarMoeda(resultado.total)}\n\nObrigado pela preferencia!`);
          adicionarHistorico(telefone, 'enviado', 'Pedido #' + resultado.venda_id + ' criado');
          if (io) {
            io.emit('whatsapp:pedido', resultado);
            io.emit('whatsapp:chat', { telefone, mensagem: `Pedido #${resultado.venda_id} - ${resultado.cliente} - ${formatarMoeda(resultado.total)}`, tipo: 'pedido' });
          }
        } else {
          await sendAndEmit(telefone, 'Erro ao processar pedido. Por favor, tente novamente ou fale com um atendente.');
          adicionarHistorico(telefone, 'enviado', 'Erro ao criar pedido');
        }
        limparSessao(telefone);
      } else if (t === 'nao' || t === 'n' || t === 'cancelar') {
        await sendAndEmit(telefone, 'Pedido cancelado. Como posso ajudar?');
        adicionarHistorico(telefone, 'enviado', 'Pedido cancelado pelo cliente');
        limparSessao(telefone);
      } else {
        await sendAndEmit(telefone, 'Confirme: *Sim* ou *Nao*');
        adicionarHistorico(telefone, 'enviado', 'Aguardando confirmacao');
      }
      return;
    }

    default: {
      const config = loadConfig();
      const nomeEmpresa = config.empresa?.nome_fantasia || config.empresa?.razao_social || 'Deposito';
      await sendAndEmit(telefone, `Digite o numero desejado para ser atendido:\n\n*1* - Fazer Pedido\n*2* - Falar com o ${nomeEmpresa}\n*3* - Finalizar Atendimento`);
      adicionarHistorico(telefone, 'enviado', 'Menu principal enviado');
      atualizarEstado(telefone, 'MENU_PRINCIPAL');
      return;
    }
  }
}

module.exports = { processarMensagem, setIO };
