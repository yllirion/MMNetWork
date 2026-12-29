import { randomId } from './net.js';

const roomLink = id => './?room=' + encodeURIComponent(id);
document.getElementById('newRoom').href = roomLink(randomId(10));
document.getElementById('libraryRoom').href = roomLink(randomId(10)) + '&teams=library';
const list = document.getElementById('rooms');
const status = document.getElementById('status');
const dates = new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short' });

function display(rooms) {
  const rows = rooms.map(room => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = roomLink(room.id);
    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = 'Комната ' + room.id;
    const details = document.createElement('span');
    const turn = room.winner === null ? 'ходит И' + room.player : room.winner ? 'победа И' + room.winner : 'ничья';
    details.textContent = (room.teamSelection ? 'Выбор команд' : room.round === 0 ? 'Расстановка' : 'Раунд ' + room.round) + ' · ' + turn;
    info.append(title, details);
    a.append(info);
    if (room.savedAt) {
      const time = document.createElement('time');
      time.dateTime = new Date(room.savedAt).toISOString();
      time.textContent = dates.format(room.savedAt);
      a.append(time);
    }
    li.append(a);
    return li;
  });
  list.replaceChildren(...rows);
  status.textContent = rows.length ? '' : 'Сохранённых комнат пока нет.';
}

function rememberedSeats() {
  const seats = [];
  try {
    for (const key of Object.keys(localStorage)) {
      const match = /^mm\.seat\.([A-Za-z0-9_-]{1,40})\.[12]$/.exec(key);
      const token = match && localStorage.getItem(key);
      if (token) seats.push({ id: match[1], token });
    }
  } catch { /* Browser storage may be disabled. */ }
  return seats;
}

if (globalThis.io) {
  const socket = globalThis.io();
  socket.on('connect', () => {
    socket.timeout(8000).emit('listRooms', rememberedSeats(), (err, result) => {
      if (err || !result?.ok) status.textContent = 'Не удалось загрузить комнаты. Обнови страницу.';
      else display(result.rooms);
    });
  });
  socket.on('disconnect', () => { status.textContent = 'Восстанавливаем соединение…'; });
  socket.on('connect_error', () => { status.textContent = 'Подключаемся к серверу…'; });
} else status.textContent = 'Сервер недоступен. Обнови страницу.';
