/* ═══════════════════════════════════════════════════════════
   ClipBord — Client Application Logic
   ═══════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  // ── DOM Elements ─────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const landingScreen = $('#landing-screen');
  const roomScreen = $('#room-screen');

  // Landing
  const btnCreate = $('#btn-create');
  const inputRoomCode = $('#input-room-code');
  const btnJoin = $('#btn-join');
  const joinError = $('#join-error');

  // Room
  const btnLeave = $('#btn-leave');
  const roomCodeText = $('#room-code-text');
  const roomCodeBtn = $('#room-code-btn');
  const userCount = $('#user-count');
  const clipTextarea = $('#clip-textarea');
  const btnSend = $('#btn-send-clip');
  const btnPaste = $('#btn-paste-clipboard');
  const btnClearAll = $('#btn-clear-all');
  const clipsList = $('#clips-list');
  const emptyState = $('#empty-state');
  const toastContainer = $('#toast-container');

  // ── State ────────────────────────────────────────────────
  let socket = null;
  let currentRoomCode = null;
  let clipboardWatcherInterval = null;
  let lastClipboardContent = '';
  let isWatching = false;

  // ── Detect Device ────────────────────────────────────────
  function getDeviceName() {
    const ua = navigator.userAgent;
    if (/iPad/.test(ua)) return '📱 iPad';
    if (/iPhone/.test(ua)) return '📱 iPhone';
    if (/Android/.test(ua)) return '🤖 Android';
    if (/Macintosh/.test(ua)) return '💻 Mac';
    if (/Windows/.test(ua)) return '🖥️ Windows';
    if (/Linux/.test(ua)) return '🐧 Linux';
    return '🌐 Browser';
  }

  // ── Particles Background ─────────────────────────────────
  function createParticles() {
    const container = $('#particles');
    const colors = ['#8b5cf6', '#06b6d4', '#a78bfa', '#22d3ee'];

    for (let i = 0; i < 30; i++) {
      const particle = document.createElement('div');
      particle.className = 'particle';
      const size = Math.random() * 3 + 1;
      const color = colors[Math.floor(Math.random() * colors.length)];
      
      particle.style.cssText = `
        width: ${size}px;
        height: ${size}px;
        background: ${color};
        left: ${Math.random() * 100}%;
        animation-duration: ${Math.random() * 20 + 15}s;
        animation-delay: ${Math.random() * 10}s;
        box-shadow: 0 0 ${size * 3}px ${color};
      `;
      
      container.appendChild(particle);
    }
  }

  // ── Toast Notifications ──────────────────────────────────
  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-out');
      toast.addEventListener('animationend', () => toast.remove());
    }, 2500);
  }

  // ── Screen Navigation ────────────────────────────────────
  function showScreen(screen) {
    $$('.screen').forEach(s => s.classList.remove('active'));
    screen.classList.add('active');
  }

  // ── Socket Connection ────────────────────────────────────
  function connectSocket() {
    socket = io({
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
      console.log('✦ Connected to server');
    });

    socket.on('disconnect', () => {
      console.log('✦ Disconnected from server');
      showToast('انقطع الاتصال... جاري إعادة المحاولة', 'error');
    });

    socket.on('reconnect', () => {
      showToast('تم إعادة الاتصال ✓', 'success');
      // Rejoin room if we were in one
      if (currentRoomCode) {
        socket.emit('join-room', currentRoomCode, (res) => {
          if (res.success) {
            renderAllClips(res.room.clips);
          }
        });
      }
    });

    // Real-time events
    socket.on('clip-added', (clip) => {
      addClipToUI(clip, true);
      updateEmptyState();
    });

    socket.on('clip-deleted', (clipId) => {
      removeClipFromUI(clipId);
      updateEmptyState();
    });

    socket.on('clips-cleared', () => {
      clipsList.innerHTML = '';
      updateEmptyState();
      showToast('تم مسح كل العناصر', 'info');
    });

    socket.on('user-count', (count) => {
      userCount.textContent = count;
    });
  }

  // ── Room Actions ─────────────────────────────────────────
  function createRoom() {
    btnCreate.classList.add('loading');
    
    socket.emit('create-room', (res) => {
      btnCreate.classList.remove('loading');
      
      if (res.success) {
        currentRoomCode = res.room.code;
        enterRoom(res.room);
        showToast('تم إنشاء الغرفة بنجاح ✓', 'success');
      }
    });
  }

  function joinRoom() {
    const code = inputRoomCode.value.trim().toUpperCase();
    if (code.length < 4) {
      joinError.textContent = 'الكود لازم يكون 6 حروف على الأقل';
      return;
    }

    btnJoin.classList.add('loading');
    joinError.textContent = '';

    socket.emit('join-room', code, (res) => {
      btnJoin.classList.remove('loading');

      if (res.success) {
        currentRoomCode = res.room.code;
        enterRoom(res.room);
        showToast('تم الانضمام للغرفة ✓', 'success');
      } else {
        joinError.textContent = res.error;
        inputRoomCode.focus();
      }
    });
  }

  function enterRoom(room) {
    roomCodeText.textContent = room.code;
    userCount.textContent = room.userCount;
    renderAllClips(room.clips);
    showScreen(roomScreen);
    clipTextarea.focus();
  }

  function leaveRoom() {
    currentRoomCode = null;
    clipsList.innerHTML = '';
    clipTextarea.value = '';
    inputRoomCode.value = '';
    joinError.textContent = '';
    showScreen(landingScreen);
    
    // Reconnect to get a fresh socket
    socket.disconnect();
    socket.connect();
  }

  // ── Clip Rendering ───────────────────────────────────────
  function renderAllClips(clips) {
    clipsList.innerHTML = '';
    clips.forEach(clip => addClipToUI(clip, false));
    updateEmptyState();
  }

  function detectContentType(content) {
    // URL detection
    const urlPattern = /^https?:\/\/[^\s]+$/;
    if (urlPattern.test(content.trim())) return 'url';

    // Code detection (simple heuristic)
    const codeIndicators = ['{', '}', '=>', 'function', 'const ', 'let ', 'var ', 'import ', 'class ', '<div', '</'];
    const lines = content.split('\n');
    if (lines.length > 2 && codeIndicators.some(ind => content.includes(ind))) return 'code';

    return 'text';
  }

  function formatTimestamp(ts) {
    const date = new Date(ts);
    const now = new Date();
    const diffMs = now - date;
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);

    if (diffSec < 10) return 'الآن';
    if (diffSec < 60) return `منذ ${diffSec} ثانية`;
    if (diffMin < 60) return `منذ ${diffMin} دقيقة`;
    if (diffHour < 24) return `منذ ${diffHour} ساعة`;

    return date.toLocaleDateString('ar-EG', { 
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' 
    });
  }

  function addClipToUI(clip, isNew) {
    const type = detectContentType(clip.content);
    const el = document.createElement('div');
    el.className = `clip-item${isNew ? ' new-pulse' : ''}`;
    el.dataset.clipId = clip.id;

    let contentClass = 'clip-content';
    let displayContent = clip.content;

    if (type === 'url') {
      contentClass += ' is-url';
      displayContent = clip.content;
    } else if (type === 'code') {
      contentClass += ' is-code';
    }

    el.innerHTML = `
      <div class="${contentClass}">${escapeHtml(displayContent)}</div>
      <div class="clip-footer">
        <div class="clip-meta">
          <span class="clip-device">${clip.device || getDeviceName()}</span>
          <span class="clip-time" data-ts="${clip.timestamp}">${formatTimestamp(clip.timestamp)}</span>
        </div>
        <div class="clip-actions">
          <button class="clip-btn btn-copy-clip" title="نسخ">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
          </button>
          <button class="clip-btn btn-delete-clip" title="حذف">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>
          </button>
        </div>
      </div>
    `;

    // Copy action
    el.querySelector('.btn-copy-clip').addEventListener('click', () => {
      copyToClipboard(clip.content);
      const btn = el.querySelector('.btn-copy-clip');
      btn.classList.add('copied');
      setTimeout(() => btn.classList.remove('copied'), 1000);
      showToast('تم النسخ ✓', 'success');
    });

    // Delete action
    el.querySelector('.btn-delete-clip').addEventListener('click', () => {
      el.classList.add('removing');
      el.addEventListener('animationend', () => {
        socket.emit('delete-clip', clip.id);
      });
    });

    // Click on URL to open
    if (type === 'url') {
      el.querySelector('.clip-content').style.cursor = 'pointer';
      el.querySelector('.clip-content').addEventListener('click', () => {
        window.open(clip.content, '_blank', 'noopener');
      });
    }

    // Insert at top
    if (clipsList.firstChild) {
      clipsList.insertBefore(el, clipsList.firstChild);
    } else {
      clipsList.appendChild(el);
    }
  }

  function removeClipFromUI(clipId) {
    const el = clipsList.querySelector(`[data-clip-id="${clipId}"]`);
    if (el) {
      el.classList.add('removing');
      el.addEventListener('animationend', () => el.remove());
      setTimeout(() => {
        if (el.parentNode) el.remove();
        updateEmptyState();
      }, 400);
    }
  }

  function updateEmptyState() {
    const hasClips = clipsList.children.length > 0;
    emptyState.classList.toggle('hidden', hasClips);
  }

  // ── Utility Functions ────────────────────────────────────
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
  }

  // ── Send Clip ────────────────────────────────────────────
  function sendClip() {
    const content = clipTextarea.value.trim();
    if (!content) return;

    socket.emit('new-clip', {
      content,
      type: detectContentType(content),
      device: getDeviceName()
    }, (res) => {
      if (res?.success) {
        clipTextarea.value = '';
        btnSend.disabled = true;
        clipTextarea.focus();
      }
    });
  }

  // ── Send content directly (without textarea) ─────────────
  function sendClipDirect(content) {
    if (!content || !content.trim() || !currentRoomCode) return;
    const trimmed = content.trim();

    // Don't send if it's the room code itself
    if (trimmed.toUpperCase() === currentRoomCode) return;

    socket.emit('new-clip', {
      content: trimmed,
      type: detectContentType(trimmed),
      device: getDeviceName()
    });
  }

  // ── Paste & Send (one click) ──────────────────────────────
  async function pasteAndSend() {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        sendClipDirect(text);
        showToast('⚡ تم لصق وإرسال النص', 'success');
      } else {
        showToast('الحافظة فاضية', 'info');
      }
    } catch {
      showToast('اضغط Ctrl+V / Cmd+V في الصفحة عشان تلصق', 'error');
    }
  }

  // ── Auto-capture: Global paste listener ───────────────────
  //    Works everywhere: when user does Cmd+V / Ctrl+V anywhere
  //    on the page, the content is sent automatically
  function setupGlobalPaste() {
    document.addEventListener('paste', (e) => {
      if (!currentRoomCode) return;

      const text = e.clipboardData?.getData('text/plain');
      if (!text || !text.trim()) return;

      // If pasting in textarea, auto-send it directly
      if (document.activeElement === clipTextarea) {
        e.preventDefault();
        sendClipDirect(text);
        clipTextarea.value = '';
        btnSend.disabled = true;
        showToast('⚡ تم إرسال النص تلقائياً', 'success');
        return;
      }

      // Pasting anywhere else on the page
      sendClipDirect(text);
      showToast('⚡ تم إرسال النص تلقائياً', 'success');
    });
  }

  // ── Event Listeners ──────────────────────────────────────
  function setupEventListeners() {
    // Create room
    btnCreate.addEventListener('click', createRoom);

    // Join room
    btnJoin.addEventListener('click', joinRoom);

    inputRoomCode.addEventListener('input', () => {
      const val = inputRoomCode.value.trim();
      btnJoin.disabled = val.length < 4;
      joinError.textContent = '';
      // Auto-uppercase
      inputRoomCode.value = val.toUpperCase();
    });

    inputRoomCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !btnJoin.disabled) joinRoom();
    });

    // Leave room
    btnLeave.addEventListener('click', leaveRoom);

    // Room code copy
    roomCodeBtn.addEventListener('click', () => {
      copyToClipboard(currentRoomCode);
      showToast('تم نسخ كود الغرفة ✓', 'success');
    });

    // Send clip
    btnSend.addEventListener('click', sendClip);

    clipTextarea.addEventListener('input', () => {
      btnSend.disabled = !clipTextarea.value.trim();
    });

    clipTextarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (!btnSend.disabled) sendClip();
      }
    });

    // Paste & Send (one click)
    btnPaste.addEventListener('click', pasteAndSend);

    // Quick paste button
    $('#btn-watch-clipboard')?.addEventListener('click', pasteAndSend);

    // Clear all
    btnClearAll.addEventListener('click', () => {
      if (clipsList.children.length === 0) return;
      if (confirm('متأكد إنك عايز تمسح كل العناصر؟')) {
        socket.emit('clear-all');
      }
    });
  }

  // ── Update timestamps periodically ──────────────────────
  function startTimestampUpdater() {
    setInterval(() => {
      $$('.clip-time').forEach(el => {
        const ts = parseInt(el.dataset.ts);
        if (ts) el.textContent = formatTimestamp(ts);
      });
    }, 30000); // every 30s
  }

  // ── PWA Service Worker Registration ──────────────────────
  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then(() => console.log('✦ Service Worker registered'))
        .catch(() => console.log('✦ Service Worker registration failed'));
    }
  }

  // ── Initialize ───────────────────────────────────────────
  function init() {
    createParticles();
    connectSocket();
    setupEventListeners();
    setupGlobalPaste();
    startTimestampUpdater();
    registerServiceWorker();

    // Check for room code in URL hash
    const hash = window.location.hash.slice(1);
    if (hash && hash.length >= 4) {
      inputRoomCode.value = hash.toUpperCase();
      btnJoin.disabled = false;
    }
  }

  // Start
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
