const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  maxHttpBufferSize: 5e6
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// ══════════════════════════════════════════
//  GAME DATA (mirrors client-side constants)
// ══════════════════════════════════════════
const CHARS = [
  { id: 0, name: 'Coronel Mostarda', icon: '🟡', color: '#e8c020', abbr: 'CM' },
  { id: 1, name: 'Prof. Ameixa',     icon: '🟣', color: '#9060d0', abbr: 'PA' },
  { id: 2, name: 'Sr. Verde',        icon: '🟢', color: '#40b060', abbr: 'SV' },
  { id: 3, name: 'Dra. Orchid',      icon: '🟤', color: '#c08040', abbr: 'DO' },
  { id: 4, name: 'Srta. Escarlate',  icon: '🔴', color: '#e03030', abbr: 'SE' },
  { id: 5, name: 'Sra. Pavão',       icon: '🔵', color: '#3090e0', abbr: 'SP' },
];
const WEAPONS = [
  { name: 'Castiçal', icon: '💡' }, { name: 'Faca', icon: '🔪' },
  { name: 'Cano de Chumbo', icon: '🔧' }, { name: 'Revólver', icon: '🔫' },
  { name: 'Corda', icon: '〰️' }, { name: 'Chave Inglesa', icon: '🔩' },
];
const ROOMS = [
  { name: 'Cozinha', icon: '🍳' }, { name: 'Salão de Baile', icon: '🎭' },
  { name: 'Jardim de Inverno', icon: '🌿' }, { name: 'Bilhar', icon: '🎱' },
  { name: 'Biblioteca', icon: '📚' }, { name: 'Estudo', icon: '✒️' },
  { name: 'Hall de Entrada', icon: '🚪' }, { name: 'Sala de Jantar', icon: '🍷' },
  { name: 'Sala de Estar', icon: '🪑' },
];
const START_POS = [
  {c:8,r:1},{c:16,r:1},{c:1,r:8},{c:24,r:8},{c:1,r:16},{c:24,r:16}
];

// ══════════════════════════════════════════
//  ROOM MANAGEMENT
// ══════════════════════════════════════════
const rooms = new Map(); // roomCode -> RoomState

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function createObjective() {
  const oc = CHARS[Math.floor(Math.random() * CHARS.length)];
  const ow = WEAPONS[Math.floor(Math.random() * WEAPONS.length)];
  const or = ROOMS[Math.floor(Math.random() * ROOMS.length)];
  return { character: oc, weapon: ow, room: or };
}

function dealCards(objective, numPlayers) {
  const allCards = [
    ...CHARS.filter(c => c.id !== objective.character.id).map(c => ({ type: 'suspect', ...c })),
    ...WEAPONS.filter(w => w.name !== objective.weapon.name).map(w => ({ type: 'weapon', ...w })),
    ...ROOMS.filter(r => r.name !== objective.room.name).map(r => ({ type: 'room', ...r })),
  ];
  const shuffled = shuffle(allCards);
  const hands = Array.from({ length: numPlayers }, () => []);
  shuffled.forEach((card, i) => hands[i % numPlayers].push(card));
  return hands;
}

