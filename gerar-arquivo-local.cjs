const fs = require('node:fs');
const path = require('node:path');

const raiz = __dirname;
const pastaDados = path.join(raiz, 'dados');
const lerJson = (nome) => JSON.parse(fs.readFileSync(path.join(pastaDados, `${nome}.json`), 'utf8'));
const nomes = lerJson('manifesto');
const dados = Object.fromEntries(nomes.map((nome) => [nome, lerJson(nome)]));
const atlas = fs.readFileSync(path.join(raiz, dados.materiais.atlas.arquivo));
const texturaLocal = `data:image/jpeg;base64,${atlas.toString('base64')}`;
const conteudo = '// Gerado por gerar-arquivo-local.cjs para abertura por duplo clique.\n' +
  `window.campoDeBatalha = ${JSON.stringify({ dados, texturaLocal })};\n`;

fs.writeFileSync(path.join(pastaDados, 'arquivo-local.js'), conteudo);
