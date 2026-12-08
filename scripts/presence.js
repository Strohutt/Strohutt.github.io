const DISCORD_ID = '402858450926829568';
const OFFLINE = { discord_status: 'offline', activities: [] };

export function describe(presence) {
  const status = presence.discord_status;
  if (status === 'offline') return { mood: 'offline', line: 'Gone for a beer.' };
  if (status === 'dnd') return { mood: 'dnd', line: 'Not now.' };
  if (status === 'idle') return { mood: 'idle', line: 'Out for a smoke.' };

  const game = (presence.activities || []).find(a => a.type === 0);
  if (game) return { mood: 'playing', line: `Playing ${game.name}.` };

  const track = presence.listening_to_spotify && presence.spotify;
  if (track) return { mood: 'listening', line: `♪ ${track.song}, ${track.artist.split(';')[0]}` };

  return { mood: 'online', line: 'Around.' };
}

export function watchPresence(onChange) {
  fetch(`https://api.lanyard.rest/v1/users/${DISCORD_ID}`)
    .then(r => r.json())
    .then(body => onChange(describe(body.success ? body.data : OFFLINE)))
    .catch(() => onChange(describe(OFFLINE)));

  let heartbeat;
  const connect = () => {
    const socket = new WebSocket('wss://api.lanyard.rest/socket');
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.op === 1) {
        heartbeat = setInterval(() => socket.send(JSON.stringify({ op: 3 })), message.d.heartbeat_interval);
        socket.send(JSON.stringify({ op: 2, d: { subscribe_to_id: DISCORD_ID } }));
      } else if (message.op === 0) {
        onChange(describe(message.d));
      }
    });
    socket.addEventListener('close', () => {
      clearInterval(heartbeat);
      setTimeout(connect, 5000);
    });
  };
  connect();
}
