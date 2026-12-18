/* BacauPeril - serveur jeu du baccalaureat (mecanisme identique a NuitNoire : WebSocket pur, salons par code) */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

/* Code invite requis pour acceder au jeu (variable d'env BP_ACCESS_CODE, 'B-6667' par defaut ; chaine vide = acces libre) */
const ACCESS_CODE = (process.env.BP_ACCESS_CODE !== undefined ? process.env.BP_ACCESS_CODE : 'B-6667').trim();

/* ---------- Logo BAC : reconstitution depuis les morceaux base64 logo_parts/ ---------- */
let LOGO_PNG = null;
try {
  const dir = path.join(__dirname, 'logo_parts');
  const parts = fs.readdirSync(dir).filter(f => f.endsWith('.txt')).sort();
  const b64 = parts.map(f => fs.readFileSync(path.join(dir, f), 'utf8').trim()).join('');
  LOGO_PNG = Buffer.from(b64, 'base64');
  console.log('Logo BAC reconstitue : ' + LOGO_PNG.length + ' octets (' + parts.length + ' morceaux)');
} catch (e) {
  console.log('logo_parts indisponible, logo absent : ' + e.message);
}

const THEMES = ["Animal","Ville","Pays","Métier","Fruit ou légume","Sport","Objet","Prénom","Marque","Film ou série","Musique","Plat","Fleur ou arbre","Vêtement","Insecte","Couleur","Capital","Monument","Boisson"];
const LETTERS = "ABCDEFGHJKLMNPRSTVWZ".split("");
const ROUND_TIME = 20;
const rand = a => a[Math.floor(Math.random()*a.length)];

/* ---------- Salons (identique NuitNoire) ---------- */
const rooms = new Map();

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({length:4}, () => chars[Math.floor(Math.random()*chars.length)]).join(''); }
  while (rooms.has(c));
  return c;
}

function newRoom() {
  const room = {
    code: makeCode(),
    players: new Map(),
    phase: 'LOBBY',
    round: 0, letter: '', theme: '',
    timer: null,
    endsAt: 0,
    time: 15,
  };
  rooms.set(room.code, room);
  return room;
}

function publicPlayers(room) {
  return [...room.players.values()].map(p => ({ name: p.name, score: p.score, host: p.host }));
}

function broadcast(room, msg) {
  for (const p of room.players.values()) {
    if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
  }
}

function startRound(room) {
  room.phase = 'JEU';
  room.round++;
  broadcast(room, { type: 'DECOMPTE', n: 3, round: room.round });
  room.timer = setTimeout(() => {
    room.letter = rand(LETTERS);
    broadcast(room, { type: 'LETTRE', letter: room.letter, round: room.round });
    room.timer = setTimeout(() => {
      room.theme = rand(THEMES);
      room.endsAt = Date.now() + room.time * 1000;
      broadcast(room, { type: 'THEME', theme: room.theme, letter: room.letter, endsAt: room.endsAt, round: room.round, players: publicPlayers(room) });
      room.timer = setTimeout(() => {
        broadcast(room, { type: 'TEMPS_ECOULE', letter: room.letter, theme: room.theme, round: room.round });
        if (room.round % 10 === 0) { room.phase = 'MANCHE_FIN'; broadcast(room, { type: 'MANCHE_FIN', round: room.round }); return; }
        setTimeout(() => { if (rooms.get(room.code) && room.players.size >= 2) startRound(room); }, 1500);
      }, room.time * 1000);
    }, 2000);
  }, 3000);
}

function tryStart(room) {
  if (room.players.size >= 2 && room.phase === 'LOBBY') {
    if (room.timer) clearTimeout(room.timer);
    room.timer = setTimeout(() => { if (rooms.get(room.code) && room.players.size >= 2) startRound(room); }, 800);
    broadcast(room, { type: 'LOG', text: '2 joueurs atteints : la partie commence !' });
  }
}

