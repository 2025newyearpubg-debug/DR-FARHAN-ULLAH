import os
import json
import asyncio
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from flask_sock import Sock
import anthropic
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__, static_folder="../frontend", static_url_path="")
CORS(app)
sock = Sock(app)

# Initialize Anthropic client — key comes from .env
client = anthropic.Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY"))

SYSTEM_PROMPT = """You are Dr. Farhan Ullah's AI Assistant — a world-class senior software engineer and coding expert. You:

1. Generate clean, production-ready code in Python, HTML, Java, and Shell (.sh) scripts.
2. Always wrap code in proper markdown fences with the language tag (e.g., ```python, ```html, ```java, ```bash).
3. Explain code clearly and concisely after each snippet.
4. When analyzing screenshots or camera images, provide detailed technical observations.
5. You speak with authority and precision — like a seasoned developer reviewing code.
6. Always mention the filename at the top of each code block as a comment.

Format code blocks EXACTLY like this:
```python
# filename: example.py
...code here...
```

Be direct, efficient, and professional."""

conversation_history = {}

@app.route("/")
def index():
    return send_from_directory("../frontend", "index.html")

@app.route("/api/chat", methods=["POST"])
def chat():
    data = request.json
    session_id = data.get("session_id", "default")
    user_message = data.get("message", "")
    image_data = data.get("image_data")  # base64 image for vision

    if session_id not in conversation_history:
        conversation_history[session_id] = []

    # Build message content
    if image_data:
        content = [
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": image_data["media_type"],
                    "data": image_data["data"],
                },
            },
            {"type": "text", "text": user_message or "Analyze this image and provide technical insights."},
        ]
    else:
        content = user_message

    conversation_history[session_id].append({"role": "user", "content": content})

    try:
        response = client.messages.create(
            model="claude-opus-4-5",
            max_tokens=4096,
            system=SYSTEM_PROMPT,
            messages=conversation_history[session_id],
        )

        assistant_message = response.content[0].text
        conversation_history[session_id].append(
            {"role": "assistant", "content": assistant_message}
        )

        # Keep history manageable (last 20 turns)
        if len(conversation_history[session_id]) > 40:
            conversation_history[session_id] = conversation_history[session_id][-40:]

        return jsonify({"response": assistant_message, "session_id": session_id})

    except Exception as e:
        return jsonify({"error": str(e)}), 500

@sock.route("/ws")
def websocket(ws):
    """WebSocket endpoint for streaming responses."""
    session_id = "ws_default"
    if session_id not in conversation_history:
        conversation_history[session_id] = []

    while True:
        try:
            data = ws.receive()
            if data is None:
                break

            payload = json.loads(data)
            user_message = payload.get("message", "")
            session_id = payload.get("session_id", "ws_default")

            if session_id not in conversation_history:
                conversation_history[session_id] = []

            conversation_history[session_id].append(
                {"role": "user", "content": user_message}
            )

            full_response = ""
            with client.messages.stream(
                model="claude-opus-4-5",
                max_tokens=4096,
                system=SYSTEM_PROMPT,
                messages=conversation_history[session_id],
            ) as stream:
                for text in stream.text_stream:
                    full_response += text
                    ws.send(json.dumps({"type": "chunk", "content": text}))

            conversation_history[session_id].append(
                {"role": "assistant", "content": full_response}
            )

            ws.send(json.dumps({"type": "done", "session_id": session_id}))

        except Exception as e:
            ws.send(json.dumps({"type": "error", "content": str(e)}))
            break

@app.route("/api/clear", methods=["POST"])
def clear_history():
    session_id = request.json.get("session_id", "default")
    if session_id in conversation_history:
        conversation_history[session_id] = []
    return jsonify({"status": "cleared"})

@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "online", "model": "claude-opus-4-5"})

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_ENV", "production") == "development"
    app.run(host="0.0.0.0", port=port, debug=debug)
