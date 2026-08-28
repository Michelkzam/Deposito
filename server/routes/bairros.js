const express = require('express');
const router = express.Router();
const { db } = require('../database');

router.get('/', (req, res) => {
  try { res.json(db.prepare('SELECT * FROM bairros ORDER BY nome').all()); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', (req, res) => {
  try {
    const { nome, taxa_entrega } = req.body;
    if (!nome || !nome.trim()) return res.status(400).json({ error: 'Nome obrigatorio' });
    if (taxa_entrega !== undefined && taxa_entrega < 0) return res.status(400).json({ error: 'Taxa nao pode ser negativa' });
    const r = db.prepare('INSERT INTO bairros (nome, taxa_entrega) VALUES (?, ?)').run(nome.trim(), taxa_entrega || 0);
    res.status(201).json(db.prepare('SELECT * FROM bairros WHERE id = ?').get(r.lastInsertRowid));
  } catch (err) {
    if (err.message && err.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'Bairro ja cadastrado' });
    }
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id', (req, res) => {
  try {
    const { nome, taxa_entrega } = req.body;
    if (!nome || !nome.trim()) return res.status(400).json({ error: 'Nome obrigatorio' });
    if (taxa_entrega !== undefined && taxa_entrega < 0) return res.status(400).json({ error: 'Taxa nao pode ser negativa' });
    const existente = db.prepare('SELECT id FROM bairros WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ error: 'Bairro nao encontrado' });
    db.prepare('UPDATE bairros SET nome=?, taxa_entrega=? WHERE id=?').run(nome.trim(), taxa_entrega || 0, req.params.id);
    res.json(db.prepare('SELECT * FROM bairros WHERE id = ?').get(req.params.id));
  } catch (err) {
    if (err.message && err.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'Bairro ja cadastrado' });
    }
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  try { db.prepare('DELETE FROM bairros WHERE id = ?').run(req.params.id); res.json({ message: 'Removido' }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/taxa/:nome', (req, res) => {
  try {
    const b = db.prepare('SELECT taxa_entrega FROM bairros WHERE nome = ?').get(req.params.nome);
    res.json({ taxa: b ? b.taxa_entrega : 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
