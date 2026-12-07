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
