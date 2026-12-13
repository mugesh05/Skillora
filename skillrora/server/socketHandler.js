// server/socketHandler.js
import { Server as SocketIOServer } from 'socket.io';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { db } from './db.js';

export function attachSocketIO(app) {
  const server = http.createServer(app);
  const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const io = new SocketIOServer(server, {
    cors: { origin: allowedOrigins, credentials: true },
  });

  io.use((socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) {
      return next(new Error('Authentication required'));
    }
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const user = db.prepare('SELECT id, role, name FROM users WHERE id = ?').get(payload.id);
      if (!user) return next(new Error('User not found'));
      socket.user = user;
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const uid = socket.user.id;
    socket.join(`user:${uid}`);

    socket.on('joinRoom', (room, acknowledge) => {
      let joined = false;
      // Only allow joining user's own room or conversations they participate in
      if (typeof room === 'string' && room === `user:${uid}`) {
        socket.join(room);
        joined = true;
      }
      const match = typeof room === 'string' && room.match(/^conversation:(\d+)$/);
      if (!joined && match) {
        const convId = Number(match[1]);
        const conv = db
          .prepare('SELECT id FROM conversations WHERE id = ? AND (user1_id = ? OR user2_id = ?)')
          .get(convId, uid, uid);
        if (conv || socket.user.role === 'admin') {
          socket.join(room);
          joined = true;
        }
      }
      if (typeof acknowledge === 'function') acknowledge({ ok: joined });
    });

    socket.on('message', (data) => {
      if (!data || typeof data.room !== 'string' || typeof data.message !== 'string') return;
      if (!socket.rooms.has(data.room)) return;
      io.to(data.room).emit('message', {
        senderId: uid,
        senderName: socket.user.name,
        message: data.message.slice(0, 2000),
        timestamp: new Date().toISOString(),
      });
    });

    socket.on('disconnect', () => {});
  });

  return server;
}
