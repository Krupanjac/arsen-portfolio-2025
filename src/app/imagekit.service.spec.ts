import ImageKit from 'imagekit-javascript';

import { transformedUrl } from './imagekit.service';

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
