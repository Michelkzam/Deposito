const express = require('express');
const router = express.Router();
const { db } = require('../database');
const { logAtividade } = require('../utils');

// ROTAS ESTATICAS PRIMEIRO (antes de /:id)
router.get('/resumo', (req, res) => {
  try {
    res.json(db.prepare(`SELECT cl.id as cliente_id, cl.nome as cliente_nome, cl.telefone as cliente_telefone,
      p.nome as produto_nome, p.id as produto_id, c.tipo_vasilhame,
      SUM(c.quantidade_emprestada) as total_emprestado,
      SUM(c.quantidade_devolvida) as total_devolvido,
      SUM(c.quantidade_emprestada - c.quantidade_devolvida) as pendente
      FROM comodatos c 
      JOIN clientes cl ON c.cliente_id = cl.id 
      JOIN produtos p ON c.produto_vasilhame_id = p.id 
      WHERE c.status IN ('Aberto', 'Parcial') 
      GROUP BY cl.id, p.id, c.tipo_vasilhame 
      ORDER BY cl.nome`).all());
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/vencidos', (req, res) => {
  try {
    const vencidos = db.prepare(`SELECT c.*, cl.nome as cliente_nome, cl.telefone as cliente_telefone,
      p.nome as produto_nome,
      CAST(julianday('now','localtime') - julianday(c.data_devolucao_prevista) AS INTEGER) as dias_atrasado
      FROM comodatos c 
      LEFT JOIN clientes cl ON c.cliente_id = cl.id 
      LEFT JOIN produtos p ON c.produto_vasilhame_id = p.id 
      WHERE c.data_devolucao_prevista < datetime('now','localtime') 
      AND c.status IN ('Aberto', 'Parcial')
      ORDER BY c.data_devolucao_prevista ASC`).all();
    res.json(vencidos);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/proximos-vencer', (req, res) => {
  try {
    const proximos = db.prepare(`SELECT c.*, cl.nome as cliente_nome, cl.telefone as cliente_telefone,
      p.nome as produto_nome,
      CAST(julianday(c.data_devolucao_prevista) - julianday('now','localtime') AS INTEGER) as dias_restantes
      FROM comodatos c 
      LEFT JOIN clientes cl ON c.cliente_id = cl.id 
      LEFT JOIN produtos p ON c.produto_vasilhame_id = p.id 
      WHERE c.data_devolucao_prevista BETWEEN datetime('now','localtime') AND datetime('now','localtime', '+7 days')
      AND c.status IN ('Aberto', 'Parcial')
      ORDER BY c.data_devolucao_prevista ASC`).all();
    res.json(proximos);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/migrar', (req, res) => {
  try {
    const itensComodato = db.prepare("SELECT iv.*, v.cliente_id FROM itens_venda iv JOIN vendas v ON iv.venda_id = v.id WHERE iv.tipo_vasilhame = 'Comodato'").all();
    let criados = 0, existentes = 0;
    for (const item of itensComodato) {
      const existente = db.prepare('SELECT id FROM comodatos WHERE venda_id = ? AND produto_vasilhame_id = ?').get(item.venda_id, item.produto_id);
      if (!existente) {
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const dataDevolucao = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').substring(0, 19);
        const r = db.prepare(`INSERT INTO comodatos 
          (cliente_id, venda_id, produto_vasilhame_id, quantidade_emprestada, status, tipo_vasilhame, 
           periodo_dias, data_emprestimo, data_devolucao_prevista, criado_em, atualizado_em) 
          VALUES (?, ?, ?, ?, 'Aberto', 'Botijao', 30, ?, ?, ?, ?)`).run(
          item.cliente_id, item.venda_id, item.produto_id, item.quantidade, now, dataDevolucao, now, now
        );
        db.prepare(`INSERT INTO comodatos_historico (comodato_id, acao, quantidade, observacoes) VALUES (?, 'MIGRACAO', ?, 'Migrado de venda antiga')`).run(r.lastInsertRowid, item.quantidade);
        criados++;
      } else { existentes++; }
    }
    res.json({ ok: true, criados, existentes, total: itensComodato.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// LISTAR COMODATOS
router.get('/', (req, res) => {
  try {
    const { status, cliente_id, tipo_vasilhame, vencidos, proximos_vencer } = req.query;
    let query = `SELECT c.*, cl.nome as cliente_nome, cl.telefone as cliente_telefone, 
                 p.nome as produto_nome, p.categoria as produto_categoria
                 FROM comodatos c 
                 LEFT JOIN clientes cl ON c.cliente_id = cl.id 
                 LEFT JOIN produtos p ON c.produto_vasilhame_id = p.id 
                 WHERE 1=1`;
    const params = [];
    if (status) { query += ' AND c.status = ?'; params.push(status); }
    if (cliente_id) { query += ' AND c.cliente_id = ?'; params.push(cliente_id); }
    if (tipo_vasilhame) { query += ' AND c.tipo_vasilhame = ?'; params.push(tipo_vasilhame); }
    if (vencidos === 'true') {
      query += " AND c.data_devolucao_prevista < datetime('now','localtime') AND c.status IN ('Aberto', 'Parcial')";
    }
    if (proximos_vencer === 'true') {
      query += " AND c.data_devolucao_prevista BETWEEN datetime('now','localtime') AND datetime('now','localtime', '+7 days') AND c.status IN ('Aberto', 'Parcial')";
    }
    query += ' ORDER BY c.data_emprestimo DESC';
    res.json(db.prepare(query).all(...params));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// HISTORICO de um comodato (antes de /:id)
router.get('/:id/historico', (req, res) => {
  try {
    const historico = db.prepare(`SELECT * FROM comodatos_historico 
      WHERE comodato_id = ? ORDER BY data_acao DESC`).all(req.params.id);
    res.json(historico);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DETALHES de um comodato
router.get('/:id', (req, res) => {
  try {
    const comodato = db.prepare(`SELECT c.*, cl.nome as cliente_nome, cl.telefone as cliente_telefone,
      cl.endereco as cliente_endereco, p.nome as produto_nome
      FROM comodatos c 
      LEFT JOIN clientes cl ON c.cliente_id = cl.id 
      LEFT JOIN produtos p ON c.produto_vasilhame_id = p.id 
      WHERE c.id = ?`).get(req.params.id);
    if (!comodato) return res.status(404).json({ error: 'Comodato nao encontrado' });
    const historico = db.prepare(`SELECT * FROM comodatos_historico 
      WHERE comodato_id = ? ORDER BY data_acao DESC`).all(req.params.id);
    res.json({ ...comodato, historico });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// CRIAR NOVO COMODATO
router.post('/', (req, res) => {
  try {
    const { cliente_id, produto_vasilhame_id, quantidade, tipo_vasilhame, periodo_dias, observacoes } = req.body;
    if (!cliente_id || !produto_vasilhame_id || !quantidade) {
      return res.status(400).json({ error: 'Cliente, produto e quantidade sao obrigatorios' });
    }
    const cliente = db.prepare('SELECT id FROM clientes WHERE id = ?').get(cliente_id);
    if (!cliente) return res.status(404).json({ error: 'Cliente nao encontrado' });
    const produto = db.prepare('SELECT id, nome FROM produtos WHERE id = ?').get(produto_vasilhame_id);
    if (!produto) return res.status(404).json({ error: 'Produto nao encontrado' });
    const estoque = db.prepare('SELECT qtd_vazios FROM estoque WHERE produto_id = ?').get(produto_vasilhame_id);
    const vaziosDisponiveis = estoque ? estoque.qtd_vazios : 0;
    if (vaziosDisponiveis < quantidade) {
      return res.status(400).json({ error: `Estoque insuficiente. Vazios disponiveis: ${vaziosDisponiveis}` });
    }
    const periodo = parseInt(periodo_dias) || 30;
    const now = new Date();
    const dataEmprestimo = now.toISOString().replace('T', ' ').substring(0, 19);
    const dataDevolucaoPrevista = new Date(now.getTime() + periodo * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').substring(0, 19);

    const createComodato = db.transaction(() => {
      const r = db.prepare(`INSERT INTO comodatos
        (cliente_id, produto_vasilhame_id, quantidade_emprestada, status, tipo_vasilhame,
         periodo_dias, data_emprestimo, data_devolucao_prevista, observacoes, criado_em, atualizado_em)
        VALUES (?, ?, ?, 'Aberto', ?, ?, ?, ?, ?, ?, ?)`).run(
        cliente_id, produto_vasilhame_id, quantidade, tipo_vasilhame || 'Botijao',
        periodo, dataEmprestimo, dataDevolucaoPrevista, observacoes || '', dataEmprestimo, dataEmprestimo
      );
      db.prepare(`INSERT INTO comodatos_historico
        (comodato_id, acao, quantidade, periodo_novo, data_devolucao_nova, observacoes)
        VALUES (?, 'CRIACAO', ?, ?, ?, ?)`).run(
        r.lastInsertRowid, quantidade, periodo, dataDevolucaoPrevista, 'Emprestimo inicial'
      );
      db.prepare('UPDATE estoque SET qtd_vazios = qtd_vazios - ? WHERE produto_id = ?').run(quantidade, produto_vasilhame_id);
      return r.lastInsertRowid;
    });
    const comodatoId = createComodato();
    logAtividade('comodatos', comodatoId, 'CRIACAO', null, { cliente_id, produto_vasilhame_id, quantidade, tipo_vasilhame });
    const comodato = db.prepare('SELECT * FROM comodatos WHERE id = ?').get(comodatoId);
    res.status(201).json(comodato);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// RENOVAR COMODATO
router.post('/:id/renovar', (req, res) => {
  try {
    const { novo_periodo_dias, observacoes } = req.body;
    const comodato = db.prepare('SELECT * FROM comodatos WHERE id = ?').get(req.params.id);
    if (!comodato) return res.status(404).json({ error: 'Comodato nao encontrado' });
    if (!['Aberto', 'Parcial'].includes(comodato.status)) {
      return res.status(400).json({ error: 'Apenas comodatos abertos podem ser renovados' });
    }
    const periodoAdicional = novo_periodo_dias || 30;
    const periodoAnterior = comodato.periodo_dias;
    const novoPeriodo = periodoAnterior + periodoAdicional;
    const dataAtual = comodato.data_devolucao_prevista ? new Date(comodato.data_devolucao_prevista) : new Date();
    const novaDataDevolucao = new Date(dataAtual.getTime() + periodoAdicional * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').substring(0, 19);
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const renovar = db.transaction(() => {
      db.prepare(`UPDATE comodatos SET 
        periodo_dias = ?, data_devolucao_prevista = ?, data_ultima_renovacao = ?,
        renovacoes_count = renovacoes_count + 1,
        observacoes = COALESCE(observacoes || '\n', '') || ?,
        atualizado_em = ? WHERE id = ?`).run(
        novoPeriodo, novaDataDevolucao, now,
        observacoes || `Renovacao #${comodato.renovacoes_count + 1}`,
        now, req.params.id
      );
      db.prepare(`INSERT INTO comodatos_historico 
        (comodato_id, acao, quantidade, periodo_anterior, periodo_novo, 
         data_devolucao_anterior, data_devolucao_nova, observacoes) 
        VALUES (?, 'RENOVACAO', ?, ?, ?, ?, ?, ?)`).run(
        req.params.id, comodato.quantidade_emprestada,
        periodoAnterior, novoPeriodo,
        comodato.data_devolucao_prevista, novaDataDevolucao,
        observacoes || `Prorrogado por ${periodoAdicional} dias`
      );
    });
    renovar();
    const atualizado = db.prepare('SELECT * FROM comodatos WHERE id = ?').get(req.params.id);
    res.json(atualizado);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DEVOLUCAO
router.post('/:id/devolver', (req, res) => {
  try {
    const { quantidade_devolvida, observacoes } = req.body;
    const comodato = db.prepare('SELECT * FROM comodatos WHERE id = ?').get(req.params.id);
    if (!comodato) return res.status(404).json({ error: 'Comodato nao encontrado' });
    if (!['Aberto', 'Parcial'].includes(comodato.status)) {
      return res.status(400).json({ error: 'Apenas comodatos abertos podem ter devolucao' });
    }
    const pendente = comodato.quantidade_emprestada - comodato.quantidade_devolvida;
    if (quantidade_devolvida > pendente) {
      return res.status(400).json({ error: `Quantidade excede pendente (${pendente})` });
    }
    const novaQtdDevolvida = comodato.quantidade_devolvida + quantidade_devolvida;
    const novoStatus = novaQtdDevolvida >= comodato.quantidade_emprestada ? 'Devolvido' : 'Parcial';
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const devolver = db.transaction(() => {
      db.prepare(`UPDATE comodatos SET 
        quantidade_devolvida = ?, status = ?,
        data_devolucao_real = CASE WHEN ? = 'Devolvido' THEN ? ELSE data_devolucao_real END,
        atualizado_em = ? WHERE id = ?`).run(
        novaQtdDevolvida, novoStatus, novoStatus, now, now, req.params.id
      );
      db.prepare(`INSERT INTO comodatos_historico 
        (comodato_id, acao, quantidade, observacoes) 
        VALUES (?, 'DEVOLUCAO', ?, ?)`).run(
        req.params.id, quantidade_devolvida,
        observacoes || `Devolucao de ${quantidade_devolvida} unidade(s)`
      );
      db.prepare('UPDATE estoque SET qtd_vazios = qtd_vazios + ? WHERE produto_id = ?').run(quantidade_devolvida, comodato.produto_vasilhame_id);
    });
    devolver();
    logAtividade('comodatos', req.params.id, 'DEVOLUCAO', { quantidade_devolvida: comodato.quantidade_devolvida }, { quantidade_devolvida: novaQtdDevolvida, status: novoStatus });
    const atualizado = db.prepare('SELECT * FROM comodatos WHERE id = ?').get(req.params.id);
    res.json(atualizado);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// CANCELAR COMODATO
router.post('/:id/cancelar', (req, res) => {
  try {
    const { observacoes } = req.body;
    const comodato = db.prepare('SELECT * FROM comodatos WHERE id = ?').get(req.params.id);
    if (!comodato) return res.status(404).json({ error: 'Comodato nao encontrado' });
    if (comodato.status === 'Cancelado') return res.status(400).json({ error: 'Ja cancelado' });
    const pendente = comodato.quantidade_emprestada - comodato.quantidade_devolvida;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const cancelar = db.transaction(() => {
      db.prepare(`UPDATE comodatos SET status = 'Cancelado', atualizado_em = ? WHERE id = ?`).run(now, req.params.id);
      db.prepare(`INSERT INTO comodatos_historico 
        (comodato_id, acao, quantidade, observacoes) 
        VALUES (?, 'CANCELAMENTO', ?, ?)`).run(
        req.params.id, pendente, observacoes || 'Comodato cancelado'
      );
      if (pendente > 0) {
        db.prepare('UPDATE estoque SET qtd_vazios = qtd_vazios + ? WHERE produto_id = ?').run(pendente, comodato.produto_vasilhame_id);
      }
    });
    cancelar();
    logAtividade('comodatos', req.params.id, 'CANCELAMENTO', { status: comodato.status }, { status: 'Cancelado' });
    const atualizado = db.prepare('SELECT * FROM comodatos WHERE id = ?').get(req.params.id);
    res.json(atualizado);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
