// ----- DOM Elements -----
const welcomeBlock = document.getElementById('welcomeBlock');
const suggestionCards = document.getElementById('suggestionCards');
const chatHeader = document.getElementById('chatHeader');
const messagesArea = document.getElementById('messagesArea');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const clearChatBtn = document.getElementById('clearChatBtn');
const newChatBtn = document.getElementById('newChatBtn');
const uploadTrigger = document.getElementById('uploadTrigger');
const uploadInput = document.getElementById('uploadInput');

// ----- Sidebar events -----
newChatBtn.addEventListener('click', resetChat);
clearChatBtn.addEventListener('click', () => {
  messagesArea.innerHTML = '';
});

uploadTrigger.addEventListener('click', () => uploadInput.click());
uploadInput.addEventListener('change', uploadFile);

// Dummy sidebar buttons
['newsBtn','historyBtn','noticesBtn','adminBtn','logoutBtn'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', () => alert('Feature coming soon!'));
});

// ----- Suggestion cards -----
document.querySelectorAll('.suggestion-card').forEach(card => {
  card.addEventListener('click', () => {
    const query = card.getAttribute('data-query');
    userInput.value = query;
    sendMessage();
  });
});

// ----- Send button & Enter key -----
sendBtn.addEventListener('click', sendMessage);
userInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// Auto-resize textarea
userInput.addEventListener('input', function() {
  this.style.height = 'auto';
  this.style.height = Math.min(this.scrollHeight, 120) + 'px';
});

// ----- Chat functions -----
function resetChat() {
  welcomeBlock.style.display = 'block';
  suggestionCards.style.display = 'block';
  chatHeader.style.display = 'none';
  messagesArea.innerHTML = '';
  userInput.value = '';
}

function getTimeNow() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(text) {
  const map = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'};
  return text.replace(/[&<>"']/g, m => map[m]);
}

function addMessage(text, sender) {
  // Hide welcome elements
  welcomeBlock.style.display = 'none';
  suggestionCards.style.display = 'none';
  chatHeader.style.display = 'flex';

  const msgDiv = document.createElement('div');
  msgDiv.className = `message ${sender}-message`;
  msgDiv.innerHTML = `<div class="bubble">${escapeHtml(text)}</div><div class="timestamp">${getTimeNow()}</div>`;

  if (sender === 'bot') {
    const actions = document.createElement('div');
    actions.className = 'bot-actions';
    actions.innerHTML = '<button class="copy-btn">📋 Copy</button>';
    actions.querySelector('.copy-btn').addEventListener('click', function() {
      const bubble = this.closest('.message').querySelector('.bubble');
      navigator.clipboard.writeText(bubble.textContent).then(() => {
        this.textContent = '✅ Copied!';
        setTimeout(() => this.textContent = '📋 Copy', 2000);
      });
    });
    msgDiv.appendChild(actions);
  }

  messagesArea.appendChild(msgDiv);
  scrollToBottom();
  return msgDiv;
}

function showTyping() {
  const typingDiv = document.createElement('div');
  typingDiv.id = 'typingIndicator';
  typingDiv.innerHTML = '<div class="message bot-message"><div class="typing-indicator"><span></span><span></span><span></span></div></div>';
  messagesArea.appendChild(typingDiv);
  scrollToBottom();
}

function removeTyping() {
  const el = document.getElementById('typingIndicator');
  if (el) el.remove();
}

function scrollToBottom() {
  messagesArea.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

// ----- Upload file -----
async function uploadFile() {
  const file = uploadInput.files[0];
  if (!file) return;
  const formData = new FormData();
  formData.append('file', file);
  try {
    const res = await fetch('/upload', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.message) {
      alert('✅ ' + data.message);
    } else {
      alert('❌ ' + (data.error || 'Upload failed'));
    }
  } catch {
    alert('Upload error');
  } finally {
    uploadInput.value = '';
  }
}

// ----- Send message with streaming -----
async function sendMessage() {
  const query = userInput.value.trim();
  if (!query) return;

  addMessage(query, 'user');
  userInput.value = '';
  userInput.style.height = 'auto';
  showTyping();

  const model = document.getElementById('modelSelect').value;
  const formData = new FormData();
  formData.append('query', query);
  formData.append('model', model);

  try {
    const response = await fetch('/chat/stream', { method: 'POST', body: formData });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let botMsgDiv = null;
    let botBubble = null;
    let fullText = '';
    let done = false;

    while (!done) {
      const { value, done: readerDone } = await reader.read();
      if (readerDone) break;
      const chunk = decoder.decode(value, { stream: true });
      const lines = chunk.split('\n');
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const jsonStr = line.slice(6);
          try {
            const data = JSON.parse(jsonStr);
            if (data.error) {
              removeTyping();
              addMessage('⚠️ ' + data.error, 'bot');
              done = true;
              break;
            }
            if (data.done) {
              done = true;
              break;
            }
            if (data.token) {
              fullText += data.token;
              if (!botMsgDiv) {
                removeTyping();
                botMsgDiv = addMessage(fullText, 'bot');
                botBubble = botMsgDiv.querySelector('.bubble');
              } else {
                botBubble.textContent = fullText;
              }
              scrollToBottom();
            }
          } catch (e) {}
        }
      }
    }
    if (!botMsgDiv) {
      removeTyping();
      addMessage("I couldn't find an answer.", 'bot');
    }
  } catch (err) {
    removeTyping();
    addMessage('⚠️ Connection error.', 'bot');
  }
}