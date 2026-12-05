/* Demo client — plain JS, no framework, no build step.
   Yahan sirf 3 kaam: history lao, naya message bhejo, realtime suno. */

const log = document.getElementById('log');
const form = document.getElementById('form');
const nameInput = document.getElementById('name');
const textInput = document.getElementById('text');
const sendBtn = document.getElementById('send');
const statusEl = document.getElementById('status');

const me = localStorage.getItem('demo-name') || '';
nameInput.value = me;

/* DOM banao — textContent use karo, innerHTML nahi.
   Warna koi `<img src=x onerror=...>` bhej ke tumhara page hack kar lega (XSS). */
function addMessage(msg) {
  const row = document.createElement('div');
  row.className = 'msg';

  const who = document.createElement('span');
  who.className = 'who';
  who.textContent = msg.name;

  const at = document.createElement('span');
  at.className = 'at';
  at.textContent = new Date(msg.createdAt).toLocaleTimeString();

  const body = document.createElement('p');
  body.textContent = msg.text;

  row.append(who, at, body);
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
  return row;
}

async function loadHistory() {
  const res = await fetch('/api/messages');
  const data = await res.json();
  log.textContent = '';
  data.messages.forEach(addMessage);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = nameInput.value.trim() || 'guest';
  const text = textInput.value.trim();
  if (!text) return;

  localStorage.setItem('demo-name', name);
  sendBtn.disabled = true;
  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, text }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      statusEl.textContent = err.error || `Server error ${res.status}`;
      return;
    }
    textInput.value = '';
    textInput.focus();
  } catch {
    statusEl.textContent = 'Server se connect nahi ho paya.';
  } finally {
    sendBtn.disabled = false;
  }
});

/* SSE: ek hi connection, server jab bhi kuch bole event milta hai. */
function connect() {
  const events = new EventSource('/api/events');

  events.addEventListener('ready', () => {
    statusEl.textContent = '';
  });
  events.addEventListener('message:new', (event) => {
    const data = JSON.parse(event.data);
    addMessage(data.message);
  });
  events.onerror = () => {
    statusEl.textContent = 'Reconnect ho raha hai…';
    /* EventSource khud retry karta hai; hum bas user ko dikhate hain. */
  };
}

loadHistory().catch(() => {
  statusEl.textContent = 'History load nahi hui.';
});
connect();
