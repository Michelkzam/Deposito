const express = require('express');
const router = express.Router();
const { db } = require('../database');

router.get('/', (req, res) => {
  try { res.json(db.prepare('SELECT * FROM entregadores WHERE ativo = 1 ORDER BY nome').all()); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', (req, res) => {
  try {
    const entregador = db.prepare('SELECT * FROM entregadores WHERE id = ?').get(req.params.id);
    if (!entregador) return res.status(404).json({ error: 'Entregador nao encontrado' });
    res.json(entregador);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', (req, res) => {
  try {
    const { nome, telefone } = req.body;
    if (!nome || !nome.trim()) return res.status(400).json({ error: 'Nome obrigatorio' });
    const r = db.prepare('INSERT INTO entregadores (nome, telefone, ativo) VALUES (?, ?, 1)').run(nome.trim(), (telefone || '').trim());
    res.status(201).json(db.prepare('SELECT * FROM entregadores WHERE id = ?').get(r.lastInsertRowid));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', (req, res) => {
  try {
    const { nome, telefone } = req.body;
    if (!nome || !nome.trim()) return res.status(400).json({ error: 'Nome obrigatorio' });
    const existente = db.prepare('SELECT id FROM entregadores WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ error: 'Entregador nao encontrado' });
    db.prepare('UPDATE entregadores SET nome=?, telefone=? WHERE id=?').run(nome.trim(), (telefone || '').trim(), req.params.id);
    res.json(db.prepare('SELECT * FROM entregadores WHERE id = ?').get(req.params.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', (req, res) => {
  try { db.prepare('UPDATE entregadores SET ativo = 0 WHERE id = ?').run(req.params.id); res.json({ message: 'Desativado' }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
