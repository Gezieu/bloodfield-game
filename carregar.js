(() => {
  function carregarScript(arquivo) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = arquivo;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Falha ao carregar ${arquivo}`));
      document.head.appendChild(script);
    });
  }

  async function lerJson(arquivo) {
    const resposta = await fetch(`dados/${arquivo}.json`);
    if (!resposta.ok) throw new Error(`Falha ao carregar ${arquivo}.json (${resposta.status})`);
    return resposta.json();
  }

  async function iniciar() {
    if (location.protocol === 'file:') {
      await carregarScript('dados/arquivo-local.js');
    } else {
      const arquivos = await lerJson('manifesto');
      const entradas = await Promise.all(arquivos.map(async (nome) => [nome, await lerJson(nome)]));
      window.campoDeBatalha = { dados: Object.fromEntries(entradas) };
    }
    await carregarScript('jogo.js');
  }

  iniciar().catch((erro) => {
    document.getElementById('result').textContent = 'Não foi possível carregar os recursos. Confira se a pasta do jogo está completa.';
    console.error(erro);
  });
})();
