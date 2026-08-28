const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const HMAC_SECRET = 'd3p0s1t0p4v_l1c3nc3_s3cr3t_2025!@#$%';
const LICENCA_FILE = 'licenca.json';

function getLicencaPath(dataDir) {
  return path.join(dataDir, LICENCA_FILE);
}

function gerarAssinatura(dados) {
  return crypto.createHmac('sha256', HMAC_SECRET)
    .update(dados)
    .digest('hex');
}

function criarChave(nomeCliente, dataExpiracao) {
  const payload = `${nomeCliente.toUpperCase()}|${dataExpiracao}`;
  const assinatura = gerarAssinatura(payload);
  const chave = Buffer.from(`${payload}|${assinatura}`).toString('base64url');
  return chave;
}

function validarChave(chave) {
  try {
    const decodificada = Buffer.from(chave, 'base64url').toString('utf8');
    const partes = decodificada.split('|');
    if (partes.length !== 3) return { valida: false, erro: 'Formato invalido' };

    const [nome, dataExp, assinaturaRecebida] = partes;

    const payload = `${nome}|${dataExp}`;
    const assinaturaEsperada = gerarAssinatura(payload);

    if (assinaturaRecebida !== assinaturaEsperada) {
      return { valida: false, erro: 'Chave invalida ou adulterada' };
    }

    const agora = new Date();
    const ano = parseInt(dataExp.substring(0, 4));
    const mes = parseInt(dataExp.substring(4, 6)) - 1;
    const dia = parseInt(dataExp.substring(6, 8));
    const dataExpiracao = new Date(ano, mes, dia, 23, 59, 59);

    if (agora > dataExpiracao) {
      return { valida: false, erro: 'Chave expirada em ' + dataExp, nome, dataExpiracao: dataExp };
    }

    const diasRestantes = Math.ceil((dataExpiracao - agora) / (1000 * 60 * 60 * 24));

    return {
      valida: true,
      nome: nome,
      dataExpiracao: dataExp,
      diasRestantes
    };
  } catch (e) {
    return { valida: false, erro: 'Chave corrompida' };
  }
}

function salvarLicenca(dataDir, chave, info) {
  const licencaPath = getLicencaPath(dataDir);
  const dados = {
    chave,
    nome: info.nome,
    dataExpiracao: info.dataExpiracao,
    ativadaEm: new Date().toISOString(),
    versao: require(path.join(__dirname, '..', 'package.json')).version
  };
  fs.writeFileSync(licencaPath, JSON.stringify(dados, null, 2));
}

function carregarLicenca(dataDir) {
  const licencaPath = getLicencaPath(dataDir);
  if (!fs.existsSync(licencaPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(licencaPath, 'utf8'));
  } catch (e) {
    return null;
  }
}

function verificarLicenca(dataDir) {
  const licenca = carregarLicenca(dataDir);
  if (!licenca || !licenca.chave) return { ativa: false, erro: 'Nenhuma licenca encontrada' };

  const resultado = validarChave(licenca.chave);
  if (!resultado.valida) {
    return { ativa: false, erro: resultado.erro };
  }

  return {
    ativa: true,
    nome: resultado.nome,
    dataExpiracao: resultado.dataExpiracao,
    diasRestantes: resultado.diasRestantes
  };
}

module.exports = {
  criarChave,
  validarChave,
  salvarLicenca,
  carregarLicenca,
  verificarLicenca
};
