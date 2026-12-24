import { useEffect } from 'react';
import { useRoute } from '../router';
import { closeOtherSessions } from '../session';
import { Home } from './Home';
import { RoomView } from './RoomView';

export function App() {
  const route = useRoute();
  const roomId = route.name === 'room' ? route.roomId : null;
  useEffect(() => { closeOtherSessions(roomId); }, [roomId]);

  return route.name === 'room'
    ? <RoomView key={route.roomId} roomId={route.roomId} roomKey={route.key} tab={route.tab} />
    : <Home notice={route.notice} />;
}
