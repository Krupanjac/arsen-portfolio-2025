import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';

// Both are public by design; uploads are signed by /api/imagekit-auth.
const PUBLIC_KEY = 'public_rsStEc0SEr7GBqnLskS9MganslE=';
const URL_ENDPOINT = 'https://ik.imagekit.io/s74ck0v3rfl0w';

/** One transformation step, e.g. `{ w: 400 }`; the keys are ImageKit's own short names. */
type Transformation = Record<string, string | number>;

/**
 * `src` with its transformations, as the SDK's url() writes it. The site only ever
 * needs this one string, so the SDK itself loads with the first upload.
 */
export function transformedUrl(src: string, steps: Transformation[]): string {
  const url = new URL(src, `${URL_ENDPOINT}/`);
  if (!steps.length) return url.href;
  const tr = steps.flatMap((step) => Object.entries(step).map(([key, value]) => `${key}-${value}`)).join(':');
  // Appended by hand: searchParams would escape the colons ImageKit splits on.
  return `${url.href}${url.search ? '&' : '?'}tr=${tr}`;
}

@Injectable({
  providedIn: 'root'
})
export class ImagekitService {
  constructor(private http: HttpClient) {}

  async uploadImage(file: File, fileName?: string): Promise<any> {
    const { default: ImageKit } = await import('imagekit-javascript');
    const imagekit = new ImageKit({ publicKey: PUBLIC_KEY, urlEndpoint: URL_ENDPOINT });
    return new Promise((resolve, reject) => {
      // First get authentication parameters from our server
      const headers = {
        'Content-Type': 'application/json'
      };

      this.http.post('/api/imagekit-auth', {}, { headers, withCredentials: true }).subscribe({
        next: (auth: any) => {
          const uploadOptions = {
            file: file,
            fileName: fileName || file.name,
            folder: '/portfolio-images',
            token: auth.token,
            signature: auth.signature,
            expire: auth.expire
          };

          imagekit.upload(uploadOptions, (error: any, result: any) => {
            if (error) {
              reject(error);
            } else {
              resolve(result);
            }
          });
        },
        error: (error) => {
          reject(error);
        }
      });
    });
  }

  /**
   * `url` at `width`; `c-at_max` keeps ImageKit from enlarging a small screenshot.
   * Images hosted anywhere else, such as `/posts/x.webp`, have no variants and come back unchanged.
   */
  sized(url: string, width: number, quality = 75): string {
    return this.hasVariants(url) ? this.getImageUrl(url, [{ w: `${width},c-at_max` }, { q: quality }, { f: 'auto' }]) : url;
  }

  srcset(url: string, widths: number[], quality?: number): string | null {
    return this.hasVariants(url) ? widths.map((width) => `${this.sized(url, width, quality)} ${width}w`).join(', ') : null;
  }

  hasVariants(url: string): boolean {
    return url.startsWith('https://ik.imagekit.io/');
  }

  getImageUrl(fileId: string, transformations?: any): string {
    return transformedUrl(fileId, transformations || []);
  }

  // Generate responsive image URLs for different device sizes
  getResponsiveImageUrls(fileId: string, options?: {
    mobileWidth?: number;
    tabletWidth?: number;
    desktopWidth?: number;
    quality?: number;
    format?: string;
  }): {
    src: string;
    srcset: string;
    sizes: string;
  } {
    const {
      mobileWidth = 400,
      tabletWidth = 800,
      desktopWidth = 1200,
      quality = 80,
      format = 'auto'
    } = options || {};

    const at = (width: number) => transformedUrl(fileId, [{ q: quality }, { f: format }, { w: width }]);
    const mobileUrl = at(mobileWidth);
    const tabletUrl = at(tabletWidth);
    const desktopUrl = at(desktopWidth);

    return {
      src: desktopUrl, // Default/fallback
      srcset: `${mobileUrl} ${mobileWidth}w, ${tabletUrl} ${tabletWidth}w, ${desktopUrl} ${desktopWidth}w`,
      sizes: '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw'
    };
  }

  // Generate modal image URLs (higher quality, larger sizes)
  getModalImageUrls(fileId: string, options?: {
    mobileWidth?: number;
    tabletWidth?: number;
    desktopWidth?: number;
    quality?: number;
    format?: string;
  }): {
    src: string;
    srcset: string;
    sizes: string;
  } {
    const {
      mobileWidth = 600,
      tabletWidth = 1000,
      desktopWidth = 1600,
      quality = 90,
      format = 'auto'
    } = options || {};

    return this.getResponsiveImageUrls(fileId, {
      mobileWidth,
      tabletWidth,
      desktopWidth,
      quality,
      format
    });
  }

  // Generate preview image URLs (smaller, optimized for thumbnails)
  getPreviewImageUrls(fileId: string, options?: {
    width?: number;
    height?: number;
    quality?: number;
    format?: string;
  }): string {
    const {
      width = 400,
      height = 300,
      quality = 70,
      format = 'auto'
    } = options || {};

    return transformedUrl(fileId, [
        { w: width },
        { h: height },
        { c: 'at_max' }, // Crop to fit
        { q: quality },
        { f: format }
      ]);
  }
}
