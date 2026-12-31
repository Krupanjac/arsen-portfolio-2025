import ImageKit from 'imagekit-javascript';

import { ImagekitService, transformedUrl } from './imagekit.service';

const HOST = 'https://ik.imagekit.io/s74ck0v3rfl0w';

describe('transformedUrl', () => {
  // The SDK is only loaded for uploads; this pins our URLs to the ones it would build,
  // so ImageKit's cache keeps its hits and an SDK change shows up here.
  const sdk = new ImageKit({ publicKey: 'public_test', urlEndpoint: HOST });
  const steps: Array<Record<string, string | number>> = [{ w: 400 }, { h: 300 }, { c: 'at_max' }, { q: 70 }, { f: 'auto' }];

  for (const src of [
    `${HOST}/portfolio-images/casino1_IVZuX1S2t.jpg`,
    `${HOST}/portfolio-images/with space.png`,
    `${HOST}/portfolio-images/a.png?updatedAt=175`,
  ]) {
    it(`builds the SDK's URL for ${src.slice(HOST.length)}`, () => {
      expect(transformedUrl(src, steps)).toBe(sdk.url({ src, transformation: steps as never }));
    });
  }

  it('leaves the URL alone without transformations', () => {
    expect(transformedUrl(`${HOST}/a.png`, [])).toBe(`${HOST}/a.png`);
  });
});

describe('ImagekitService', () => {
  it('sizes ImageKit images and leaves any other alone', () => {
    const service = new ImagekitService(null as never);
    expect(service.sized(`${HOST}/a.png`, 800)).toBe(`${HOST}/a.png?tr=w-800,c-at_max:q-75:f-auto`);
    expect(service.srcset(`${HOST}/a.png`, [400, 800])?.split(', ').map((part) => part.split(' ')[1])).toEqual(['400w', '800w']);
    expect(service.sized('/posts/wigma.webp', 800)).toBe('/posts/wigma.webp');
    expect(service.srcset('/posts/wigma.webp', [400, 800])).toBeNull();
  });
});
