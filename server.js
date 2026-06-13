const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// ── In-memory store ──────────────────────────────────────────────
const rooms = new Map(); // roomCode → { clips: [], connectedUsers: Set }

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no confusing chars (0/O, 1/I)
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function getRoomData(code) {
  if (!rooms.has(code)) return null;
  const room = rooms.get(code);
  return {
    code,
    clips: room.clips,
    userCount: room.connectedUsers.size
  };
}

// ── Get local network IP ─────────────────────────────────────────
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

// ── Socket.IO ────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`✦ Connected: ${socket.id}`);
  let currentRoom = null;

  // Create a new room
  socket.on('create-room', (callback) => {
    let code = generateRoomCode();
    while (rooms.has(code)) {
      code = generateRoomCode();
    }

    rooms.set(code, {
      clips: [],
      connectedUsers: new Set([socket.id]),
      createdAt: Date.now()
    });

    currentRoom = code;
    socket.join(code);

    console.log(`✦ Room created: ${code} by ${socket.id}`);
    callback({ success: true, room: getRoomData(code) });
    io.to(code).emit('user-count', rooms.get(code).connectedUsers.size);
  });

  // Join existing room
  socket.on('join-room', (code, callback) => {
    const upperCode = code.toUpperCase().trim();

    if (!rooms.has(upperCode)) {
      callback({ success: false, error: 'الغرفة مش موجودة. تأكد من الكود.' });
      return;
    }

    const room = rooms.get(upperCode);
    room.connectedUsers.add(socket.id);
    currentRoom = upperCode;
    socket.join(upperCode);

    console.log(`✦ ${socket.id} joined room: ${upperCode}`);
    callback({ success: true, room: getRoomData(upperCode) });
    io.to(upperCode).emit('user-count', room.connectedUsers.size);
  });

  // New clipboard item
  socket.on('new-clip', (data, callback) => {
    if (!currentRoom || !rooms.has(currentRoom)) {
      callback?.({ success: false, error: 'مش متصل بغرفة.' });
      return;
    }

    const room = rooms.get(currentRoom);
    const clip = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      content: data.content.slice(0, 10000), // max 10k chars
      type: data.type || 'text',
      timestamp: Date.now(),
      device: data.device || 'Unknown'
    };

    room.clips.unshift(clip);
    if (room.clips.length > 50) room.clips.pop(); // keep last 50

    io.to(currentRoom).emit('clip-added', clip);
    callback?.({ success: true, clip });
    console.log(`✦ New clip in ${currentRoom}: "${clip.content.slice(0, 40)}..."`);
  });

  // Delete clip
  socket.on('delete-clip', (clipId) => {
    if (!currentRoom || !rooms.has(currentRoom)) return;

    const room = rooms.get(currentRoom);
    const idx = room.clips.findIndex(c => c.id === clipId);
    if (idx !== -1) {
      room.clips.splice(idx, 1);
      io.to(currentRoom).emit('clip-deleted', clipId);
      console.log(`✦ Clip deleted: ${clipId} from ${currentRoom}`);
    }
  });

  // Clear all clips
  socket.on('clear-all', () => {
    if (!currentRoom || !rooms.has(currentRoom)) return;

    const room = rooms.get(currentRoom);
    room.clips = [];
    io.to(currentRoom).emit('clips-cleared');
    console.log(`✦ All clips cleared in ${currentRoom}`);
  });

  // Disconnect
  socket.on('disconnect', () => {
    console.log(`✦ Disconnected: ${socket.id}`);
    if (currentRoom && rooms.has(currentRoom)) {
      const room = rooms.get(currentRoom);
      room.connectedUsers.delete(socket.id);
      io.to(currentRoom).emit('user-count', room.connectedUsers.size);

      // Clean up empty rooms after 1 hour
      if (room.connectedUsers.size === 0) {
        setTimeout(() => {
          if (rooms.has(currentRoom) && rooms.get(currentRoom).connectedUsers.size === 0) {
            rooms.delete(currentRoom);
            console.log(`✦ Room cleaned up: ${currentRoom}`);
          }
        }, 60 * 60 * 1000);
      }
    }
  });
});

// ── Start tunnel (local dev only) ────────────────────────────────
async function startTunnel(port) {
  try {
    const localtunnel = require('localtunnel');
    const tunnel = await localtunnel({ port });
    console.log(`  ║   🌍 Public:  ${tunnel.url}`);
    console.log(`  ╚══════════════════════════════════════════════════╝\n`);
    tunnel.on('close', () => setTimeout(() => startTunnel(port), 3000));
    tunnel.on('error', () => setTimeout(() => startTunnel(port), 5000));
  } catch {
    console.log(`  ╚══════════════════════════════════════════════════╝\n`);
  }
}

// ── Start server ─────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const localIP = getLocalIP();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ╔══════════════════════════════════════════════════╗`);
  console.log(`  ║   ✦ ClipBord Server Running                      ║`);
  console.log(`  ║   💻 Local:   http://localhost:${PORT}               ║`);
  console.log(`  ║   📱 Network: http://${localIP}:${PORT}      ║`);

  // Only start tunnel in local dev mode
  if (!process.env.RENDER && !process.env.RAILWAY_ENVIRONMENT) {
    startTunnel(PORT);
  } else {
    console.log(`  ╚══════════════════════════════════════════════════╝\n`);
  }
});
