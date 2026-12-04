(() => {
  const campanha = document.body.dataset.modo === 'campanha';
  document.body.insertAdjacentHTML('afterbegin', `
<header>
  <div id="missionStatus"></div>
  <div><span id="lTime">Tempo</span><b id="hTime">–</b></div>
  <div><span id="lHits">Headshots</span><b id="hHits">0</b></div>
  <div><span>Precisão</span><b id="hAcc">–</b></div>
  <div class="reaction"><span>Reação média</span><b id="hReac">–</b></div>
</header>
<main>
  <canvas id="c"></canvas>
  <canvas id="fx"></canvas>
  <div id="touch" hidden>
    <div id="joystick" hidden><i></i></div>
    <button id="touchPause" data-action="pause">Pausa</button>
    <div class="touch-buttons">
      <button data-action="take">Interagir</button><button data-action="reload">Recarregar</button><button data-action="grenade">Granada</button>
      <button data-action="jump">Pular</button><button data-action="crouch">Agachar</button><button data-action="scope">Mira</button>
      <button data-action="weapon">Armas</button><button data-action="secondary">Secundária</button><button data-action="fire">Atirar</button>
      <button data-action="sniper">Sniper</button>
    </div>
  </div>
  <div id="pick" hidden><div class="box"><h1 id="pickT">Arma principal</h1><p id="pickP"></p><div id="pickBtns"></div><button id="pickX" class="alt">Cancelar</button></div></div>
  <div id="menu">
    <div class="box">
      <nav class="secoes" aria-label="Modos do jogo">
        <a href="index.html"${campanha ? ' aria-current="page"' : ''}>Campanha</a>
        <a href="partidas.html"${campanha ? '' : ' aria-current="page"'}>Partidas livres</a>
      </nav>
      <h1><span>Campo de</span> Batalha</h1>
      ${campanha ? '<label>Campanha<select id="campaignChoice"></select></label>' : ''}
      <div class="brief"><strong id="briefTitle">${campanha ? "Operação Aurora" : "Operação Bandeira"}</strong><p id="briefText"></p></div>
      <p id="result" role="status"></p>
      <p id="info" hidden>WASD ou setas para andar · Espaço para pular · Shift para correr · Toque em Ctrl para agachar ou levantar · Segure C para agachar · H para se esconder.<br>Agache no matagal para se ocultar. Inimigos próximos podem te notar e o disparo denuncia sua posição.<br>Botão esquerdo para atirar · Botão direito e roda para usar a luneta do sniper.<br>1 arma principal · 2 secundária · 3 faca · 4 sniper · T para escolher arma.<br>${campanha ? "E para interagir com o cenário" : "E para pegar a bandeira na missão solo"} · R para recarregar · G para granada · Esc para pausar.<br>No toque, mova o polegar esquerdo e arraste o direito para mirar.</p>
      ${campanha ? '' : `
      <div class="selectors">
        <label>Cenário<select id="map"></select></label>
        <label>Modo de jogo<select id="gameType"></select></label>
      </div>`}
      <div id="cfg" hidden>
      <label>Controles
        <select id="platform"><option value="desktop">Teclado e mouse</option><option value="touch">Toque</option></select>
      </label>
      <label>Dificuldade
        <select id="mode">
          <option value="easy">Fácil (inimigos lentos e imprecisos)</option>
          <option value="medium" selected>Médio</option>
          <option value="hard">Difícil (rápidos, precisos e mais dano)</option>
        </select>
      </label>
      ${campanha ? '' : `
      <label>Duração
        <select id="dur"><option value="300">5 minutos</option><option value="600">10 minutos</option></select>
      </label>`}
      <label>Arma inicial
        <select id="weapon"></select>
      </label>
      <label class="check"><input type="checkbox" id="recoil" checked> Recuo da arma</label>
      <label class="check"><input type="checkbox" id="sound" checked> Efeitos de combate</label>
      <label class="check"><input type="checkbox" id="music" checked> Música</label>
      <label class="check"><input type="checkbox" id="ambience" checked> Som ambiente</label>
      <label><span>Campo de visão: <b id="fovV">90</b>°</span>
        <input type="range" id="fov" min="70" max="110" step="1" value="90">
      </label>
      <label><span>Sensibilidade do mouse: <b id="sensV">1.00</b></span>
        <input type="range" id="sens" min="0.2" max="3" step="0.05" value="1">
      </label>
      </div><div class="row"><button id="start" disabled>${campanha ? "Iniciar campanha" : "Iniciar missão"}</button><button id="gear" class="alt" title="Configurações" aria-label="Configurações">⚙</button><button id="infoBtn" class="alt" title="Instruções" aria-label="Instruções">?</button></div>
      ${campanha ? '<button id="testFinal" disabled class="alt">Testar fase final</button>' : ''}
      <button id="resume" class="alt" hidden>Continuar partida</button>
      ${campanha ? '<button id="endVictory" class="alt" hidden>Encerrar campanha</button>' : ''}
      <p id="best"></p>
    </div>
  </div>
</main>
`);
})();