function createRoom(hostSocketId, hostName) {
  let code;
  do { code = generateCode(); } while (rooms.has(code));
  
  const room = {
    code,
    hostSocketId,
    phase: 'lobby',   // lobby | playing | ended
    players: [],      // { socketId, name, characterId, ready }
    gameState: null,
    chatLog: [],
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function getRoomBySocket(socketId) {
  for (const [code, room] of rooms) {
    if (room.players.some(p => p.socketId === socketId)) return { code, room };
  }
  return null;
}

function cleanupOldRooms() {
  const hour = 60 * 60 * 1000;
  for (const [code, room] of rooms) {
    if (Date.now() - room.createdAt > 3 * hour) rooms.delete(code);
  }
}
setInterval(cleanupOldRooms, 30 * 60 * 1000);

// ══════════════════════════════════════════
//  SOCKET.IO EVENTS
// ══════════════════════════════════════════
io.on('connection', (socket) => {
  console.log(`[+] Connected: ${socket.id}`);

  // ── CREATE ROOM ────────────────────────────────────────────────────────
  socket.on('create_room', ({ playerName }, cb) => {
    const room = createRoom(socket.id, playerName);
    room.players.push({ socketId: socket.id, name: playerName, characterId: null, ready: false });
    socket.join(room.code);
    console.log(`[ROOM] Created: ${room.code} by ${playerName}`);
    cb({ success: true, code: room.code, isHost: true });
    io.to(room.code).emit('room_updated', sanitizeRoom(room));
  });

  // ── JOIN ROOM ──────────────────────────────────────────────────────────
  socket.on('join_room', ({ roomCode, playerName }, cb) => {
    const code = roomCode.toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb({ success: false, error: 'Sala não encontrada.' });
    if (room.phase !== 'lobby') return cb({ success: false, error: 'Jogo já iniciado.' });
    if (room.players.length >= 6) return cb({ success: false, error: 'Sala cheia (máx. 6 jogadores).' });
    if (room.players.some(p => p.name === playerName)) return cb({ success: false, error: 'Nome já em uso nesta sala.' });
    
    room.players.push({ socketId: socket.id, name: playerName, characterId: null, ready: false });
    socket.join(code);
    console.log(`[ROOM] ${playerName} joined ${code}`);
    cb({ success: true, code, isHost: false });
    io.to(code).emit('room_updated', sanitizeRoom(room));
    io.to(code).emit('chat_msg', { from: 'Sistema', text: `${playerName} entrou na sala.`, type: 'system' });
  });

  // ── SELECT CHARACTER ───────────────────────────────────────────────────
  socket.on('select_character', ({ characterId }, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb({ success: false, error: 'Sala não encontrada.' });
    const { code, room } = found;
    
    // Check if char is taken
    if (room.players.some(p => p.socketId !== socket.id && p.characterId === characterId)) {
      return cb({ success: false, error: 'Personagem já escolhido.' });
    }
    const player = room.players.find(p => p.socketId === socket.id);
    if (player) player.characterId = characterId;
    cb({ success: true });
    io.to(code).emit('room_updated', sanitizeRoom(room));
  });

  // ── START GAME ─────────────────────────────────────────────────────────
  socket.on('start_game', (_, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb({ success: false, error: 'Sala não encontrada.' });
    const { code, room } = found;
    if (room.hostSocketId !== socket.id) return cb({ success: false, error: 'Apenas o host pode iniciar.' });
    if (room.players.length < 2) return cb({ success: false, error: 'Mínimo 2 jogadores.' });
    if (room.players.some(p => p.characterId === null)) return cb({ success: false, error: 'Todos precisam escolher um personagem.' });
    
    // Initialize game state
    const objective = createObjective();
    const hands = dealCards(objective, room.players.length);
    
    const gamePlayers = room.players.map((p, i) => ({
      socketId: p.socketId,
      name: p.name,
      character: CHARS.find(c => c.id === p.characterId),
      hand: hands[i],
      position: { c: START_POS[i].c, r: START_POS[i].r, room: null },
      eliminated: false,
    }));

    room.phase = 'playing';
    room.gameState = {
      players: gamePlayers,
      currentPlayerIdx: 0,
      objective,   // kept server-side only
      phase: 'roll',
      stepsLeft: 0,
      eliminated: [],
      turn: 0,
    };

    console.log(`[GAME] Started in room ${code} with ${room.players.length} players`);
    
    // Send each player their own hand privately
    gamePlayers.forEach(p => {
      const playerSocket = io.sockets.sockets.get(p.socketId);
      if (playerSocket) {
        playerSocket.emit('game_started', {
          myHand: p.hand,
          mySocketId: p.socketId,
          players: gamePlayers.map(gp => ({
            socketId: gp.socketId,
            name: gp.name,
            character: gp.character,
            position: gp.position,
            eliminated: gp.eliminated,
            handSize: gp.hand.length,
          })),
          currentPlayerIdx: 0,
          phase: 'roll',
          stepsLeft: 0,
        });
      }
    });
    // Also broadcast a general 'game_starting' to the room socket channel
    // This helps clients that might have missed their individual emit
    setTimeout(() => {
      io.to(code).emit('game_starting_confirm', {
        playerSocketIds: gamePlayers.map(p => p.socketId),
      });
    }, 500);

    cb({ success: true });
  });

  // ── ROLL DICE ──────────────────────────────────────────────────────────
  socket.on('roll_dice', (_, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb?.({ success: false });
    const { code, room } = found;
    const gs = room.gameState;
    if (!gs) return cb?.({ success: false });
    
    const curPlayer = gs.players[gs.currentPlayerIdx];
    if (curPlayer.socketId !== socket.id) return cb?.({ success: false, error: 'Não é sua vez.' });
    if (gs.phase !== 'roll') return cb?.({ success: false, error: 'Não é hora de rolar.' });
    
    const d1 = Math.ceil(Math.random() * 6);
    const d2 = Math.ceil(Math.random() * 6);
    gs.stepsLeft = d1 + d2;
    gs.phase = 'move';
    
    io.to(code).emit('dice_rolled', { d1, d2, total: d1 + d2, playerIdx: gs.currentPlayerIdx });
    cb?.({ success: true, d1, d2 });
  });

  // ── MOVE TO ROOM ───────────────────────────────────────────────────────
  socket.on('move_to_room', ({ roomId, cost }, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb?.({ success: false });
    const { code, room } = found;
    const gs = room.gameState;
    if (!gs) return cb?.({ success: false });
    
    const curPlayer = gs.players[gs.currentPlayerIdx];
    if (curPlayer.socketId !== socket.id) return cb?.({ success: false, error: 'Não é sua vez.' });
    if (gs.phase !== 'move') return cb?.({ success: false, error: 'Role os dados primeiro.' });
    if (cost > gs.stepsLeft) return cb?.({ success: false, error: 'Passos insuficientes.' });
    
    gs.stepsLeft = Math.max(0, gs.stepsLeft - cost);
    curPlayer.position.room = roomId;
    gs.phase = 'action';
    
    io.to(code).emit('player_moved', {
      playerIdx: gs.currentPlayerIdx,
      roomId,
      stepsLeft: gs.stepsLeft,
      positions: gs.players.map(p => p.position),
    });
    cb?.({ success: true });
  });

  // ── MAKE SUGGESTION ────────────────────────────────────────────────────
  socket.on('make_suggestion', ({ suspectId, weaponName }, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb?.({ success: false });
    const { code, room } = found;
    const gs = room.gameState;
    if (!gs) return cb?.({ success: false });
    
    const curPlayer = gs.players[gs.currentPlayerIdx];
    if (curPlayer.socketId !== socket.id) return cb?.({ success: false, error: 'Não é sua vez.' });
    if (curPlayer.position.room === null) return cb?.({ success: false, error: 'Precisa estar em uma sala.' });
    
    const roomId = curPlayer.position.room;
    const BROOMS_NAMES = ['Cozinha','Salão de Baile','Jardim de Inverno','Bilhar','Biblioteca','Estudo','Hall de Entrada','Sala de Jantar','Sala de Estar'];
    const roomName = BROOMS_NAMES[roomId];
    
    // Do NOT move the suspected player's token — this caused teleport bugs.
    // Only track it conceptually; the token stays where the player actually moved.
    
    // Broadcast suggestion to all (no position changes — tokens don't teleport)
    io.to(code).emit('suggestion_made', {
      playerIdx: gs.currentPlayerIdx,
      suspectId,
      weaponName,
      roomName,
      roomId,
    });
    
    // Find who can refute (next player clockwise)
    let refuterIdx = -1;
    let refutingCard = null;
    for (let i = 1; i <= gs.players.length; i++) {
      const idx = (gs.currentPlayerIdx + i) % gs.players.length;
      if (gs.players[idx].eliminated) continue;
      const hand = gs.players[idx].hand;
      const match = hand.filter(card =>
        (card.type === 'suspect' && card.id === suspectId) ||
        (card.type === 'weapon' && card.name === weaponName) ||
        (card.type === 'room' && card.name === roomName)
      );
      if (match.length > 0) {
        refuterIdx = idx;
        // Don't pick yet — ask the refuter to choose which card to show
        break;
      }
    }
    
    if (refuterIdx === -1) {
      // No one can refute
      io.to(code).emit('no_refutation', { playerIdx: gs.currentPlayerIdx });
      gs.phase = 'action';
      cb?.({ success: true, refuterIdx: -1 });
    } else {
      // Ask the refuter to choose a card
      const refuter = gs.players[refuterIdx];
      const matchingCards = refuter.hand.filter(card =>
        (card.type === 'suspect' && card.id === suspectId) ||
        (card.type === 'weapon' && card.name === weaponName) ||
        (card.type === 'room' && card.name === roomName)
      );
      gs.phase = 'waiting_refutation';
      gs.pendingRefutation = {
        askerIdx: gs.currentPlayerIdx,
        refuterIdx,
        matchingCards,
        suspectId,
        weaponName,
        roomName,
      };
      
      // Tell the refuter privately which cards they can show
      const refuterSocket = io.sockets.sockets.get(refuter.socketId);
      if (refuterSocket) {
        refuterSocket.emit('must_refute', {
          askerName: curPlayer.name,
          matchingCards,
          suspectId,
          weaponName,
          roomName,
        });
      }
      
      // Tell others someone must refute (without revealing who yet to clients)
      io.to(code).emit('waiting_for_refutation', {
        refuterName: refuter.name,
        refuterIdx,
      });
      
      cb?.({ success: true, refuterIdx });
    }
  });

  // ── SHOW REFUTATION CARD ───────────────────────────────────────────────
  socket.on('show_card', ({ card }, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb?.({ success: false });
    const { code, room } = found;
    const gs = room.gameState;
    if (!gs || gs.phase !== 'waiting_refutation') return cb?.({ success: false });
    
    const pr = gs.pendingRefutation;
    const refuter = gs.players[pr.refuterIdx];
    if (refuter.socketId !== socket.id) return cb?.({ success: false, error: 'Não é você que refuta.' });
    
    const asker = gs.players[pr.askerIdx];
    
    // Send card privately only to the asker
    const askerSocket = io.sockets.sockets.get(asker.socketId);
    if (askerSocket) {
      askerSocket.emit('card_revealed', {
        card,
        revealerName: refuter.name,
        revealerCharacter: refuter.character,
        askerName: asker.name,
        isAsker: true,
      });
    }
    
    // Tell everyone else just who refuted (not which card)
    // Include suggestInfo so clients can mark '?' in notebook
    socket.to(code).emit('refutation_done', {
      refuterName: refuter.name,
      refuterIdx: pr.refuterIdx,
      askerName: asker.name,
      suggestInfo: {
        suspectId: pr.suspectId,
        weaponName: pr.weaponName,
        roomName: pr.roomName,
      },
      // Card NOT sent to non-askers
    });
    
    // Refuter does NOT get card_revealed — they showed the card, 
    // they just get a simple ack that it was shown
    const refuterSocket = io.sockets.sockets.get(refuter.socketId);
    if (refuterSocket) {
      refuterSocket.emit('card_shown_ack', {
        askerName: asker.name,
        cardName: card.name,
      });
    }
    
    gs.phase = 'action';
    gs.pendingRefutation = null;
    cb?.({ success: true });
  });

  // ── MAKE ACCUSATION ────────────────────────────────────────────────────
  socket.on('make_accusation', ({ suspectId, weaponName, roomName }, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb?.({ success: false });
    const { code, room } = found;
    const gs = room.gameState;
    if (!gs) return cb?.({ success: false });
    
    const curPlayer = gs.players[gs.currentPlayerIdx];
    if (curPlayer.socketId !== socket.id) return cb?.({ success: false, error: 'Não é sua vez.' });
    
    const obj = gs.objective;
    const correct = obj.character.id === suspectId &&
                    obj.weapon.name === weaponName &&
                    obj.room.name === roomName;
    
    if (correct) {
      room.phase = 'ended';
      io.to(code).emit('game_won', {
        winnerName: curPlayer.name,
        winnerCharacter: curPlayer.character,
        objective: gs.objective,
        playerIdx: gs.currentPlayerIdx,
      });
    } else {
      // Eliminate player
      curPlayer.eliminated = true;
      gs.eliminated.push(gs.currentPlayerIdx);
      
      io.to(code).emit('accusation_wrong', {
        playerName: curPlayer.name,
        playerIdx: gs.currentPlayerIdx,
        objective: gs.objective,   // reveal truth on wrong accusation
      });
      
      // Check if all eliminated
      const alive = gs.players.filter(p => !p.eliminated);
      if (alive.length === 0) {
        room.phase = 'ended';
        io.to(code).emit('game_over', { objective: gs.objective });
      }
    }
    cb?.({ success: true, correct });
  });

  // ── END TURN ───────────────────────────────────────────────────────────
  socket.on('end_turn', (_, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb?.({ success: false });
    const { code, room } = found;
    const gs = room.gameState;
    if (!gs) return cb?.({ success: false });
    
    const curPlayer = gs.players[gs.currentPlayerIdx];
    if (curPlayer.socketId !== socket.id) return cb?.({ success: false, error: 'Não é sua vez.' });
    
    // Advance to next non-eliminated player
    let next = (gs.currentPlayerIdx + 1) % gs.players.length;
    let loops = 0;
    while (gs.players[next].eliminated && loops < gs.players.length) {
      next = (next + 1) % gs.players.length;
      loops++;
    }
    gs.currentPlayerIdx = next;
    gs.phase = 'roll';
    gs.stepsLeft = 0;
    gs.turn++;
    
    io.to(code).emit('turn_changed', {
      currentPlayerIdx: next,
      currentPlayerName: gs.players[next].name,
      currentPlayerCharacter: gs.players[next].character,
      turn: gs.turn,
    });
    cb?.({ success: true });
  });

  // ── CHAT ───────────────────────────────────────────────────────────────
  socket.on('chat_msg', ({ text }) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return;
    const { code, room } = found;
    const player = room.players.find(p => p.socketId === socket.id);
    if (!player) return;
    const msg = { from: player.name, text: text.slice(0, 200), type: 'player', ts: Date.now() };
    room.chatLog.push(msg);
    if (room.chatLog.length > 100) room.chatLog.shift();
    io.to(code).emit('chat_msg', msg);
  });

  // ── DISCONNECT ─────────────────────────────────────────────────────────
  // ── REQUEST GAME STATE (fallback for missed game_started) ────────────────
  socket.on('request_game_state', (_, cb) => {
    const found = getRoomBySocket(socket.id);
    if (!found) return cb?.({ success: false });
    const { room } = found;
    if (!room.gameState) return cb?.({ success: false });
    const gs = room.gameState;
    const player = gs.players.find(p => p.socketId === socket.id);
    if (!player) return cb?.({ success: false });
    cb?.({
      success: true,
      gameState: {
        myHand: player.hand,
        mySocketId: socket.id,
        players: gs.players.map(gp => ({
          socketId: gp.socketId,
          name: gp.name,
          character: gp.character,
          position: gp.position,
          eliminated: gp.eliminated,
          handSize: gp.hand.length,
        })),
        currentPlayerIdx: gs.currentPlayerIdx,
        phase: gs.phase,
        stepsLeft: gs.stepsLeft,
      }
    });
  });

  socket.on('disconnect', () => {
    console.log(`[-] Disconnected: ${socket.id}`);
    const found = getRoomBySocket(socket.id);
    if (!found) return;
    const { code, room } = found;
    const player = room.players.find(p => p.socketId === socket.id);
    if (!player) return;
    
    io.to(code).emit('player_disconnected', { name: player.name });
    io.to(code).emit('chat_msg', { from: 'Sistema', text: `${player.name} saiu da sala.`, type: 'system' });
    
    // Remove player
    room.players = room.players.filter(p => p.socketId !== socket.id);
    
    // If host left and room not empty, assign new host
    if (room.hostSocketId === socket.id && room.players.length > 0) {
      room.hostSocketId = room.players[0].socketId;
      io.to(code).emit('new_host', { name: room.players[0].name });
    }
    
    // If room empty, delete it
    if (room.players.length === 0) {
      rooms.delete(code);
      console.log(`[ROOM] Deleted empty room ${code}`);
      return;
    }
    
    if (room.phase === 'lobby') {
      io.to(code).emit('room_updated', sanitizeRoom(room));
    }
  });
});

// ── HELPERS ────────────────────────────────────────────────────────────────
function sanitizeRoom(room) {
  return {
    code: room.code,
    phase: room.phase,
    hostSocketId: room.hostSocketId,
    players: room.players.map(p => ({
      socketId: p.socketId,
      name: p.name,
      characterId: p.characterId,
      ready: p.ready,
    })),
  };
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🕯  Detetive server running on port ${PORT}`);
});
