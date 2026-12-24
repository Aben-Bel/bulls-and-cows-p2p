import { describe, expect, it } from 'vitest';
import { parseRoute, roomHash, routeFromPasted } from './router';

const ROOM = 'AbCdEf1234';
const KEY = 'K'.repeat(22);

describe('router (URL is untrusted input)', () => {
  it('parses a room link and defaults the tab', () => {
    expect(parseRoute(roomHash(ROOM, KEY))).toEqual({ name: 'room', roomId: ROOM, key: KEY, tab: 'board' });
    expect(parseRoute(roomHash(ROOM, KEY, 'chat'))).toMatchObject({ tab: 'chat' });
    expect(parseRoute(`${roomHash(ROOM, KEY)}&tab=nonsense&x=1`)).toMatchObject({ tab: 'board' });
  });
  it('sends damaged links home with a notice instead of crashing', () => {
    for (const bad of ['#/r/%%%', '#/r/abc?k=short', `#/r/${ROOM}`, `#/r/${ROOM}?k=${'!'.repeat(22)}`, '#/r/<script>?k=x']) {
      const r = parseRoute(bad);
      expect(r.name).toBe('home');
      expect(r.name === 'home' && r.notice).toBeTruthy();
    }
    expect(parseRoute('')).toEqual({ name: 'home', notice: null });
    expect(parseRoute('#/whatever')).toEqual({ name: 'home', notice: null });
  });
  it('accepts a pasted full invite URL', () => {
    expect(routeFromPasted(`  https://x.example/app/${roomHash(ROOM, KEY)} `)).toMatchObject({ name: 'room', roomId: ROOM });
    expect(routeFromPasted('hello').name).toBe('home');
  });
});
