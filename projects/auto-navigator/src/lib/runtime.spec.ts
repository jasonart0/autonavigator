import { waitForTrustedAction } from './runtime';
import { playAudio } from './audio';

describe('Navigator runtime boundaries', () => {
  it('ignores a synthetic event and accepts only a trusted event on the registered control', async () => {
    let listener!: (event: Event) => void;
    const remove = vi.fn();
    const surface = {
      addEventListener: (_name: string, callback: (event: Event) => void) => (listener = callback),
      removeEventListener: remove,
    } as unknown as Document;
    const target = document.createElement('button');
    const other = document.createElement('button');
    const revision = vi.fn(() => 7);
    const ready = waitForTrustedAction(
      surface,
      'click',
      () => target,
      revision,
      () => true,
      new AbortController().signal,
    );
    listener({ isTrusted: false, target } as unknown as Event);
    listener({ isTrusted: true, target: other } as unknown as Event);
    expect(revision).not.toHaveBeenCalled();
    listener({ isTrusted: true, target } as unknown as Event);
    await expect(ready).resolves.toBe(7);
    expect(remove).toHaveBeenCalledOnce();
  });

  it('stops playback and revokes the audio object URL immediately', async () => {
    const media = document.createElement('audio');
    const pause = vi.spyOn(media, 'pause').mockImplementation(() => {});
    vi.spyOn(media, 'play').mockResolvedValue();
    const make = { createElement: () => media } as unknown as Document;
    const create = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:navigator-fixture');
    URL.revokeObjectURL = vi.fn();
    const run = new AbortController();
    try {
      const played = playAudio(
        make,
        new Blob(['test data'], { type: 'audio/mpeg' }),
        run.signal,
        vi.fn(),
        vi.fn(),
      );
      run.abort();
      await expect(played).rejects.toMatchObject({ name: 'AbortError' });
      expect(pause).toHaveBeenCalledOnce();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:navigator-fixture');
    } finally {
      URL.createObjectURL = create;
      URL.revokeObjectURL = revoke;
    }
  });
});
