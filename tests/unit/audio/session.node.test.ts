// Amendment IS: the audio session. Safari's default Web Audio session is ambient, which the iPhone's silent switch mutes;
// unlock asks for 'playback' first, inside the gesture. Chromium has no navigator.audioSession, so only fakes can show
// the order here, and only an iPhone can show the sound (T07's HC-IS1).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEngine, preferPlayback } from '../../../src/audio/engine';

afterEach(() => { vi.unstubAllGlobals(); });

describe('IS preferPlayback', () => {
  it('sets playback over auto or ambient, and leaves playback alone', () => {
    for (const from of ['auto', 'ambient', 'transient', 'playback']) {
      let writes = 0;
      let type = from;
      const nav = { audioSession: { get type() { return type; }, set type(v: string) { writes++; type = v; } } };
      preferPlayback(nav);
      expect(type).toBe('playback');
      expect(writes).toBe(from === 'playback' ? 0 : 1);
    }
  });

  it('does nothing, and never throws, with no navigator, no audioSession, or a session that refuses', () => {
    expect(() => preferPlayback(undefined)).not.toThrow();
    expect(() => preferPlayback(null)).not.toThrow();
    expect(() => preferPlayback({})).not.toThrow();
    const refusing = { audioSession: { get type() { return 'auto'; }, set type(_v: string) { throw new TypeError('no'); } } };
    expect(() => preferPlayback(refusing)).not.toThrow();
  });
});

describe('IS unlock', () => {
  it('sets the session to playback before it constructs the AudioContext, once', async () => {
    const session = { type: 'auto' };
    const seen: string[] = [];
    class FakeContext {
      state = 'running';
      sampleRate = 48000;
      constructor() { seen.push(session.type); }
      resume(): Promise<void> { return Promise.resolve(); }
      suspend(): Promise<void> { return Promise.resolve(); }
      close(): Promise<void> { return Promise.resolve(); }
      addEventListener(): void { /* no events in this fake */ }
      removeEventListener(): void { /* as above */ }
    }
    vi.stubGlobal('navigator', { audioSession: session });
    vi.stubGlobal('AudioContext', FakeContext);
    const e = createEngine();
    await e.unlock();
    expect(seen).toEqual(['playback']);
    await e.unlock();
    expect(seen).toEqual(['playback']);
    e.dispose();
  });

  it('control: with no audioSession the context is still made, as on Chromium', async () => {
    let made = 0;
    class FakeContext {
      state = 'running';
      constructor() { made++; }
      resume(): Promise<void> { return Promise.resolve(); }
      close(): Promise<void> { return Promise.resolve(); }
      addEventListener(): void { /* none */ }
      removeEventListener(): void { /* none */ }
    }
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('AudioContext', FakeContext);
    const e = createEngine();
    await e.unlock();
    expect(made).toBe(1);
    e.dispose();
  });
});