function handleBuzz(room, player, word) {
  if (room.phase !== 'JEU' || !room.endsAt || Date.now() > room.endsAt) return;
  const w = String(word || '').trim();
  if (!w || w.toUpperCase().indexOf(room.letter) !== 0) {
    player.ws.send(JSON.stringify({ type: 'ERREUR', text: 'Le mot doit commencer par ' + room.letter + ' !' }));
    return;
  }
  if (room.timer) clearTimeout(room.timer);
  room.phase = 'VALIDATION';
  room.pending = { player: player, word: w.slice(0, 40), votes: new Map(), endsAt: Date.now() + 8000 };
  broadcast(room, { type: 'VALIDATION', word: w.slice(0, 40), winner: player.name, letter: room.letter, theme: room.theme, round: room.round, endsAt: room.pending.endsAt });
  room.timer = setTimeout(() => resolveVote(room), 8000);
}

/* Validation de la reponse par les autres joueurs : majorite de rejets refuse le point, sinon il est attribue */
function resolveVote(room) {
  const p = room.pending;
  if (!p) return;
  room.pending = null;
  if (room.timer) { clearTimeout(room.timer); room.timer = null; }
  let rejects = 0;
  for (const v of p.votes.values()) if (!v) rejects++;
  const rejete = rejects > p.votes.size / 2;
  if (rejete) {
    broadcast(room, { type: 'VOTE_REJET', word: p.word, letter: room.letter, theme: room.theme, round: room.round, players: publicPlayers(room) });
  } else {
    p.player.score = (p.player.score || 0) + 1;
    broadcast(room, { type: 'MANCHE_GAGNEE', winner: p.player.name, word: p.word, letter: room.letter, theme: room.theme, round: room.round, players: publicPlayers(room) });
  }
  if (room.round % 10 === 0) { room.phase = 'MANCHE_FIN'; broadcast(room, { type: 'MANCHE_FIN', round: room.round }); return; }
  setTimeout(() => { if (rooms.get(room.code) && room.players.size >= 2) startRound(room); }, 2000);
}

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  /* Logo et icones PWA servis depuis la memoire */
  if (LOGO_PNG && (url === '/logo.png' || url === '/apple-touch-icon.png' || url === '/favicon.ico')) {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
    res.end(LOGO_PNG);
    return;
  }
  let file = url === '/' ? '/index.html' : url;
  const p = path.join(__dirname, file);
  if (!p.startsWith(__dirname) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('404'); return;
  }
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' }[path.extname(p)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache, must-revalidate' });
  fs.createReadStream(p).pipe(res);
});

const wss = new WebSocketServer({ server });
let nextId = 1;

