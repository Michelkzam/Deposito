const express = require('express');
const router = express.Router();
const { db } = require('../database');

router.get('/dashboard', (req, res) => {
  try {
    const hoje = new Date().toISOString().split('T')[0];
    const vendasHoje = db.prepare("SELECT COUNT(*) as total, COALESCE(SUM(valor_total), 0) as valor FROM vendas WHERE status != 'Cancelado' AND data_hora >= ? AND data_hora <= ?").get(hoje + ' 00:00:00', hoje + ' 23:59:59') || { total: 0, valor: 0 };
    const pendentes = db.prepare("SELECT COUNT(*) as total FROM vendas WHERE status = 'Pendente'").get() || { total: 0 };
    const emRota = db.prepare("SELECT COUNT(*) as total FROM vendas WHERE status = 'Em Rota'").get() || { total: 0 };
    const comodatosAbertos = db.prepare("SELECT COUNT(*) as total FROM comodatos WHERE status IN ('Aberto', 'Parcial')").get() || { total: 0 };
    const estoqueBaixoTotal = db.prepare("SELECT COUNT(*) as total FROM produtos p LEFT JOIN estoque e ON p.id = e.produto_id WHERE p.ativo = 1 AND e.qtd_cheios IS NULL").get();
    const estoqueBaixoMinimo = db.prepare("SELECT COUNT(*) as total FROM produtos p JOIN estoque e ON p.id = e.produto_id WHERE p.ativo = 1 AND e.qtd_cheios <= p.estoque_minimo").get();
    const estoqueBaixoCount = (estoqueBaixoTotal?.total || 0) + (estoqueBaixoMinimo?.total || 0);
    const ultimasVendas = db.prepare("SELECT v.*, c.nome as cliente_nome FROM vendas v LEFT JOIN clientes c ON v.cliente_id = c.id ORDER BY v.data_hora DESC LIMIT 5").all();
    res.json({ vendas_hoje: vendasHoje, pendentes: pendentes.total, em_rota: emRota.total, comodatos_abertos: comodatosAbertos.total, estoque_baixo: estoqueBaixoCount, ultimas_vendas: ultimasVendas });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/vendas-periodo', (req, res) => {
  try {
    const { data_inicio, data_fim } = req.query;
    const inicio = data_inicio || new Date().toISOString().split('T')[0];
    const fim = data_fim || inicio;
    const vendas = db.prepare("SELECT v.*, c.nome as cliente_nome, e.nome as entregador_nome FROM vendas v LEFT JOIN clientes c ON v.cliente_id = c.id LEFT JOIN entregadores e ON v.entregador_id = e.id WHERE v.data_hora >= ? AND v.data_hora <= ? AND v.status != 'Cancelado' ORDER BY v.data_hora").all(inicio, fim + ' 23:59:59');
    let total_geral = 0, total_dinheiro = 0, total_pix = 0, total_cartao = 0;
    for (const v of vendas) {
      total_geral += v.valor_total;
      if (v.forma_pagamento === 'Dinheiro') total_dinheiro += v.valor_total;
      else if (v.forma_pagamento === 'PIX') total_pix += v.valor_total;
      else if (v.forma_pagamento?.includes('Cartao')) total_cartao += v.valor_total;
    }
    res.json({ vendas, resumo: { total_geral, total_dinheiro, total_pix, total_cartao, quantidade: vendas.length } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/clientes-crm', (req, res) => {
  try {
    const dias = parseInt(req.query.dias_sem_pedido) || 30;
    const clientes = db.prepare("SELECT c.*, (SELECT COUNT(*) FROM vendas v WHERE v.cliente_id = c.id AND v.status != 'Cancelado') as total_pedidos, (SELECT MAX(v.data_hora) FROM vendas v WHERE v.cliente_id = c.id AND v.status != 'Cancelado') as ultimo_pedido, (SELECT SUM(v.valor_total) FROM vendas v WHERE v.cliente_id = c.id AND v.status != 'Cancelado') as valor_total_gasto FROM clientes c WHERE c.data_ultimo_pedido IS NULL OR c.data_ultimo_pedido < datetime('now', '-' || ? || ' days') ORDER BY c.data_ultimo_pedido ASC").all(dias);
    res.json(clientes);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/vendas-por-cliente', (req, res) => {
  try {
    const { data_inicio, data_fim } = req.query;
    let where = "v.status != 'Cancelado'";
    const params = [];
    if (data_inicio) { where += " AND v.data_hora >= ?"; params.push(data_inicio); }
    if (data_fim) { where += " AND v.data_hora <= ?"; params.push(data_fim + ' 23:59:59'); }
    const clientes = db.prepare(`SELECT c.id, c.nome, c.telefone, COUNT(v.id) as total_pedidos, SUM(v.valor_total) as valor_total, MAX(v.data_hora) as ultimo_pedido FROM clientes c INNER JOIN vendas v ON c.id = v.cliente_id WHERE ${where} GROUP BY c.id ORDER BY valor_total DESC`).all(...params);
    res.json(clientes);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/vendas-por-produto', (req, res) => {
  try {
    const { data_inicio, data_fim } = req.query;
    let where = "v.status != 'Cancelado'";
    const params = [];
    if (data_inicio) { where += " AND v.data_hora >= ?"; params.push(data_inicio); }
    if (data_fim) { where += " AND v.data_hora <= ?"; params.push(data_fim + ' 23:59:59'); }
    const produtos = db.prepare(`SELECT p.id, p.nome, p.categoria, SUM(iv.quantidade) as total_vendido, SUM(iv.quantidade * iv.preco_unitario) as valor_total, COUNT(DISTINCT iv.venda_id) as num_pedidos FROM produtos p INNER JOIN itens_venda iv ON p.id = iv.produto_id INNER JOIN vendas v ON iv.venda_id = v.id WHERE ${where} GROUP BY p.id ORDER BY total_vendido DESC`).all(...params);
    res.json(produtos);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/mais-vendidos', (req, res) => {
  try {
    const { data_inicio, data_fim, limite } = req.query;
    let where = "v.status != 'Cancelado'";
    const params = [];
    if (data_inicio) { where += " AND v.data_hora >= ?"; params.push(data_inicio); }
    if (data_fim) { where += " AND v.data_hora <= ?"; params.push(data_fim + ' 23:59:59'); }
    const limit = parseInt(limite) || 10;
    const produtos = db.prepare(`SELECT p.id, p.nome, p.categoria, p.preco_venda, SUM(iv.quantidade) as total_vendido, SUM(iv.quantidade * iv.preco_unitario) as valor_total FROM produtos p INNER JOIN itens_venda iv ON p.id = iv.produto_id INNER JOIN vendas v ON iv.venda_id = v.id WHERE ${where} GROUP BY p.id ORDER BY total_vendido DESC LIMIT ?`).all(...params, limit);
    res.json(produtos);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/menos-vendidos', (req, res) => {
  try {
    const { data_inicio, data_fim, limite } = req.query;
    let where = "v.status != 'Cancelado'";
    const params = [];
    if (data_inicio) { where += " AND v.data_hora >= ?"; params.push(data_inicio); }
    if (data_fim) { where += " AND v.data_hora <= ?"; params.push(data_fim + ' 23:59:59'); }
    const limit = parseInt(limite) || 10;
    const produtos = db.prepare(`SELECT p.id, p.nome, p.categoria, p.preco_venda, SUM(iv.quantidade) as total_vendido, SUM(iv.quantidade * iv.preco_unitario) as valor_total FROM produtos p INNER JOIN itens_venda iv ON p.id = iv.produto_id INNER JOIN vendas v ON iv.venda_id = v.id WHERE ${where} GROUP BY p.id ORDER BY total_vendido ASC LIMIT ?`).all(...params, limit);
    res.json(produtos);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/detalhe-vendas', (req, res) => {
  try {
    const { data_inicio, data_fim, status, forma_pagamento } = req.query;
    let where = "1=1";
    const params = [];
    if (data_inicio) { where += " AND v.data_hora >= ?"; params.push(data_inicio); }
    if (data_fim) { where += " AND v.data_hora <= ?"; params.push(data_fim + ' 23:59:59'); }
    if (status) { where += " AND v.status = ?"; params.push(status); }
    if (forma_pagamento) { where += " AND v.forma_pagamento = ?"; params.push(forma_pagamento); }
    const vendas = db.prepare(`SELECT v.*, c.nome as cliente_nome, c.telefone as cliente_telefone, e.nome as entregador_nome FROM vendas v LEFT JOIN clientes c ON v.cliente_id = c.id LEFT JOIN entregadores e ON v.entregador_id = e.id WHERE ${where} ORDER BY v.data_hora DESC`).all(...params);
    let total_geral = 0;
    vendas.forEach(v => { total_geral += v.valor_total; });
    res.json({ vendas, total_geral, quantidade: vendas.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
