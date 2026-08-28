const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'deposito.db');

let sqliteDb = null;

function getDb() {
  if (!sqliteDb) {
    sqliteDb = new Database(DB_PATH);
    sqliteDb.pragma('journal_mode = WAL');
    sqliteDb.pragma('foreign_keys = ON');
    sqliteDb.pragma('busy_timeout = 5000');
  }
  return sqliteDb;
}

function initializeDatabase() {
  const db = getDb();

  db.exec(`
    -- =============================================
    -- TABELA: clientes
    -- Armazena dados dos clientes do deposito
    -- =============================================
    CREATE TABLE IF NOT EXISTS clientes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      telefone TEXT NOT NULL DEFAULT '',
      endereco TEXT DEFAULT '',
      bairro TEXT DEFAULT '',
      ponto_referencia TEXT DEFAULT '',
      observacoes_entrega TEXT DEFAULT '',
      data_ultimo_pedido TEXT,
      criado_em TEXT DEFAULT (datetime('now','localtime')),
      atualizado_em TEXT DEFAULT (datetime('now','localtime'))
    );

    -- =============================================
    -- TABELA: bairros
    -- Cadastro de bairros com taxas de entrega
    -- =============================================
    CREATE TABLE IF NOT EXISTS bairros (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL UNIQUE,
      taxa_entrega REAL DEFAULT 0,
      criado_em TEXT DEFAULT (datetime('now','localtime'))
    );

    -- =============================================
    -- TABELA: produtos
    -- Cadastro de produtos (agua, gas, bebidas, etc)
    -- =============================================
    CREATE TABLE IF NOT EXISTS produtos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT 'Outros',
      preco_venda REAL DEFAULT 0,
      requer_vasilhame INTEGER DEFAULT 0,
      estoque_minimo INTEGER DEFAULT 5,
      ativo INTEGER DEFAULT 1,
      criado_em TEXT DEFAULT (datetime('now','localtime'))
    );

    -- =============================================
    -- TABELA: estoque
    -- Controle de estoque por produto (cheios/vazios)
    -- Relacionamento 1:1 com produtos
    -- =============================================
    CREATE TABLE IF NOT EXISTS estoque (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      produto_id INTEGER UNIQUE NOT NULL,
      qtd_cheios INTEGER DEFAULT 0,
      qtd_vazios INTEGER DEFAULT 0,
      criado_em TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (produto_id) REFERENCES produtos(id) ON DELETE CASCADE
    );

    -- =============================================
    -- TABELA: entregadores
    -- Cadastro de motoqueiros/entregadores
    -- =============================================
    CREATE TABLE IF NOT EXISTS entregadores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      telefone TEXT DEFAULT '',
      ativo INTEGER DEFAULT 1,
      criado_em TEXT DEFAULT (datetime('now','localtime'))
    );

    -- =============================================
    -- TABELA: vendas
    -- Registro de todas as vendas realizadas
    -- Relaciona com clientes e entregadores
    -- =============================================
    CREATE TABLE IF NOT EXISTS vendas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER NOT NULL,
      entregador_id INTEGER,
      valor_produtos REAL DEFAULT 0,
      taxa_entrega REAL DEFAULT 0,
      valor_total REAL DEFAULT 0,
      forma_pagamento TEXT DEFAULT 'A_Definir',
      valor_troco REAL DEFAULT 0,
      origem TEXT DEFAULT 'Balcao',
      status TEXT DEFAULT 'Pendente',
      data_hora TEXT DEFAULT (datetime('now','localtime')),
      criado_em TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE RESTRICT,
      FOREIGN KEY (entregador_id) REFERENCES entregadores(id) ON DELETE SET NULL
    );

    -- =============================================
    -- TABELA: itens_venda
    -- Itens de cada venda (produtos vendidos)
    -- Relaciona vendas com produtos
    -- =============================================
    CREATE TABLE IF NOT EXISTS itens_venda (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venda_id INTEGER NOT NULL,
      produto_id INTEGER NOT NULL,
      quantidade INTEGER DEFAULT 1,
      preco_unitario REAL DEFAULT 0,
      tipo_vasilhame TEXT DEFAULT 'N/A',
      criado_em TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (venda_id) REFERENCES vendas(id) ON DELETE CASCADE,
      FOREIGN KEY (produto_id) REFERENCES produtos(id) ON DELETE RESTRICT
    );

    -- =============================================
    -- TABELA: comodatos
    -- Controle de vasilhames emprestados (comodato)
    -- Relaciona com clientes, vendas e produtos
    -- Suporta periodos, renovacoes e historico
    -- =============================================
    CREATE TABLE IF NOT EXISTS comodatos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER NOT NULL,
      venda_id INTEGER,
      produto_vasilhame_id INTEGER NOT NULL,
      quantidade_emprestada INTEGER DEFAULT 0,
      quantidade_devolvida INTEGER DEFAULT 0,
      status TEXT DEFAULT 'Aberto',
      tipo_vasilhame TEXT DEFAULT 'Botijao',
      periodo_dias INTEGER DEFAULT 30,
      data_emprestimo TEXT DEFAULT (datetime('now','localtime')),
      data_devolucao_prevista TEXT,
      data_devolucao_real TEXT,
      data_ultima_renovacao TEXT,
      renovacoes_count INTEGER DEFAULT 0,
      observacoes TEXT DEFAULT '',
      criado_em TEXT DEFAULT (datetime('now','localtime')),
      atualizado_em TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE RESTRICT,
      FOREIGN KEY (venda_id) REFERENCES vendas(id) ON DELETE SET NULL,
      FOREIGN KEY (produto_vasilhame_id) REFERENCES produtos(id) ON DELETE RESTRICT
    );

    -- =============================================
    -- TABELA: comodatos_historico
    -- Historico de movimentacoes dos comodatos
    -- Registra cada renovacao, devolucao, etc
    -- =============================================
    CREATE TABLE IF NOT EXISTS comodatos_historico (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comodato_id INTEGER NOT NULL,
      acao TEXT NOT NULL,
      quantidade INTEGER DEFAULT 0,
      data_acao TEXT DEFAULT (datetime('now','localtime')),
      periodo_anterior INTEGER,
      periodo_novo INTEGER,
      data_devolucao_anterior TEXT,
      data_devolucao_nova TEXT,
      observacoes TEXT DEFAULT '',
      usuario TEXT DEFAULT 'Sistema',
      FOREIGN KEY (comodato_id) REFERENCES comodatos(id) ON DELETE CASCADE
    );

    -- =============================================
    -- TABELA: configuracoes
    -- Configuracoes gerais do sistema
    -- Armazena como JSON strings
    -- =============================================
    CREATE TABLE IF NOT EXISTS configuracoes (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      empresa TEXT DEFAULT '{}',
      banco TEXT DEFAULT '{}',
      pix TEXT DEFAULT '{}',
      whatsapp TEXT DEFAULT '{}',
      sistema TEXT DEFAULT '{}'
    );

    -- =============================================
    -- TABELA: historico_precos
    -- Historico de alteracoes de preco dos produtos
    -- =============================================
    CREATE TABLE IF NOT EXISTS historico_precos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      produto_id INTEGER NOT NULL,
      preco_anterior REAL DEFAULT 0,
      preco_novo REAL DEFAULT 0,
      alterado_em TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (produto_id) REFERENCES produtos(id) ON DELETE CASCADE
    );

    -- =============================================
    -- TABELA: log_atividades
    -- Log de atividades do sistema (auditoria)
    -- =============================================
    CREATE TABLE IF NOT EXISTS log_atividades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tabela TEXT NOT NULL,
      registro_id INTEGER,
      acao TEXT NOT NULL,
      dados_anteriores TEXT,
      dados_novos TEXT,
      criado_em TEXT DEFAULT (datetime('now','localtime'))
    );

    -- =============================================
    -- INDICES para performance
    -- =============================================
    CREATE INDEX IF NOT EXISTS idx_vendas_cliente ON vendas(cliente_id);
    CREATE INDEX IF NOT EXISTS idx_vendas_entregador ON vendas(entregador_id);
    CREATE INDEX IF NOT EXISTS idx_vendas_status ON vendas(status);
    CREATE INDEX IF NOT EXISTS idx_vendas_data ON vendas(data_hora);
    CREATE INDEX IF NOT EXISTS idx_itens_venda_venda ON itens_venda(venda_id);
    CREATE INDEX IF NOT EXISTS idx_itens_venda_produto ON itens_venda(produto_id);
    CREATE INDEX IF NOT EXISTS idx_comodatos_cliente ON comodatos(cliente_id);
    CREATE INDEX IF NOT EXISTS idx_comodatos_status ON comodatos(status);
    CREATE INDEX IF NOT EXISTS idx_comodatos_produto ON comodatos(produto_vasilhame_id);
    CREATE INDEX IF NOT EXISTS idx_comodatos_vencimento ON comodatos(data_devolucao_prevista);
    CREATE INDEX IF NOT EXISTS idx_comodatos_historico_comodato ON comodatos_historico(comodato_id);
    CREATE INDEX IF NOT EXISTS idx_estoque_produto ON estoque(produto_id);
    CREATE INDEX IF NOT EXISTS idx_clientes_telefone ON clientes(telefone);
    CREATE INDEX IF NOT EXISTS idx_clientes_nome ON clientes(nome);
    CREATE INDEX IF NOT EXISTS idx_produtos_categoria ON produtos(categoria);
    CREATE INDEX IF NOT EXISTS idx_log_atividades_tabela ON log_atividades(tabela);
  `);

  // Inserir registro de configuracoes se nao existir
  const configExiste = db.prepare('SELECT id FROM configuracoes WHERE id = 1').get();
  if (!configExiste) {
    db.prepare("INSERT INTO configuracoes (id, empresa, banco, pix, whatsapp, sistema) VALUES (1, '{}', '{}', '{}', '{}', '{}')").run();
    console.log('[Database] Registro de configuracoes criado');
  }

  // Garantir que todo produto tenha registro de estoque
  const produtosSemEstoque = db.prepare(`
    SELECT p.id FROM produtos p 
    LEFT JOIN estoque e ON p.id = e.produto_id 
    WHERE e.id IS NULL
  `).all();
  for (const p of produtosSemEstoque) {
    db.prepare('INSERT INTO estoque (produto_id, qtd_cheios, qtd_vazios) VALUES (?, 0, 0)').run(p.id);
    console.log('[Database] Estoque criado para produto ID', p.id);
  }

  console.log('[Database] SQLite pronto em:', DB_PATH);
}

const db = {
  prepare(sql) {
    const d = getDb();
    const stmt = d.prepare(sql);

    return {
      run(...params) {
        const result = stmt.run(...params);
        return { lastInsertRowid: result.lastInsertRowid, changes: result.changes };
      },
      get(...params) {
        return stmt.get(...params);
      },
      all(...params) {
        return stmt.all(...params);
      }
    };
  },

  exec(sql) {
    const d = getDb();
    d.exec(sql);
  },

  pragma(str) {
    const d = getDb();
    d.pragma(str);
  },

  transaction(fn) {
    const d = getDb();
    return d.transaction(fn);
  }
};

module.exports = { db, initializeDatabase };