wss.on('connection', (ws) => {
  let player = null, room = null;

  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    switch (m.type) {
      case 'ACCESS': {
        if (!ACCESS_CODE || String(m.code || '').trim().toUpperCase() === ACCESS_CODE.toUpperCase()) {
          ws.__access = true;
          ws.send(JSON.stringify({ type: 'ACCESS_OK' }));
        } else {
          ws.send(JSON.stringify({ type: 'ERREUR', text: 'Code invité invalide.' }));
        }
        break;
      }
      case 'LIST_SALONS': {
        if (ACCESS_CODE && !ws.__access) { ws.send(JSON.stringify({ type: 'ERREUR', text: 'Code invité requis.' })); return; }
        ws.send(JSON.stringify({ type: 'SALONS', salons: [...rooms.values()].filter(r => r.phase === 'LOBBY').map(r => ({ code: r.code, count: r.players.size })) }));
        break;
      }
      case 'CREATE': {
        if (ACCESS_CODE && !ws.__access) { ws.send(JSON.stringify({ type: 'ERREUR', text: 'Code invité requis.' })); return; }
        room = newRoom();
        player = { id: nextId++, name: (m.name || 'Joueur').slice(0, 20), ws, score: 0, host: true };
        room.players.set(player.id, player);
        ws.__player = player; ws.__room = room;
        ws.send(JSON.stringify({ type: 'BIENVENUE', code: room.code, you: player.name, host: true }));
        broadcast(room, { type: 'LOBBY', players: publicPlayers(room), code: room.code });
        break;
      }
      case 'JOIN': {
        if (ACCESS_CODE && !ws.__access) { ws.send(JSON.stringify({ type: 'ERREUR', text: 'Code invité requis.' })); return; }
        const r = rooms.get(String(m.code || '').toUpperCase());
        const nm = (m.name || 'Joueur').slice(0, 20);
        const prev = r ? [...r.players.values()].find(p => p.name === nm) : null;
        if (!r || (r.phase !== 'LOBBY' && !prev)) { ws.send(JSON.stringify({ type: 'ERREUR', text: 'Salon introuvable ou partie en cours.' })); return; }
        if (prev) {
          try { if (prev.ws && prev.ws !== ws && prev.ws.terminate) prev.ws.terminate(); } catch(e) {}
          prev.ws = ws; player = prev; room = r; ws.__player = prev; ws.__room = r;
          ws.send(JSON.stringify({ type: 'BIENVENUE', code: r.code, you: prev.name, host: prev.host }));
          if (r.phase === 'JEU' && r.endsAt > Date.now()) {
            ws.send(JSON.stringify({ type: 'THEME', theme: r.theme, letter: r.letter, endsAt: r.endsAt, round: r.round, players: publicPlayers(r) }));
          } else if (r.phase === 'VALIDATION' && r.pending) {
            ws.send(JSON.stringify({ type: 'VALIDATION', word: r.pending.word, winner: r.pending.player.name, letter: r.letter, theme: r.theme, round: r.round, endsAt: r.pending.endsAt }));
          } else {
            broadcast(r, { type: 'LOBBY', players: publicPlayers(r), code: r.code });
            tryStart(r);
          }
          break;
        }
        const existing = [...r.players.values()].find(p => p.name === nm && p.ws.readyState === 1);
        if (existing) { ws.send(JSON.stringify({ type: 'ERREUR', text: 'Pseudo déjà pris.' })); return; }
        room = r;
        player = { id: nextId++, name: nm, ws, score: 0, host: false };
        r.players.set(player.id, player);
        ws.__player = player; ws.__room = r;
        ws.send(JSON.stringify({ type: 'BIENVENUE', code: r.code, you: player.name, host: false }));
        broadcast(r, { type: 'LOBBY', players: publicPlayers(r), code: r.code });
        tryStart(r);
        break;
      }
      case 'SET_TIME': {
        if (ACCESS_CODE && !ws.__access) return;
        if (!room) return;
        const t = [5, 10, 15].includes(m.t) ? m.t : 15;
        room.time = t;
        broadcast(room, { type: 'LOG', text: 'Durée des manches : ' + t + ' s' });
        break;
      }
      case 'CONTINUE': {
        if (!room) return;
        if (room.phase === 'MANCHE_FIN' && room.players.size >= 2) startRound(room);
        break;
      }
      case 'BUZZ': {
        if (!room || !player) return;
        handleBuzz(room, player, m.word);
        break;
      }
      case 'VOTE': {
        if (!room || !player || room.phase !== 'VALIDATION' || !room.pending) return;
        if (player.name === room.pending.player.name) return;
        room.pending.votes.set(player.name, !!m.accept);
        if (room.pending.votes.size >= room.players.size - 1) resolveVote(room);
        break;
      }
      case 'QUITTER': {
        if (room && player) {
          room.players.delete(player.id);
          if (room.players.size === 0) { if (room.timer) clearTimeout(room.timer); rooms.delete(room.code); }
          else {
            broadcast(room, { type: 'LOBBY', players: publicPlayers(room), code: room.code });
            if (room.players.size < 2 && room.phase !== 'LOBBY') {
              if (room.timer) clearTimeout(room.timer);
              room.phase = 'LOBBY';
              broadcast(room, { type: 'LOG', text: 'Plus assez de joueurs : retour au lobby.' });
            }
          }
        }
        player = null; room = null; ws.__player = null; ws.__room = null;
        break;
      }
    }
  });

  ws.on('close', () => {
    if (room && player) {
      player.ws = { readyState: 3, send(){} };
      if (room.phase === 'LOBBY') {
        room.players.delete(player.id);
        if (room.players.size === 0) { if (room.timer) clearTimeout(room.timer); rooms.delete(room.code); }
        else broadcast(room, { type: 'LOBBY', players: publicPlayers(room), code: room.code });
      } else {
        broadcast(room, { type: 'LOG', text: player.name + ' s\u2019est déconnecté.' });
      }
    }
  });
});

server.listen(PORT, () => console.log('BacauPeril démarré sur le port ' + PORT));
