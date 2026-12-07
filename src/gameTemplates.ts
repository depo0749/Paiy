export const PLATFORMER_2D: Record<string, string> = {
  'index.html': `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>Paiy Platformer</title>
<link rel="stylesheet" href="style.css"></head>
<body><canvas id="game" width="800" height="450"></canvas>
<p>← → / A D: hareket · Boşluk / W: zıpla · Altınları topla!</p>
<script src="game.js"></script></body></html>
`,
  'style.css': `html,body{margin:0;background:#0b1020;color:#9fb0d0;font-family:system-ui,sans-serif;text-align:center}
canvas{display:block;margin:12px auto 4px;max-width:100%;background:#15203d;border-radius:8px}
p{font-size:13px;margin:4px}
`,
  'game.js': `// Paiy Game Studio — 2D platform şablonu
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const GRAVITY = 1800, SPEED = 260, JUMP = 640;
const platforms = [
  {x:0,y:410,w:800,h:40},{x:140,y:320,w:140,h:16},{x:350,y:250,w:140,h:16},
  {x:570,y:320,w:140,h:16},{x:620,y:180,w:130,h:16},
];
let coins = [{x:200,y:285},{x:420,y:215},{x:640,y:285},{x:680,y:145},{x:60,y:375}];
const player = {x:40,y:360,w:28,h:40,vx:0,vy:0,onGround:false};
let score = 0, won = false;
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'Space') e.preventDefault(); });
addEventListener('keyup', e => { keys[e.code] = false; });

function update(dt) {
  const left = keys.ArrowLeft || keys.KeyA, right = keys.ArrowRight || keys.KeyD;
  player.vx = (right ? 1 : 0) * SPEED - (left ? 1 : 0) * SPEED;
  if ((keys.Space || keys.ArrowUp || keys.KeyW) && player.onGround) { player.vy = -JUMP; player.onGround = false; }
  player.vy += GRAVITY * dt;
  player.x += player.vx * dt;
  player.x = Math.max(0, Math.min(canvas.width - player.w, player.x));
  player.y += player.vy * dt;
  player.onGround = false;
  for (const p of platforms) {
    const overlapX = player.x < p.x + p.w && player.x + player.w > p.x;
    const wasAbove = player.y + player.h - player.vy * dt <= p.y + 1;
    if (overlapX && wasAbove && player.y + player.h >= p.y && player.vy >= 0) {
      player.y = p.y - player.h; player.vy = 0; player.onGround = true;
    }
  }
  if (player.y > canvas.height + 200) { player.x = 40; player.y = 360; player.vy = 0; }
  coins = coins.filter(c => {
    const hit = Math.abs(c.x - (player.x + player.w / 2)) < 22 && Math.abs(c.y - (player.y + player.h / 2)) < 30;
    if (hit) { score++; console.log('Altın toplandı: ' + score); }
    return !hit;
  });
  if (!coins.length && !won) { won = true; console.log('Seviye tamamlandı!'); }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#3b8f5a';
  for (const p of platforms) ctx.fillRect(p.x, p.y, p.w, p.h);
  ctx.fillStyle = '#ffd24a';
  for (const c of coins) { ctx.beginPath(); ctx.arc(c.x, c.y, 9, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#6aa8ff';
  ctx.fillRect(player.x, player.y, player.w, player.h);
  ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif';
  ctx.fillText('Altın: ' + score, 12, 24);
  if (won) { ctx.font = '36px sans-serif'; ctx.fillText('Kazandın!', 300, 200); }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  update(dt); draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
`,
};

