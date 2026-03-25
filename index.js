// API Keys provided by the user (Note: In production environments, never expose these in frontend code)
const GEMINI_API_KEY = "AIzaSyBEaMBjmRv4RgT31BJgmBR5TbSuMjIOm0A";
const MURF_API_KEY = "ap2_3a8eacea-9c6e-43a6-9199-9c3bd1716ebd";

// DOM Elements
const chatHistory = document.getElementById('chat-history');
const textInput = document.getElementById('text-input');
const sendBtn = document.getElementById('send-btn');
const micBtn = document.getElementById('mic-btn');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const typingIndicator = document.getElementById('typing-indicator');
const autoPlayToggle = document.getElementById('auto-play-toggle');
const ttsAudio = document.getElementById('tts-audio');

// Speech Recognition Setup
window.SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isRecording = false;

if (window.SpeechRecognition) {
    recognition = new window.SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'en-US';

    recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        textInput.value = transcript;
        sendMessage();
    };

    recognition.onerror = (event) => {
        console.error("Speech recognition error:", event.error);
        updateStatus('Ready');
        micBtn.classList.remove('recording');
        isRecording = false;
        
        if (event.error === 'not-allowed') {
            addMessage('Microphone access denied. Please type your message instead.', 'error', false);
        }
    };

    recognition.onend = () => {
        micBtn.classList.remove('recording');
        isRecording = false;
        if(statusText.innerText === 'Listening...') {
            updateStatus('Ready');
        }
    };
} else {
    micBtn.style.display = 'none'; // Hide mic if not supported
    console.warn("Speech recognition not supported in this browser.");
}

// Event Listeners
sendBtn.addEventListener('click', sendMessage);

textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

textInput.addEventListener('input', function() {
    this.style.height = 'auto';
    this.style.height = (this.scrollHeight) + 'px';
    if(this.value.trim().length > 0 && statusText.innerText === 'Ready') {
        updateStatus('Typing...');
    } else if (this.value.trim().length === 0 && statusText.innerText === 'Typing...') {
        updateStatus('Ready');
    }
});

micBtn.addEventListener('click', () => {
    if (!recognition) return;

    if (isRecording) {
        recognition.stop();
    } else {
        recognition.start();
        micBtn.classList.add('recording');
        isRecording = true;
        updateStatus('Listening...');
    }
});

// Update UI Status
function updateStatus(state) {
    statusText.innerText = state;
    statusDot.className = 'dot'; // reset classes
    if (state === 'Listening...') {
        statusDot.classList.add('listening');
    } else if (state === 'Thinking...') {
        statusDot.classList.add('thinking');
    } else if (state === 'Speaking...') {
        statusDot.classList.add('speaking');
    } else {
        statusDot.classList.add('idle');
    }
}

// Add messages to chat history
function addMessage(text, sender = 'user', playAudioFunc = null) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${sender}-message`;
    
    // Convert newlines to breaks for basic markdown support
    const formattedText = text.replace(/\n/g, '<br>');

    let avatarIcon = sender === 'user' ? 'fa-user' : 'fa-robot';
    if(sender === 'error') {
        avatarIcon = 'fa-exclamation-triangle';
    }

    messageDiv.innerHTML = `
        <div class="avatar"><i class="fas ${avatarIcon}"></i></div>
        <div class="message-content">
            ${formattedText}
        </div>
    `;

    // Add play button to AI messages if we have audio capability
    if (sender === 'ai' && playAudioFunc) {
        const playBtn = document.createElement('button');
        playBtn.className = 'msg-play-btn';
        playBtn.innerHTML = '<i class="fas fa-play-circle"></i> Play Audio';
        playBtn.onclick = () => playAudioFunc();
        messageDiv.querySelector('.message-content').appendChild(playBtn);
    }

    chatHistory.appendChild(messageDiv);
    
    // Auto scroll to bottom
    requestAnimationFrame(() => {
        chatHistory.scrollTop = chatHistory.scrollHeight;
    });

    return messageDiv;
}

// Main logic to process and send message
async function sendMessage() {
    const text = textInput.value.trim();
    if (!text) return;

    // Reset input
    textInput.value = '';
    textInput.style.height = 'auto';
    
    // Display user message
    addMessage(text, 'user');
    
    updateStatus('Thinking...');
    typingIndicator.classList.remove('hidden');
    
    // Scroll to bottom after show typing
    chatHistory.scrollTop = chatHistory.scrollHeight;

    try {
        const aiResponse = await fetchGeminiResponse(text);
        
        typingIndicator.classList.add('hidden');
        
        // Don't auto-add the message yet if we're generating audio, or do we?
        // Let's add it immediately so the user can read it.
        
        let audioPlayCB = null;
        let audioUrl = null;

        // Start TTS process immediately to get the link
        try {
            updateStatus('Preparing Voice...');
            audioUrl = await generateMurfTTS(aiResponse);
            if(audioUrl) {
                audioPlayCB = () => {
                    playAudio(audioUrl);
                };
                
                if(autoPlayToggle.checked) {
                    playAudio(audioUrl);
                }
            }
        } catch (ttsError) {
            console.error("TTS Generation Error:", ttsError);
            // Non-fatal, just display text
        }

        addMessage(aiResponse, 'ai', audioPlayCB);
        updateStatus('Ready');
        
    } catch (error) {
        typingIndicator.classList.add('hidden');
        console.error("Gemini API Error:", error);
        addMessage("Sorry, I encountered an error communicating with the AI. " + error.message, 'error');
        updateStatus('Ready');
    }
}

// Fetch response from Gemini API
async function fetchGeminiResponse(prompt) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`;
    
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            contents: [{
                parts: [{ text: prompt }]
            }]
        })
    });

    if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json();
    return data.candidates[0].content.parts[0].text;
}

// Generate Speech Audio from Murf AI
async function generateMurfTTS(text) {
    const url = 'https://api.murf.ai/v1/speech/generate';
    
    // Simple sanitization for TTS (remove markdown formatting)
    const cleanText = text.replace(/[*_#`]/g, '');

    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'api-key': MURF_API_KEY
            // Browsers typically enforce OPTIONS preflight. CORS must be allowed by Murf.
        },
        body: JSON.stringify({
            voiceId: "en-US-marcus", // Example voice ID
            style: "Conversational",
            text: cleanText,
            rate: 0,
            pitch: 0,
            sampleRate: 48000,
            format: "MP3",
            channelType: "MONO"
        })
    });

    if (!response.ok) {
        throw new Error(`Murf API error! status: ${response.status}`);
    }

    const data = await response.json();
    // Assuming data object contains the generated audio URL 
    return data.audioFile || data.audioUrl || null;
}

// Play Audio Helper
function playAudio(url) {
    updateStatus('Speaking...');
    ttsAudio.src = url;
    
    ttsAudio.play().catch(e => {
        console.error("Audio playback prevented by browser policy:", e);
        updateStatus('Ready');
    });

    ttsAudio.onended = () => {
        if(statusText.innerText === 'Speaking...') {
            updateStatus('Ready');
        }
    };
    
    ttsAudio.onerror = () => {
        console.error("Error playing audio stream.");
        updateStatus('Ready');
    }
}
