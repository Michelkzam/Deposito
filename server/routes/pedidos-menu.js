const express = require('express');
const router = express.Router();
const { db } = require('../database');
const { loadConfig, calcularTaxaEntrega, formatarMoeda } = require('../utils');

let limparSessao = () => {};
let sendMessage = async () => ({ ok: false });
let ioRef = null;
try { limparSessao = require('../whatsapp/sessions').limparSessao; } catch(e) {}
try { sendMessage = require('../whatsapp/service').sendMessage; } catch(e) {}
try { ioRef = require('../index').io; } catch(e) {}

router.post('/', (req, res) => {
  try {
    const { telefone, nome, endereco, bairro, ponto_referencia, itens, forma_pagamento, observacao } = req.body;

    if (!itens || itens.length === 0) {
      return res.status(400).json({ error: 'Pedido sem itens' });
    }

    const tel = telefone.replace(/\D/g, '');

    // Validar estoque de todos os itens antes de processar
    const itensDetalhes = [];
    for (const item of itens) {
      const prod = db.prepare('SELECT * FROM produtos WHERE id = ?').get(item.produto_id);
      if (!prod) continue;

      const estoque = db.prepare('SELECT qtd_cheios FROM estoque WHERE produto_id = ?').get(item.produto_id);
      const disponivel = estoque ? estoque.qtd_cheios : 0;
      if (disponivel < item.quantidade) {
        return res.status(400).json({ error: `Estoque insuficiente para "${prod.nome}". Disponivel: ${disponivel}, solicitado: ${item.quantidade}` });
      }

      const subtotal = prod.preco_venda * item.quantidade;
      itensDetalhes.push({
        produto_id: prod.id,
        nome: prod.nome,
        quantidade: item.quantidade,
        preco_unitario: prod.preco_venda,
        subtotal,
        tipo_vasilhame: item.tipo_vasilhame || 'Venda_Completa'
      });
    }

    if (itensDetalhes.length === 0) {
      return res.status(400).json({ error: 'Nenhum produto valido encontrado' });
    }

    const taxa = calcularTaxaEntrega(db, bairro);
    const valor_produtos = itensDetalhes.reduce((sum, item) => sum + item.subtotal, 0);
    const valor_total = valor_produtos + taxa;

    const formaMap = {
      'PIX': 'PIX', 'Dinheiro': 'Dinheiro',
      'Cartao Credito': 'Cartao_Credito', 'Cartao Debito': 'Cartao_Debito'
    };

    const createPedido = db.transaction(() => {
      let cliente = null;
      const existente = db.prepare('SELECT * FROM clientes WHERE telefone = ?').get(tel);
      if (existente) {
        cliente = existente;
        if (nome) db.prepare('UPDATE clientes SET nome = ? WHERE id = ?').run(nome, cliente.id);
        if (endereco) db.prepare('UPDATE clientes SET endereco = ?, bairro = ?, ponto_referencia = ? WHERE id = ?').run(endereco, bairro || '', ponto_referencia || '', cliente.id);
      } else {
        const r = db.prepare('INSERT INTO clientes (nome, telefone, endereco, bairro, ponto_referencia) VALUES (?, ?, ?, ?, ?)').run(
          nome || 'Cliente Menu', tel, endereco || '', bairro || '', ponto_referencia || ''
        );
        cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(r.lastInsertRowid);
      }

      const r = db.prepare('INSERT INTO vendas (cliente_id, valor_produtos, taxa_entrega, valor_total, forma_pagamento, origem, status, data_hora) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        cliente.id, valor_produtos, taxa, valor_total,
        formaMap[forma_pagamento] || forma_pagamento || 'A_Definir',
        'Menu_Web', 'Pendente',
        new Date().toISOString().replace('T', ' ').substring(0, 19)
      );

      const vendaId = r.lastInsertRowid;

      for (const item of itensDetalhes) {
        db.prepare('INSERT INTO itens_venda (venda_id, produto_id, quantidade, preco_unitario, tipo_vasilhame) VALUES (?, ?, ?, ?, ?)').run(
          vendaId, item.produto_id, item.quantidade, item.preco_unitario, item.tipo_vasilhame
        );
        db.prepare('UPDATE estoque SET qtd_cheios = qtd_cheios - ? WHERE produto_id = ?').run(item.quantidade, item.produto_id);
      }

      db.prepare('UPDATE clientes SET data_ultimo_pedido = CURRENT_TIMESTAMP WHERE id = ?').run(cliente.id);

      return { vendaId, cliente };
    });

    const { vendaId, cliente } = createPedido();

    limparSessao(tel);

    const config = loadConfig();
    const nomeEmpresa = config.empresa?.nome_fantasia || config.empresa?.razao_social || 'Deposito';
    const jid = tel + '@s.whatsapp.net';

    let msgCliente = `${nomeEmpresa} - Pedido *#${vendaId}*\n\n`;
    msgCliente += `Seu pedido foi recebido e esta sendo preparado!\n\n`;
    msgCliente += `*Itens:*\n`;
    itensDetalhes.forEach(item => {
      msgCliente += `${item.quantidade}x ${item.nome} - R$ ${item.subtotal.toFixed(2).replace('.', ',')}\n`;
    });
    if (taxa > 0) msgCliente += `\n*Taxa entrega:* R$ ${taxa.toFixed(2).replace('.', ',')}\n`;
    msgCliente += `\n*Total: R$ ${valor_total.toFixed(2).replace('.', ',')}*\n`;
    if (forma_pagamento && forma_pagamento !== 'A_Definir') msgCliente += `\n*Pagamento:* ${forma_pagamento}\n`;
    if (endereco) msgCliente += `*Endereco:* ${endereco}\n`;
    msgCliente += `\nAguarde, seu pedido sera enviado em breve! Obrigado pela preferencia!`;

    sendMessage(jid, msgCliente).catch(e => console.error('[Pedidos Menu] Erro ao enviar WA cliente:', e.message));

    if (ioRef) {
      ioRef.emit('whatsapp:chat', { telefone: tel, mensagem: `Pedido #${vendaId} recebido via Menu Digital - ${cliente.nome} - R$ ${valor_total.toFixed(2).replace('.', ',')}`, tipo: 'pedido' });
      ioRef.emit('whatsapp:pedido', { venda_id: vendaId, cliente: cliente.nome, telefone: tel, total: valor_total, itens: itensDetalhes, origem: 'Menu_Web' });
    }

    res.json({
      venda_id: vendaId,
      cliente: cliente.nome,
      total: valor_total,
      itens: itensDetalhes,
      mensagem: 'Pedido recebido com sucesso!'
    });
  } catch (err) {
    console.error('[Pedidos Menu] Erro:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
