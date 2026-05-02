/* ═══════════════════════════════════════════════════════
   Dr. Farhan Ullah AI Assistant — Frontend Logic
   ═══════════════════════════════════════════════════════ */

'use strict';

// ── Config ──────────────────────────────────────────────
const API_BASE  = window.location.origin;
const WS_URL    = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`;
let SESSION_ID  = 'session_' + Date.now();

// ── State ────────────────────────────────────────────────
let ws              = null;
let wsReady         = false;
let voiceEnabled    = false;
let mediaStream     = null;
let mediaType       = null; // 'camera' | 'screen'
let captureDataUrl  = null;
let isTyping        = false;
let fileHistory     = [];

// Extension map for download
const EXT_MAP = {
  python: 'py', py: 'py',
  javascript: 'js', js: 'js',
  html: 'html',
  css: 'css',
  java: 'java',
  bash: 'sh', shell: 'sh', sh: 'sh',
  sql: 'sql',
  json: 'json',
  yaml: 'yml', yml: 'yml',
  typescript: 'ts', ts: 'ts',
  cpp: 'cpp', 'c++': 'cpp',
  c: 'c',
  go: 'go',
  rust: 'rs',
};

const LANG_ICONS = {
  py: '🐍', js: '⚡', html: '🌐', css: '🎨',
  java: '☕', sh: '🖥️', sql: '🗃️', json: '{}',
  ts: '🔷', cpp: '⚙️', go: '🐹', rs: '🦀',
};

// ── DOM Refs ─────────────────────────────────────────────
const $ = id => document.getElementById(id);
const chatArea       = $('chatArea');
const chatInput      = $('chatInput');
const sendBtn        = $('sendBtn');
const sidebarEl      = $('sidebar');
const sidebarToggle  = $('sidebarToggle');
const mobileMenuBtn  = $('mobileMenuBtn');
const newChatBtn     = $('newChatBtn');
const voiceToggle    = $('voiceToggle');
const cameraToggle   = $('cameraToggle');
const screenToggle   = $('screenToggle');
const clearBtn       = $('clearBtn');
const captureBtn     = $('captureBtn');
const visionStrip    = $('visionStrip');
const videoPreview   = $('videoPreview');
const stopVision     = $('stopVision');
const visionLabel    = $('visionLabel');
const attachRow      = $('attachRow');
const attachThumb    = $('attachThumb');
const removeAttach   = $('removeAttach');
const fileHistoryEl  = $('fileHistory');
const statusDot      = document.querySelector('.status-dot');
const statusText     = document.querySelector('.status-text');
const voiceState     = $('voiceState');
const toastEl        = $('toast');
const welcomeScreen  = $('welcomeScreen');

// ── WebSocket ─────────────────────────────────────────────
function initWS() {
  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    wsReady = true;
    setStatus('online', 'Online');
  };

  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.type === 'chunk') {
      appendStreamChunk(msg.content);
    } else if (msg.type === 'done') {
      finalizeStream();
    } else if (msg.type === 'error') {
      removeThinking();
      addMessage('ai', `⚠️ Error: ${msg.content}`);
    }
  };

  ws.onclose = () => {
    wsReady = false;
    setStatus('', 'Reconnecting…');
    setTimeout(initWS, 3000);
  };

  ws.onerror = () => ws.close();
}

// ── Status ───────────────────────────────────────────────
function setStatus(cls, text) {
  statusDot.className = 'status-dot' + (cls ? ` ${cls}` : '');
  statusText.textContent = text;
}

// Fallback health check
async function checkHealth() {
  try {
    const r = await fetch(`${API_BASE}/api/health`);
    if (r.ok) setStatus('online', 'Online');
    else setStatus('error', 'Server error');
  } catch {
    setStatus('error', 'Offline');
  }
}

// ── Send Message ──────────────────────────────────────────
async function sendMessage() {
  const text = chatInput.value.trim();
  if (!text && !captureDataUrl) return;
  if (isTyping) return;

  const userText = text || '[Image analysis request]';
  chatInput.value = '';
  autoResize();
  isTyping = true;
  sendBtn.disabled = true;
  hideWelcome();

  addMessage('user', userText, captureDataUrl);

  // Clear capture
  const imgData = captureDataUrl;
  captureDataUrl = null;
  attachRow.style.display = 'none';
  attachThumb.src = '';

  // Show thinking
  addThinking();

  if (imgData) {
    // Use REST endpoint for vision
    try {
      const payload = {
        message: userText,
        session_id: SESSION_ID,
        image_data: imgData ? {
          media_type: 'image/jpeg',
          data: imgData.split(',')[1]
        } : null
      };
      const r = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await r.json();
      removeThinking();
      if (data.error) {
        addMessage('ai', `⚠️ ${data.error}`);
      } else {
        addMessage('ai', data.response);
        speakText(data.response);
      }
    } catch (err) {
      removeThinking();
      addMessage('ai', `⚠️ Network error: ${err.message}`);
    }
    isTyping = false;
    sendBtn.disabled = false;
  } else if (wsReady) {
    // Stream via WS
    initStreamBubble();
    ws.send(JSON.stringify({ message: userText, session_id: SESSION_ID }));
  } else {
    // Fallback REST
    try {
      const r = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userText, session_id: SESSION_ID })
      });
      const data = await r.json();
      removeThinking();
      if (data.error) {
        addMessage('ai', `⚠️ ${data.error}`);
      } else {
        addMessage('ai', data.response);
        speakText(data.response);
      }
    } catch (err) {
      removeThinking();
      addMessage('ai', `⚠️ Network error: ${err.message}`);
    }
    isTyping = false;
    sendBtn.disabled = false;
  }
}

// ── Stream Handling ───────────────────────────────────────
let streamBubble = null;
let streamRawText = '';

function initStreamBubble() {
  removeThinking();
  streamRawText = '';
  const wrap = createMessageWrap('ai');
  const body = wrap.querySelector('.bubble-body');
  body.innerHTML = '<span class="stream-cursor">▍</span>';
  streamBubble = body;
  chatArea.appendChild(wrap);
  scrollToBottom();
}

function appendStreamChunk(chunk) {
  if (!streamBubble) return;
  streamRawText += chunk;
  streamBubble.innerHTML = renderMarkdown(streamRawText) + '<span class="stream-cursor">▍</span>';
  scrollToBottom();
}

function finalizeStream() {
  if (streamBubble) {
    streamBubble.innerHTML = renderMarkdown(streamRawText);
    attachCodeActions(streamBubble);
    speakText(streamRawText);
    streamBubble = null;
    streamRawText = '';
  }
  isTyping = false;
  sendBtn.disabled = false;
  scrollToBottom();
}

// ── Message Rendering ─────────────────────────────────────
function createMessageWrap(role) {
  const isAi = role === 'ai';
  const wrap = document.createElement('div');
  wrap.className = 'message';
  wrap.innerHTML = `
    <div class="message-inner">
      <div class="avatar ${role}">${isAi ? 'AI' : 'U'}</div>
      <div class="bubble">
        <div class="bubble-header">
          <span class="bubble-name">${isAi ? 'Dr. Farhan AI' : 'You'}</span>
          <span class="bubble-time">${new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</span>
        </div>
        <div class="bubble-body"></div>
      </div>
    </div>`;
  return wrap;
}

function addMessage(role, text, imageDataUrl = null) {
  const wrap = createMessageWrap(role);
  const body = wrap.querySelector('.bubble-body');

  if (imageDataUrl && role === 'user') {
    body.innerHTML = `<img src="${imageDataUrl}" style="max-width:200px;border-radius:8px;margin-bottom:8px;display:block;">`;
    if (text !== '[Image analysis request]') {
      body.innerHTML += `<p>${escapeHtml(text)}</p>`;
    }
  } else {
    body.innerHTML = renderMarkdown(text);
  }

  if (role === 'ai') attachCodeActions(body);
  chatArea.appendChild(wrap);
  scrollToBottom();
}

function addThinking() {
  const wrap = createMessageWrap('ai');
  wrap.id = 'thinkingMsg';
  wrap.querySelector('.bubble-body').innerHTML = `
    <div class="thinking-indicator">
      <div class="thinking-dot"></div>
      <div class="thinking-dot"></div>
      <div class="thinking-dot"></div>
    </div>`;
  chatArea.appendChild(wrap);
  scrollToBottom();
}

function removeThinking() {
  const t = $('thinkingMsg');
  if (t) t.remove();
}

// ── Markdown / Code Renderer ──────────────────────────────
function renderMarkdown(text) {
  // Escape HTML in non-code regions
  let result = '';
  const codeRe = /```(\w*)\n?([\s\S]*?)```/g;
  let last = 0;
  let m;

  while ((m = codeRe.exec(text)) !== null) {
    // Text before code
    const before = text.slice(last, m.index);
    result += formatText(before);

    const lang = m[1].toLowerCase() || 'text';
    const code = m[2];
    const ext = EXT_MAP[lang] || 'txt';
    const icon = LANG_ICONS[ext] || '📄';

    // Extract filename from first comment line
    let filename = `code.${ext}`;
    const firstLine = code.split('\n')[0];
    const fnMatch = firstLine.match(/(?:#|\/\/|--|rem)\s*filename:\s*(.+)/i);
    if (fnMatch) filename = fnMatch[1].trim();

    result += `
      <div class="code-block-wrapper" data-lang="${lang}" data-code="${encodeURIComponent(code)}" data-filename="${filename}" data-ext="${ext}">
        <div class="code-block-header">
          <span class="code-lang">${icon} ${lang.toUpperCase()} — ${filename}</span>
          <div class="code-actions">
            <button class="code-btn copy-btn">Copy</button>
            <button class="code-btn download-btn">⬇ .${ext}</button>
          </div>
        </div>
        <pre><code>${escapeHtml(code.trim())}</code></pre>
      </div>`;

    // Track in file history
    scheduleHistoryItem(filename, ext, code);
    last = codeRe.lastIndex;
  }

  result += formatText(text.slice(last));
  return result;
}

function formatText(txt) {
  // Bold, italic, inline code, paragraphs
  return txt
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .split(/\n{2,}/)
    .map(p => p.trim() ? `<p>${p.replace(/\n/g, '<br>')}</p>` : '')
    .join('');
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Code Actions ──────────────────────────────────────────
function attachCodeActions(container) {
  container.querySelectorAll('.code-block-wrapper').forEach(block => {
    block.querySelector('.copy-btn')?.addEventListener('click', () => {
      const code = decodeURIComponent(block.dataset.code);
      navigator.clipboard.writeText(code).then(() => showToast('Code copied! ✓'));
    });
    block.querySelector('.download-btn')?.addEventListener('click', () => {
      downloadCode(
        decodeURIComponent(block.dataset.code),
        block.dataset.filename,
        block.dataset.ext
      );
    });
  });
}

function downloadCode(code, filename, ext) {
  const mimeMap = {
    py: 'text/x-python', js: 'text/javascript', html: 'text/html',
    css: 'text/css', java: 'text/x-java-source', sh: 'application/x-sh',
    json: 'application/json', sql: 'text/x-sql',
  };
  const mime = mimeMap[ext] || 'text/plain';
  const blob = new Blob([code], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Downloaded ${filename} ✓`);
}