const TOPDOWN_GAME_JS = String.raw`// Paiy Game Studio — top-down macera şablonu
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const TILE = 40;
const level = [
  "####################",
  "#....G.............#",
  "#..####....###.....#",
  "#...............G..#",
  "#.####....####.....#",
  "#..................#",
  "#....S.............#",
  "#........####......#",
  "#..G...............#",
  "#.....####.........#",
  "#..............E...#",
  "####################",
];
const keys = new Set();
const gems = [];
const enemies = [];
let exit = { x: 0, y: 0 };
let collected = 0;
let health = 3;
let won = false;
let lost = false;
let last = performance.now();
let elapsed = 0;
const player = { x: 60, y: 60, r: 12, speed: 190, invulnerable: 0 };

for (let row = 0; row < level.length; row++) {
  for (let col = 0; col < level[row].length; col++) {
    const tile = level[row][col];
    if (tile === 'G') gems.push({ x: col * TILE + TILE / 2, y: row * TILE + TILE / 2, taken: false });
    if (tile === 'S') enemies.push({ x: col * TILE + TILE / 2, y: row * TILE + TILE / 2, homeX: col * TILE + TILE / 2, phase: 0 });
    if (tile === 'E') exit = { x: col * TILE + TILE / 2, y: row * TILE + TILE / 2 };
  }
}

function keyChange(event, pressed) {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
  if (pressed) keys.add(event.code);
  else keys.delete(event.code);
}
addEventListener('keydown', event => keyChange(event, true));
addEventListener('keyup', event => keyChange(event, false));
addEventListener('blur', () => keys.clear());
document.querySelectorAll('[data-key]').forEach(button => {
  const code = button.dataset.key;
  button.addEventListener('pointerdown', event => { event.preventDefault(); keys.add(code); button.setPointerCapture(event.pointerId); });
  const release = () => keys.delete(code);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
});

function wallAt(x, y) {
  const col = Math.floor(x / TILE);
  const row = Math.floor(y / TILE);
  return row < 0 || row >= level.length || col < 0 || col >= level[row].length || level[row][col] === '#';
}
function collides(x, y) {
  const r = player.r - 2;
  return wallAt(x - r, y - r) || wallAt(x + r, y - r) || wallAt(x - r, y + r) || wallAt(x + r, y + r);
}
function resetGame() {
  player.x = 60; player.y = 60; player.invulnerable = 0;
  collected = 0; health = 3; won = false; lost = false; elapsed = 0;
  gems.forEach(gem => { gem.taken = false; });
  enemies.forEach((enemy, index) => { enemy.x = enemy.homeX; enemy.phase = index * 2; });
  keys.clear();
  console.log('Seviye yeniden başlatıldı.');
}
document.getElementById('restart').addEventListener('click', resetGame);

function update(dt) {
  if (won || lost) return;
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  const up = keys.has('ArrowUp') || keys.has('KeyW');
  const down = keys.has('ArrowDown') || keys.has('KeyS');
  let dx = (right ? 1 : 0) - (left ? 1 : 0);
  let dy = (down ? 1 : 0) - (up ? 1 : 0);
  if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
  const nextX = player.x + dx * player.speed * dt;
  const nextY = player.y + dy * player.speed * dt;
  if (!collides(nextX, player.y)) player.x = nextX;
  if (!collides(player.x, nextY)) player.y = nextY;
  player.invulnerable = Math.max(0, player.invulnerable - dt);
  elapsed += dt;

  for (const enemy of enemies) {
    enemy.phase += dt * 1.7;
    enemy.x = enemy.homeX + Math.sin(enemy.phase) * 34;
    const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    if (distance < player.r + 14 && player.invulnerable <= 0) {
      health--;
      player.invulnerable = 1.2;
      const push = distance || 1;
      player.x += ((player.x - enemy.x) / push) * 22;
      player.y += ((player.y - enemy.y) / push) * 22;
      console.log('Slime çarptı. Kalan can: ' + health);
      if (health <= 0) { lost = true; console.log('Oyun bitti. Yeniden başlatıp tekrar dene.'); }
    }
  }
  for (const gem of gems) {
    if (!gem.taken && Math.hypot(player.x - gem.x, player.y - gem.y) < 22) {
      gem.taken = true; collected++;
      console.log('Kristal toplandı: ' + collected + '/' + gems.length);
    }
  }
  if (collected === gems.length && Math.hypot(player.x - exit.x, player.y - exit.y) < 24) {
    won = true;
    console.log('Seviye tamamlandı! Süre: ' + elapsed.toFixed(1) + ' sn');
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let row = 0; row < level.length; row++) {
    for (let col = 0; col < level[row].length; col++) {
      const x = col * TILE, y = row * TILE;
      ctx.fillStyle = level[row][col] === '#' ? '#263653' : ((row + col) % 2 ? '#17263c' : '#1b2c45');
      ctx.fillRect(x, y, TILE, TILE);
      if (level[row][col] === '#') {
        ctx.fillStyle = '#344967'; ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
      }
    }
  }
  ctx.fillStyle = collected === gems.length ? '#42d69a' : '#65738c';
  ctx.fillRect(exit.x - 13, exit.y - 13, 26, 26);
  ctx.fillStyle = '#f5d76e';
  for (const gem of gems) if (!gem.taken) {
    ctx.beginPath(); ctx.moveTo(gem.x, gem.y - 10); ctx.lineTo(gem.x + 8, gem.y); ctx.lineTo(gem.x, gem.y + 10); ctx.lineTo(gem.x - 8, gem.y); ctx.closePath(); ctx.fill();
  }
  for (const enemy of enemies) {
    ctx.fillStyle = '#f07878'; ctx.beginPath(); ctx.arc(enemy.x, enemy.y, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#182238'; ctx.fillRect(enemy.x - 6, enemy.y - 4, 3, 3); ctx.fillRect(enemy.x + 4, enemy.y - 4, 3, 3);
  }
  if (player.invulnerable <= 0 || Math.floor(elapsed * 12) % 2 === 0) {
    ctx.fillStyle = '#7db5ff'; ctx.beginPath(); ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#10233b'; ctx.beginPath(); ctx.arc(player.x + 4, player.y - 3, 2.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#f5f7ff'; ctx.font = 'bold 15px system-ui';
  ctx.fillText('Kristal: ' + collected + '/' + gems.length, 14, 23);
  ctx.fillText('Can: ' + '♥'.repeat(health), 170, 23);
  if (won || lost) {
    ctx.fillStyle = 'rgba(5,10,20,.78)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'center'; ctx.fillStyle = won ? '#70e6af' : '#ff8d8d';
    ctx.font = 'bold 34px system-ui'; ctx.fillText(won ? 'Seviye tamamlandı!' : 'Oyun bitti', canvas.width / 2, 220);
    ctx.font = '15px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText('Tekrar oynamak için Yeniden Başlat düğmesine bas.', canvas.width / 2, 252); ctx.textAlign = 'left';
  }
}

function frame(now) {
  const dt = Math.min(0.04, (now - last) / 1000);
  last = now;
  update(dt); draw();
  requestAnimationFrame(frame);
}
canvas.focus();
requestAnimationFrame(frame);
`;
export const TOPDOWN_ADVENTURE_2D: Record<string,string> = {
  'index.html': "<!doctype html>\n<html lang=\"tr\">\n<head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Paiy Top-down Adventure</title><link rel=\"stylesheet\" href=\"style.css\"></head>\n<body>\n  <header><div><b>KRİSTAL VADİSİ</b><span>Top-down macera prototipi</span></div><button id=\"restart\" type=\"button\">Yeniden başlat</button></header>\n  <canvas id=\"game\" width=\"800\" height=\"480\" tabindex=\"0\" aria-label=\"Kristal Vadisi oyun alanı\"></canvas>\n  <p class=\"instructions\">WASD / yön tuşlarıyla hareket et · 3 kristali topla · slime'lardan kaç · çıkış kapısına ulaş</p>\n  <nav class=\"touch-controls\" aria-label=\"Dokunmatik hareket tuşları\">\n    <button data-key=\"ArrowUp\" aria-label=\"Yukarı\">↑</button>\n    <div><button data-key=\"ArrowLeft\" aria-label=\"Sol\">←</button><button data-key=\"ArrowDown\" aria-label=\"Aşağı\">↓</button><button data-key=\"ArrowRight\" aria-label=\"Sağ\">→</button></div>\n  </nav>\n  <script src=\"game.js\"></script>\n</body></html>\n",
  'style.css': "*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#0b1220;color:#e5edf9;font-family:system-ui,sans-serif}body{display:flex;flex-direction:column;align-items:center;padding:12px}header{width:min(800px,100%);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}header div{display:flex;flex-direction:column;gap:2px}header b{letter-spacing:.14em;color:#f5d76e;font-size:13px}header span,.instructions{font-size:12px;color:#9cacc5}button{border:1px solid #50617b;border-radius:7px;background:#22334d;color:#f2f6ff;padding:8px 12px;font:inherit;cursor:pointer}button:hover{background:#304766}canvas{display:block;width:min(800px,100%);height:auto;aspect-ratio:5/3;border:1px solid #40516a;border-radius:10px;background:#17263c;outline:none;image-rendering:pixelated}.instructions{margin:8px 0 0;text-align:center}.touch-controls{display:none;flex-direction:column;align-items:center;gap:5px;margin:14px auto 0}.touch-controls div{display:flex;gap:5px}.touch-controls button{min-width:48px;min-height:42px;font-size:18px;touch-action:none}@media(max-width:650px){body{padding:8px}.touch-controls{display:flex}header b{font-size:11px}}",
  'game.js': TOPDOWN_GAME_JS,
};
