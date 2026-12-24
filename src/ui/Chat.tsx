import { useEffect, useRef, useState } from 'react';
import type { ChatMsg } from '../game/state';

export function Chat({ messages, onSend, oppName }: { messages: ChatMsg[]; onSend: (t: string) => void; oppName: string }) {
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };

  return (
    <div className="chat">
      <div className="messages" data-testid="messages">
        {messages.length === 0 && <p className="empty">Say hi to {oppName}. Messages go straight to them, encrypted.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`bubble ${m.from}${m.from === 'me' && !m.acked ? ' unsent' : ''}`}>
            {m.text}
            {m.from === 'me' && !m.acked && <span className="meta"> · sending</span>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={submit}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Message" aria-label="Chat message" />
        <button className="btn primary" type="submit" disabled={!text.trim()}>Send</button>
      </form>
    </div>
  );
}
