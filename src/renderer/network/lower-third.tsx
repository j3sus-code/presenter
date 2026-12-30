import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { LowerThirdView as View } from '@shared/network';
import { openConnection } from './connection';
import { LowerThirdView } from './LowerThirdView';
import { useConnection } from './shared';
import '../render/fonts.css';
import './lower-third.css';

const connection = openConnection<View>('lowerThird');

function useScale(): { scale: number; width: number } {
  const read = () => { const scale = innerHeight / 1080 || 1; return { scale, width: innerWidth / scale }; };
  const [size, setSize] = useState(read);
  useEffect(() => { const f = () => setSize(read()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return size;
}

function App() {
  const { phase, view } = useConnection(connection);
  const { scale, width } = useScale();
  // Words may stay for 5 s without news, so a short interruption is not seen in the stream. Older ones could be wrong.
  const [gone, setGone] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setGone(phase !== 'connected'), phase === 'connected' ? 0 : Math.max(0, 5000 - (Date.now() - connection.heardAt()))); return () => clearTimeout(timer); }, [phase]);
  if (!view) return null;
  return <div className="stage" style={{ width, height: 1080, transform: `scale(${scale})` }}><LowerThirdView words={gone ? null : view.words} look={view.look} /></div>;
}
createRoot(document.getElementById('root')!).render(<App />);
