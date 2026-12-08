// server/socketHandler.js
import { Server as SocketIOServer } from 'socket.io';
import http from 'http';

export function attachSocketIO(app) {
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: { origin: process.env.CORS_ORIGIN || 'http://localhost:5173', credentials: true },
  });

  io.on('connection', (socket) => {
    console.log('Socket connected:', socket.id);
    // Join user‑specific rooms for notifications
    socket.on('joinRoom', (room) => {
      socket.join(room);
    });
    socket.on('message', (data) => {
      // Broadcast to other participants in the room
      const { room, message } = data;
      io.to(room).emit('message', { sender: socket.id, message });
    });
    socket.on('disconnect', () => {
      console.log('Socket disconnected:', socket.id);
    });
  });

  return server;
}
