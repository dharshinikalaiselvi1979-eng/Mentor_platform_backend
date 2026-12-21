import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CLIENT_URL = 'http://localhost:3000', PORT = 4000 } = process.env;
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const app = express();
app.use(cors({ origin: CLIENT_URL }));
const server = createServer(app);
const io = new Server(server, { cors: { origin: CLIENT_URL } });
const live = new Map(); // session id -> { code, language, timer }

async function getUser(token) {
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  if (!data.user) return null;
  return (await db.from('profiles').select('*').eq('id', data.user.id).single()).data;
}
async function findSession(id, uid) {
  const { data: s } = await db.from('sessions').select('*').eq('id', id).maybeSingle();
  return s && s.status !== 'ended' && [s.mentor_id, s.student_id].includes(uid) ? s : null;
}
function close(id) {
  clearTimeout(live.get(id)?.timer);
  const d = live.get(id);
  if (d) db.from('sessions').update({ code: d.code, language: d.language }).eq('id', id).then();
  live.delete(id);
  io.to(id).emit('ended');
  io.in(id).disconnectSockets();
}

app.use(async (req, res, next) => {
  req.user = await getUser(req.headers.authorization?.split(' ')[1]);
  req.user ? next() : res.status(401).json({ error: 'Please log in again' });
});
app.get('/api/me', (req, res) => res.json(req.user));
app.get('/api/sessions', async (req, res) => {
  const { id } = req.user;
  const { data } = await db.from('sessions').select('id,status,created_at')
    .or(`mentor_id.eq.${id},student_id.eq.${id}`).neq('status', 'ended').order('created_at', { ascending: false });
  res.json(data ?? []);
});
app.post('/api/sessions', async (req, res) => {
  if (req.user.role !== 'mentor') return res.status(403).json({ error: 'Only mentors can create sessions' });
  const { data, error } = await db.from('sessions').insert({ mentor_id: req.user.id }).select().single();
  error ? res.status(500).json({ error: error.message }) : res.json(data);
});
app.post('/api/sessions/:id/join', async (req, res) => {
  const { id } = req.params;
  if (await findSession(id, req.user.id)) return res.json({ ok: true });
  if (req.user.role === 'student') {
    const { data } = await db.from('sessions').update({ student_id: req.user.id, status: 'active' })
      .eq('id', id).is('student_id', null).neq('status', 'ended').select();
    if (data?.length) return res.json({ ok: true });
  }
  res.status(403).json({ error: 'This session is full, ended or not yours' });
});
app.post('/api/sessions/:id/end', async (req, res) => {
  const { data } = await db.from('sessions').update({ status: 'ended', ended_at: new Date() })
    .eq('id', req.params.id).eq('mentor_id', req.user.id).select();
  if (!data?.length) return res.status(403).json({ error: 'Only the mentor can end this session' });
  close(req.params.id);
  res.json({ ok: true });
});

io.use(async (socket, next) => {
  socket.data.user = await getUser(socket.handshake.auth.token);
  socket.data.user ? next() : next(new Error('unauthorized'));
});
io.on('connection', (socket) => {
  const { user } = socket.data;
  let room;
  const inRoom = () => socket.rooms.has(room);
  socket.on('join', async (id, ack) => {
    const s = await findSession(id, user.id);
    if (!s) return ack({ error: 'Session not available' });
    for (const other of await io.in(id).fetchSockets())
      if (other.data.user.id === user.id && other.id !== socket.id) other.disconnect(true);
    room = id;
    socket.join(id);
    if (!live.has(id)) live.set(id, { code: s.code, language: s.language });
    const { data: messages } = await db.from('messages').select('*').eq('session_id', id).order('id');
    const { code, language } = live.get(id);
    ack({ code, language, messages: messages ?? [] });
    socket.to(id).emit('peer-joined');
    socket.to(id).emit('system', `${user.name} joined`);
  });
  socket.on('code', ({ code, language }) => {
    const id = room, d = live.get(id);
    if (!inRoom() || !d || typeof code !== 'string') return;
    Object.assign(d, { code, language });
    socket.to(id).emit('code', { code, language });
    clearTimeout(d.timer);
    d.timer = setTimeout(() => db.from('sessions').update({ code, language }).eq('id', id).then(), 1000);
  });
  socket.on('chat', async (text) => {
    if (!inRoom() || typeof text !== 'string' || !text.trim()) return;
    const { data } = await db.from('messages').insert({ session_id: room, sender_id: user.id, body: text.slice(0, 2000) }).select().single();
    if (data) io.to(room).emit('chat', data);
  });
  socket.on('signal', (msg) => inRoom() && socket.to(room).emit('signal', msg));
  socket.on('disconnecting', () => {
    if (!inRoom()) return;
    socket.to(room).emit('peer-left');
    socket.to(room).emit('system', `${user.name} left`);
  });
});

setInterval(async () => {
  const cutoff = new Date(Date.now() - 3 * 3600e3).toISOString();
  const { data } = await db.from('sessions').update({ status: 'ended', ended_at: new Date() })
    .neq('status', 'ended').lt('created_at', cutoff).select('id');
  data?.forEach((s) => close(s.id));
}, 60e3);

server.listen(PORT, () => console.log(`API on ${PORT}`));
