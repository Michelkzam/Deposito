# Deposito PDV - Agua, Gas e Bebidas

## Como Instalar e Rodar

### 1. Instalar Node.js
Baixe em https://nodejs.org (versao LTS) e instale.

### 2. Instalar Dependencias
Abra o terminal na pasta do projeto e execute:
```
npm install
```

### 3. Iniciar o Sistema
```
npm start
```
O sistema abre em http://localhost:3000

### 4. Gerar Instalador .EXE (Windows)
```
npm run build:exe
```
O instalador sera gerado na pasta `dist_electron/`

### 5. Acessar pelo Celular
O servidor roda em `0.0.0.0:3000`. Basta acessar `http://IP-DO-PC:3000` pelo navegador do celular na mesma rede Wi-Fi.

---

## Modulos
- **PDV**: Vendas com busca de cliente, vasilhame, troco, impressao
- **Pedidos**: Lista e gerenciamento de status
- **Clientes**: Cadastro completo com endereco e bairro
- **Produtos**: Cadastro com categorias (Agua, Gas, Bebida)
- **Bairros**: Taxas de entrega por bairro
- **Entregadores**: Cadastro de motoqueiros
- **Vasilhames**: Controle de comodatos e devolucoes
- **Estoque**: Controle de cheios e vazios com alerta minimo
- **Entregas**: Prestacao de contas por entregador
- **Relatorios**: Vendas por periodo e CRM de recompra

## API REST
- `GET/POST /api/clientes` - Clientes
- `GET/POST /api/bairros` - Bairros
- `GET/POST /api/produtos` - Produtos
- `GET/POST /api/vendas` - Vendas
- `GET/POST /api/entregadores` - Entregadores
- `GET /api/comodatos/resumo` - Vasilhames
- `GET /api/relatorios/dashboard` - Dashboard
