import { io, Socket } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_API_URL?.replace(/\/api$/, '') || 'http://localhost:4000';

let socket: Socket | null = null;
let socketVenue: string | null = null;

/** Connects once and joins the venue's room — every station, Packing & Pass,
 * and the Customer Display all react to the same events (FS Section 5/6).
 * Switching venue (Admin) opens a fresh connection in the new venue's room only,
 * so another venue's updates never reach this screen. */
export function connectSocket(venueId: string): Socket {
  // Reuse the one connection, also while it is still connecting (otherwise a second
  // caller opens a duplicate connection and every event arrives twice).
  if (socket && socketVenue === venueId && (socket.connected || socket.active)) return socket;
  if (socket) { socket.disconnect(); socket = null; }

  socketVenue = venueId;
  const s = io(SOCKET_URL, { transports: ['websocket'] });
  s.on('connect', () => { s.emit('join-venue', venueId); });
  socket = s;
  return s;
}

export function getSocket(): Socket | null {
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
  socketVenue = null;
}
