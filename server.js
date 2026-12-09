const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");
const path = require("path");

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server: server });
app.use(express.static(path.join(__dirname)));

const THEMES = ["Animal","Ville","Pays","Métier","Fruit ou légume","Sport","Objet","Prénom","Marque","Film ou série","Musique","Plat","Fleur ou arbre","Vêtement","Insecte","Couleur","Capital","Monument","Boisson"];
const LETTERS = "ABCDEFGHJKLMNPRSTVWZ".split("");
const ROUND_TIME = 60;
const rand = arr => arr[Math.floor(Math.random() * arr.length)];

let rooms = {};
let nextRoomId = 1;

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }

function roomSummary(r) { return { id: r.id, count: r.players.size, started: r.phase !== "lobby" }; }

function broadcastRooms() {
  const list = Object.values(rooms).map(roomSummary);
  const msg = JSON.stringify({ type: "rooms", rooms: list });
  wss.clients.forEach(ws => { if (ws.wantRooms && ws.readyState === 1) ws.send(msg); });
}

function broadcastRoom(r, obj) { r.players.forEach(ws => send(ws, obj)); }

function playersList(r) {
  const arr = [];
  r.players.forEach(ws => arr.push({ pseudo: ws.pseudo, score: ws.score || 0 }));
  return arr;
}

function startRound(r) {
  r.phase = "countdown";
  r.roundNumber = (r.roundNumber || 0) + 1;
  broadcastRooms();
  broadcastRoom(r, { type: "countdown", n: 3, round: r.roundNumber });
  r.hostTimer = setTimeout(() => {
    if (!rooms[r.id]) return;
    r.letter = rand(LETTERS);
    r.phase = "letter";
    broadcastRoom(r, { type: "letter", letter: r.letter, round: r.roundNumber });
    r.hostTimer = setTimeout(() => {
      if (!rooms[r.id]) return;
      r.theme = rand(THEMES);
      r.phase = "answer";
      r.endsAt = Date.now() + ROUND_TIME * 1000;
      broadcastRoom(r, { type: "theme", theme: r.theme, letter: r.letter, endsAt: r.endsAt, round: r.roundNumber, players: playersList(r) });
      r.hostTimer = setTimeout(() => {
        if (!rooms[r.id]) return;
        r.phase = "timeout";
        broadcastRoom(r, { type: "roundTimeout", letter: r.letter, theme: r.theme, round: r.roundNumber });
        setTimeout(() => { if (rooms[r.id] && r.players.size >= 2) startRound(r); }, 2500);
      }, ROUND_TIME * 1000);
    }, 3000);
  }, 3000);
}

function handleBuzz(r, ws) {
  if (r.phase !== "answer") return;
  clearTimeout(r.hostTimer);
  r.phase = "won";
  ws.score = (ws.score || 0) + 1;
  broadcastRoom(r, { type: "roundWon", winner: ws.pseudo, letter: r.letter, theme: r.theme, round: r.roundNumber, players: playersList(r) });
  setTimeout(() => { if (rooms[r.id] && r.players.size >= 2) startRound(r); }, 3000);
}

function joinRoom(ws, id) {
  const r = rooms[id];
  if (!r) { send(ws, { type: "error", msg: "Salon introuvable" }); return; }
  leaveRoom(ws);
  ws.roomId = id;
  ws.score = 0;
  ws.wantRooms = false;
  r.players.add(ws);
  broadcastRoom(r, { type: "lobby", roomId: id, players: playersList(r) });
  broadcastRooms();
  if (r.players.size >= 2 && r.phase === "lobby") {
    clearTimeout(r.hostTimer);
    r.hostTimer = setTimeout(() => { if (rooms[id] && r.players.size >= 2) startRound(r); }, 1500);
  }
}

function leaveRoom(ws) {
  const id = ws.roomId;
  if (!id) return;
  const r = rooms[id];
  ws.roomId = null;
  if (!r) return;
  r.players.delete(ws);
  if (r.players.size === 0) {
    clearTimeout(r.hostTimer);
    delete rooms[id];
  } else if (r.players.size < 2 && r.phase !== "lobby") {
    clearTimeout(r.hostTimer);
    r.phase = "lobby";
    broadcastRoom(r, { type: "lobby", roomId: id, players: playersList(r) });
  } else if (r.phase === "lobby") {
    broadcastRoom(r, { type: "lobby", roomId: id, players: playersList(r) });
  }
  broadcastRooms();
}

wss.on("connection", (ws) => {
  ws.score = 0;
  ws.wantRooms = false;
  ws.roomId = null;
  ws.pseudo = "Joueur";

  ws.on("message", (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch (e) { return; }
    switch (msg.type) {
      case "listRooms":
        ws.wantRooms = true;
        send(ws, { type: "rooms", rooms: Object.values(rooms).map(roomSummary) });
        break;
      case "setPseudo":
        ws.pseudo = String(msg.pseudo || "").slice(0, 20).trim() || "Joueur";
        send(ws, { type: "pseudoOk", pseudo: ws.pseudo });
        break;
      case "createRoom": {
        const id = "salon-" + (nextRoomId++);
        rooms[id] = { id, phase: "lobby", players: new Set(), hostTimer: null, roundNumber: 0, letter: "", theme: "", endsAt: 0 };
        joinRoom(ws, id);
        break;
      }
      case "joinRoom":
        joinRoom(ws, String(msg.roomId || ""));
        break;
      case "buzz": {
        const r = rooms[ws.roomId];
        if (r) handleBuzz(r, ws);
        break;
      }
      case "leaveRoom":
        leaveRoom(ws);
        break;
    }
  });

  ws.on("close", () => { leaveRoom(ws); ws.wantRooms = false; broadcastRooms(); });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("BacauPeril en ligne sur le port " + PORT));
