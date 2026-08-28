const express = require('express');
const router = express.Router();
const { db } = require('../database');

router.get('/', (req, res) => {
  try {
    const { busca } = req.query;
    let clientes;
    if (busca) {
      clientes = db.prepare('SELECT * FROM clientes WHERE nome LIKE ? OR telefone LIKE ? ORDER BY nome').all('%' + busca + '%', '%' + busca + '%');
    } else {
      clientes = db.prepare('SELECT * FROM clientes ORDER BY nome').all();
    }
    res.json(clientes);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', (req, res) => {
  try {
    const c = db.prepare('SELECT * FROM clientes WHERE id = ?').get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Nao encontrado' });
    res.json(c);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', (req, res) => {
  try {
    const { nome, telefone, endereco, bairro, ponto_referencia, observacoes_entrega } = req.body;
    if (!nome || !nome.trim()) return res.status(400).json({ error: 'Nome obrigatorio' });
    if (!telefone || !telefone.trim()) return res.status(400).json({ error: 'Telefone obrigatorio' });
    if (nome.length > 200) return res.status(400).json({ error: 'Nome muito longo (max 200 caracteres)' });
    if (telefone.length > 20) return res.status(400).json({ error: 'Telefone muito longo (max 20 caracteres)' });
    const r = db.prepare('INSERT INTO clientes (nome, telefone, endereco, bairro, ponto_referencia, observacoes_entrega) VALUES (?, ?, ?, ?, ?, ?)').run(nome.trim(), telefone.trim(), (endereco || '').trim(), (bairro || '').trim(), (ponto_referencia || '').trim(), (observacoes_entrega || '').trim());
    const c = db.prepare('SELECT * FROM clientes WHERE id = ?').get(r.lastInsertRowid);
    res.status(201).json(c);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', (req, res) => {
  try {
    const { nome, telefone, endereco, bairro, ponto_referencia, observacoes_entrega } = req.body;
    if (!nome || !nome.trim()) return res.status(400).json({ error: 'Nome obrigatorio' });
    if (!telefone || !telefone.trim()) return res.status(400).json({ error: 'Telefone obrigatorio' });
    if (nome.trim().length > 200) return res.status(400).json({ error: 'Nome muito longo (max 200)' });
    if (telefone.trim().length > 20) return res.status(400).json({ error: 'Telefone muito longo (max 20)' });
    const existente = db.prepare('SELECT id FROM clientes WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ error: 'Cliente nao encontrado' });
    db.prepare(`UPDATE clientes SET nome=?, telefone=?, endereco=?, bairro=?, ponto_referencia=?, 
      observacoes_entrega=?, atualizado_em=datetime('now','localtime') WHERE id=?`).run(
      nome.trim(), telefone.trim(), (endereco || '').trim(), (bairro || '').trim(),
      (ponto_referencia || '').trim(), (observacoes_entrega || '').trim(), req.params.id);
    res.json(db.prepare('SELECT * FROM clientes WHERE id = ?').get(req.params.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', (req, res) => {
  try {
    const cliente = db.prepare('SELECT id FROM clientes WHERE id = ?').get(req.params.id);
    if (!cliente) return res.status(404).json({ error: 'Cliente nao encontrado' });
    // Verificar se tem vendas vinculadas
    const temVendas = db.prepare('SELECT COUNT(*) as n FROM vendas WHERE cliente_id = ?').get(req.params.id);
    if (temVendas.n > 0) {
      return res.status(400).json({ error: 'Cliente possui vendas e nao pode ser excluido' });
    }
    // Verificar se tem comodatos vinculados
    const temComodatos = db.prepare("SELECT COUNT(*) as n FROM comodatos WHERE cliente_id = ? AND status IN ('Aberto','Parcial')").get(req.params.id);
    if (temComodatos.n > 0) {
      return res.status(400).json({ error: 'Cliente possui comodatos ativos e nao pode ser excluido' });
    }
    db.prepare('DELETE FROM clientes WHERE id = ?').run(req.params.id);
    res.json({ message: 'Removido' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id/comodatos', (req, res) => {
  try {
    const c = db.prepare("SELECT c.*, p.nome as produto_nome FROM comodatos c LEFT JOIN produtos p ON c.produto_vasilhame_id = p.id WHERE c.cliente_id = ? AND c.status IN ('Aberto', 'Parcial')").all(req.params.id);
    res.json(c || []);
  } catch (err) { res.json([]); }
});

module.exports = router;