// ── File History ──────────────────────────────────────────
const historyAdded = new Set();

function scheduleHistoryItem(filename, ext, code) {
  if (historyAdded.has(filename)) return;
  historyAdded.add(filename);
  fileHistory.push({ filename, ext, code });

  const empty = fileHistoryEl.querySelector('.history-empty');
  if (empty) empty.remove();

  const li = document.createElement('li');
  li.className = 'history-item';
  li.innerHTML = `
    <span class="fi-icon">${LANG_ICONS[ext] || '📄'}</span>
    <span class="fi-name">${filename}</span>`;
  li.addEventListener('click', () => downloadCode(code, filename, ext));
  fileHistoryEl.appendChild(li);
}

// ── Voice Output ──────────────────────────────────────────
function speakText(text) {
  if (!voiceEnabled || !window.speechSynthesis) return;

  // Strip markdown for speech
  const clean = text
    .replace(/```[\s\S]*?```/g, 'Code block.')
    .replace(/`[^`]+`/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();

  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(clean.slice(0, 500));
  utt.rate = 1.05;
  utt.pitch = 1;

  // Pick a natural voice
  const voices = window.speechSynthesis.getVoices();
  const pref = voices.find(v => /en-US|en-GB/i.test(v.lang) && /google|neural|natural|enhanced/i.test(v.name))
    || voices.find(v => /en/i.test(v.lang));
  if (pref) utt.voice = pref;

  window.speechSynthesis.speak(utt);
}

voiceToggle.addEventListener('click', () => {
  voiceEnabled = !voiceEnabled;
  voiceToggle.classList.toggle('active', voiceEnabled);
  voiceState.textContent = voiceEnabled ? 'ON' : 'OFF';
  showToast(`Voice ${voiceEnabled ? 'enabled' : 'disabled'}`);
  if (!voiceEnabled) window.speechSynthesis?.cancel();
});

// ── Camera / Screen ───────────────────────────────────────
async function startMedia(type) {
  try {
    if (mediaStream) stopMedia();

    if (type === 'camera') {
      mediaStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      visionLabel.textContent = 'Camera Active';
    } else {
      mediaStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      visionLabel.textContent = 'Screen Share Active';
    }

    mediaType = type;
    videoPreview.srcObject = mediaStream;
    visionStrip.style.display = 'flex';

    cameraToggle.classList.toggle('active', type === 'camera');
    screenToggle.classList.toggle('active', type === 'screen');

    // Stop if user ends stream from browser UI
    mediaStream.getVideoTracks()[0].onended = stopMedia;

    showToast(`${type === 'camera' ? 'Camera' : 'Screen share'} started`);
  } catch (err) {
    showToast(`Could not access ${type}: ${err.message}`);
  }
}

function stopMedia() {
  if (mediaStream) {
    mediaStream.getTracks().forEach(t => t.stop());
    mediaStream = null;
  }
  videoPreview.srcObject = null;
  visionStrip.style.display = 'none';
  cameraToggle.classList.remove('active');
  screenToggle.classList.remove('active');
  mediaType = null;
}

cameraToggle.addEventListener('click', () => {
  if (mediaType === 'camera') stopMedia();
  else startMedia('camera');
});

screenToggle.addEventListener('click', () => {
  if (mediaType === 'screen') stopMedia();
  else startMedia('screen');
});

stopVision.addEventListener('click', stopMedia);

// ── Capture Frame ─────────────────────────────────────────
captureBtn.addEventListener('click', () => {
  if (!mediaStream) {
    showToast('Start camera or screen share first');
    return;
  }
  const canvas = document.createElement('canvas');
  const video = videoPreview;
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  canvas.getContext('2d').drawImage(video, 0, 0);
  captureDataUrl = canvas.toDataURL('image/jpeg', 0.85);
  attachThumb.src = captureDataUrl;
  attachRow.style.display = 'block';
  showToast('Frame captured — send with your question');
});

removeAttach.addEventListener('click', () => {
  captureDataUrl = null;
  attachRow.style.display = 'none';
  attachThumb.src = '';
});

// ── Clear Chat ────────────────────────────────────────────
clearBtn.addEventListener('click', async () => {
  chatArea.innerHTML = '';
  welcomeScreen.style.display = 'flex';
  chatArea.appendChild(welcomeScreen);
  fileHistory = [];
  historyAdded.clear();
  fileHistoryEl.innerHTML = '<li class="history-empty">No files generated yet</li>';
  SESSION_ID = 'session_' + Date.now();
  try {
    await fetch(`${API_BASE}/api/clear`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: SESSION_ID })
    });
  } catch {}
  showToast('Session cleared');
});

// ── New Chat ──────────────────────────────────────────────
newChatBtn.addEventListener('click', () => clearBtn.click());

// ── Sidebar ───────────────────────────────────────────────
sidebarToggle.addEventListener('click', () => {
  sidebarEl.classList.toggle('collapsed');
  sidebarToggle.textContent = sidebarEl.classList.contains('collapsed') ? '▶' : '◀';
});

mobileMenuBtn.addEventListener('click', () => {
  sidebarEl.classList.toggle('mobile-open');
});

// ── Input handlers ────────────────────────────────────────
chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

chatInput.addEventListener('input', autoResize);

function autoResize() {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 160) + 'px';
}

sendBtn.addEventListener('click', sendMessage);

// ── Quick Prompts ─────────────────────────────────────────
window.sendQuickPrompt = text => {
  chatInput.value = text;
  sendMessage();
};

// ── Helpers ───────────────────────────────────────────────
function scrollToBottom() {
  chatArea.scrollTop = chatArea.scrollHeight;
}

function hideWelcome() {
  if (welcomeScreen && welcomeScreen.parentNode) {
    welcomeScreen.style.display = 'none';
  }
}

let toastTimer;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2500);
}

// ── Init ──────────────────────────────────────────────────
(function init() {
  checkHealth();
  initWS();
  chatInput.focus();

  // Load voices for speech
  if (window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
  }
})();
