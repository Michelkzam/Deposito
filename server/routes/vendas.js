const express = require('express');
const router = express.Router();
const { db } = require('../database');
const { logAtividade } = require('../utils');

router.get('/', (req, res) => {
  try {
    const { status, data_inicio, data_fim, entregador_id } = req.query;
    let query = "SELECT v.*, c.nome as cliente_nome, c.telefone as cliente_telefone, e.nome as entregador_nome FROM vendas v LEFT JOIN clientes c ON v.cliente_id = c.id LEFT JOIN entregadores e ON v.entregador_id = e.id WHERE 1=1";
    const params = [];
    if (status) { query += ' AND v.status = ?'; params.push(status); }
    if (data_inicio) { query += ' AND v.data_hora >= ?'; params.push(data_inicio); }
    if (data_fim) { query += ' AND v.data_hora <= ?'; params.push(data_fim + ' 23:59:59'); }
    if (entregador_id) { query += ' AND v.entregador_id = ?'; params.push(entregador_id); }
    query += ' ORDER BY v.data_hora DESC';
    res.json(db.prepare(query).all(...params));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', (req, res) => {
  try {
    const v = db.prepare("SELECT v.*, c.nome as cliente_nome, c.telefone as cliente_telefone, c.endereco as cliente_endereco, c.bairro as cliente_bairro, e.nome as entregador_nome FROM vendas v LEFT JOIN clientes c ON v.cliente_id = c.id LEFT JOIN entregadores e ON v.entregador_id = e.id WHERE v.id = ?").get(req.params.id);
    if (!v) return res.status(404).json({ error: 'Nao encontrado' });
    const itens = db.prepare("SELECT iv.*, p.nome as produto_nome, p.categoria FROM itens_venda iv JOIN produtos p ON iv.produto_id = p.id WHERE iv.venda_id = ?").all(req.params.id);
    res.json({ ...v, itens });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', (req, res) => {
  try {
    const { cliente_id, entregador_id, itens, forma_pagamento, valor_troco, origem, taxa_entrega: taxaReq } = req.body;
    if (!cliente_id || !itens || !itens.length) return res.status(400).json({ error: 'Cliente e itens obrigatorios' });
    if (!Number.isInteger(Number(cliente_id)) || Number(cliente_id) <= 0) return res.status(400).json({ error: 'ID do cliente invalido' });
    for (const item of itens) {
      if (!item.produto_id || !item.quantidade || item.quantidade <= 0) {
        return res.status(400).json({ error: 'Item com dados invalidos' });
      }
    }
    // Normalizar forma_pagamento
    const formasValidas = ['Dinheiro', 'PIX', 'Cartao_Credito', 'Cartao_Debito', 'A_Prazo', 'Bonificacao', 'A_Definir'];
    const formaNormalizada = formasValidas.includes(forma_pagamento) ? forma_pagamento : 'A_Definir';

    const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(cliente_id);
    if (!cliente) return res.status(404).json({ error: 'Cliente nao encontrado' });

    // Validar estoque de todos os itens antes de processar
    for (const item of itens) {
      const p = db.prepare('SELECT * FROM produtos WHERE id = ?').get(item.produto_id);
      if (!p) return res.status(404).json({ error: 'Produto ID ' + item.produto_id + ' nao encontrado' });
      if (item.tipo_vasilhame !== 'Comodato') {
        const estoque = db.prepare('SELECT qtd_cheios FROM estoque WHERE produto_id = ?').get(item.produto_id);
        const disponivel = estoque ? estoque.qtd_cheios : 0;
        if (disponivel < item.quantidade) {
          return res.status(400).json({ error: `Estoque insuficiente para "${p.nome}". Disponivel: ${disponivel}, solicitado: ${item.quantidade}` });
        }
      }
    }

    let taxa_entrega = 0;
    if (taxaReq !== undefined && taxaReq !== null) {
      taxa_entrega = parseFloat(taxaReq) || 0;
    } else if (cliente.bairro) {
      const bairroInfo = db.prepare('SELECT taxa_entrega FROM bairros WHERE nome = ?').get(cliente.bairro);
      taxa_entrega = bairroInfo ? bairroInfo.taxa_entrega : 0;
    }

    let valor_produtos = 0;
    for (const item of itens) {
      const p = db.prepare('SELECT * FROM produtos WHERE id = ?').get(item.produto_id);
      valor_produtos += p.preco_venda * item.quantidade;
    }
    const valor_total = valor_produtos + taxa_entrega;

    const createVenda = db.transaction(() => {
      const r = db.prepare('INSERT INTO vendas (cliente_id, entregador_id, valor_produtos, taxa_entrega, valor_total, forma_pagamento, valor_troco, origem, status, data_hora) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        cliente_id, entregador_id || null, valor_produtos, taxa_entrega, valor_total,
        formaNormalizada, valor_troco || 0, origem || 'Balcao', 'Pendente',
        new Date().toISOString().replace('T', ' ').substring(0, 19)
      );
      const vendaId = r.lastInsertRowid;

      for (const item of itens) {
        const p = db.prepare('SELECT * FROM produtos WHERE id = ?').get(item.produto_id);
        db.prepare('INSERT INTO itens_venda (venda_id, produto_id, quantidade, preco_unitario, tipo_vasilhame) VALUES (?, ?, ?, ?, ?)').run(vendaId, item.produto_id, item.quantidade, p.preco_venda, item.tipo_vasilhame || 'N/A');
        if (item.tipo_vasilhame !== 'Comodato') {
          db.prepare('UPDATE estoque SET qtd_cheios = qtd_cheios - ? WHERE produto_id = ?').run(item.quantidade, item.produto_id);
        }
        if (item.tipo_vasilhame === 'Comodato') {
          const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
          db.prepare('INSERT INTO comodatos (cliente_id, venda_id, produto_vasilhame_id, quantidade_emprestada, status, data_emprestimo, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)').run(cliente_id, vendaId, item.produto_id, item.quantidade, 'Aberto', now, now);
        }
        if (item.tipo_vasilhame === 'Troca') {
          db.prepare('UPDATE estoque SET qtd_vazios = qtd_vazios + ? WHERE produto_id = ?').run(item.quantidade, item.produto_id);
        }
      }
      db.prepare("UPDATE clientes SET data_ultimo_pedido = datetime('now','localtime') WHERE id = ?").run(cliente_id);
      return vendaId;
    });

    const vendaId = createVenda();
    logAtividade('vendas', vendaId, 'CRIACAO', null, { cliente_id, valor_total, forma_pagamento: formaNormalizada, origem });
    const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(vendaId);
    const itensVenda = db.prepare("SELECT iv.*, p.nome as produto_nome FROM itens_venda iv JOIN produtos p ON iv.produto_id = p.id WHERE iv.venda_id = ?").all(vendaId);
    res.status(201).json({ ...venda, itens: itensVenda });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id/status', (req, res) => {
  try {
    const { status, entregador_id } = req.body;
    const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(req.params.id);
    if (!venda) return res.status(404).json({ error: 'Venda nao encontrada' });

    const updateStatus = db.transaction(() => {
      if (status === 'Em Rota' && entregador_id) {
        db.prepare('UPDATE vendas SET status=?, entregador_id=? WHERE id=?').run(status, entregador_id, req.params.id);
      } else {
        db.prepare('UPDATE vendas SET status=? WHERE id=?').run(status, req.params.id);
      }

      if (status === 'Cancelado') {
        const itens = db.prepare('SELECT * FROM itens_venda WHERE venda_id = ?').all(req.params.id);
        for (const item of itens) {
          if (item.tipo_vasilhame !== 'Comodato') {
            db.prepare('UPDATE estoque SET qtd_cheios = qtd_cheios + ? WHERE produto_id = ?').run(item.quantidade, item.produto_id);
          }
          if (item.tipo_vasilhame === 'Troca') {
            db.prepare('UPDATE estoque SET qtd_vazios = qtd_vazios - ? WHERE produto_id = ?').run(item.quantidade, item.produto_id);
          }
          if (item.tipo_vasilhame === 'Comodato') {
            db.prepare("UPDATE comodatos SET status = 'Cancelado' WHERE venda_id = ? AND produto_vasilhame_id = ?").run(req.params.id, item.produto_id);
          }
        }
      }
    });

    updateStatus();
    logAtividade('vendas', req.params.id, 'STATUS', { status: venda.status }, { status, entregador_id });
    res.json(db.prepare('SELECT * FROM vendas WHERE id = ?').get(req.params.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/entregador/:entregador_id/prestacao', (req, res) => {
  try {
    const entregadorId = req.params.entregador_id;
    let vendas;
    if (entregadorId === 'todos') {
      vendas = db.prepare("SELECT v.*, c.nome as cliente_nome, e.nome as entregador_nome FROM vendas v LEFT JOIN clientes c ON v.cliente_id = c.id LEFT JOIN entregadores e ON v.entregador_id = e.id WHERE v.status = 'Entregue' ORDER BY v.entregador_id, v.data_hora DESC").all();
    } else {
      vendas = db.prepare("SELECT v.*, c.nome as cliente_nome, e.nome as entregador_nome FROM vendas v LEFT JOIN clientes c ON v.cliente_id = c.id LEFT JOIN entregadores e ON v.entregador_id = e.id WHERE v.entregador_id = ? AND v.status = 'Entregue'").all(entregadorId);
    }
    let total_dinheiro = 0, total_pix = 0, total_cartao = 0, total_geral = 0;
    for (const v of vendas) {
      total_geral += v.valor_total;
      if (v.forma_pagamento === 'Dinheiro') total_dinheiro += v.valor_total;
      else if (v.forma_pagamento === 'PIX') total_pix += v.valor_total;
      else if (v.forma_pagamento?.includes('Cartao')) total_cartao += v.valor_total;
    }
    res.json({ vendas, resumo: { total_geral, total_dinheiro, total_pix, total_cartao, quantidade: vendas.length } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
