const express = require('express');
const router = express.Router();
const { db } = require('../database');
const { logPrecoAlterado, logAtividade } = require('../utils');

router.get('/', (req, res) => {
  try {
    const { categoria, busca } = req.query;
    let query = 'SELECT p.*, e.qtd_cheios, e.qtd_vazios FROM produtos p LEFT JOIN estoque e ON p.id = e.produto_id WHERE p.ativo = 1';
    const params = [];
    if (categoria) { query += ' AND p.categoria = ?'; params.push(categoria); }
    if (busca) { query += ' AND p.nome LIKE ?'; params.push('%' + busca + '%'); }
    query += ' ORDER BY p.categoria, p.nome';
    res.json(db.prepare(query).all(...params));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/estoque-baixo', (req, res) => {
  try {
    res.json(db.prepare("SELECT p.*, e.qtd_cheios, e.qtd_vazios FROM produtos p LEFT JOIN estoque e ON p.id = e.produto_id WHERE p.ativo = 1 AND (e.qtd_cheios <= p.estoque_minimo OR e.qtd_cheios IS NULL) ORDER BY p.nome").all());
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', (req, res) => {
  try {
    const p = db.prepare('SELECT p.*, e.qtd_cheios, e.qtd_vazios FROM produtos p LEFT JOIN estoque e ON p.id = e.produto_id WHERE p.id = ?').get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Nao encontrado' });
    res.json(p);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', (req, res) => {
  try {
    const { nome, categoria, preco_venda, requer_vasilhame, estoque_minimo } = req.body;
    if (!nome || !nome.trim()) return res.status(400).json({ error: 'Nome obrigatorio' });
    if (!categoria) return res.status(400).json({ error: 'Categoria obrigatoria' });
    if (preco_venda !== undefined && preco_venda < 0) return res.status(400).json({ error: 'Preco nao pode ser negativo' });
    const categoriasValidas = ['Agua', 'Gas', 'Bebida', 'Outros'];
    if (!categoriasValidas.includes(categoria)) return res.status(400).json({ error: 'Categoria invalida. Use: ' + categoriasValidas.join(', ') });
    const r = db.prepare('INSERT INTO produtos (nome, categoria, preco_venda, requer_vasilhame, estoque_minimo, ativo) VALUES (?, ?, ?, ?, ?, ?)').run(nome.trim(), categoria, preco_venda || 0, requer_vasilhame ? 1 : 0, estoque_minimo || 5, 1);
    db.prepare('INSERT INTO estoque (produto_id, qtd_cheios, qtd_vazios) VALUES (?, 0, 0)').run(r.lastInsertRowid);
    res.status(201).json(db.prepare('SELECT p.*, e.qtd_cheios, e.qtd_vazios FROM produtos p LEFT JOIN estoque e ON p.id = e.produto_id WHERE p.id = ?').get(r.lastInsertRowid));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', (req, res) => {
  try {
    const { nome, categoria, preco_venda, requer_vasilhame, estoque_minimo } = req.body;
    if (!nome || !nome.trim()) return res.status(400).json({ error: 'Nome obrigatorio' });
    if (!categoria) return res.status(400).json({ error: 'Categoria obrigatoria' });
    const categoriasValidas = ['Agua', 'Gas', 'Bebida', 'Outros'];
    if (!categoriasValidas.includes(categoria)) return res.status(400).json({ error: 'Categoria invalida. Use: ' + categoriasValidas.join(', ') });
    if (preco_venda !== undefined && preco_venda < 0) return res.status(400).json({ error: 'Preco nao pode ser negativo' });
    const existente = db.prepare('SELECT id, preco_venda FROM produtos WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ error: 'Produto nao encontrado' });
    if (preco_venda !== undefined && preco_venda !== existente.preco_venda) {
      logPrecoAlterado(req.params.id, existente.preco_venda, preco_venda);
    }
    db.prepare('UPDATE produtos SET nome=?, categoria=?, preco_venda=?, requer_vasilhame=?, estoque_minimo=? WHERE id=?').run(
      nome.trim(), categoria, preco_venda || 0, requer_vasilhame ? 1 : 0, estoque_minimo || 5, req.params.id
    );
    res.json(db.prepare('SELECT p.*, e.qtd_cheios, e.qtd_vazios FROM produtos p LEFT JOIN estoque e ON p.id = e.produto_id WHERE p.id = ?').get(req.params.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', (req, res) => {
  try { db.prepare('UPDATE produtos SET ativo = 0 WHERE id = ?').run(req.params.id); res.json({ message: 'Desativado' }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id/estoque', (req, res) => {
  try {
    const { qtd_cheios, qtd_vazios } = req.body;
    const atual = db.prepare('SELECT * FROM estoque WHERE produto_id = ?').get(req.params.id);
    if (!atual) {
      db.prepare('INSERT INTO estoque (produto_id, qtd_cheios, qtd_vazios) VALUES (?, ?, ?)').run(req.params.id, qtd_cheios || 0, qtd_vazios || 0);
    } else {
      db.prepare('UPDATE estoque SET qtd_cheios=?, qtd_vazios=? WHERE produto_id=?').run(qtd_cheios ?? atual.qtd_cheios, qtd_vazios ?? atual.qtd_vazios, req.params.id);
    }
    res.json(db.prepare('SELECT * FROM estoque WHERE produto_id = ?').get(req.params.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
