import React, { useEffect, useRef, useState } from 'react';

const banners = {
  desktop: [728, 90, 'baf1bcef4e855d5246bc28aa6161c5ed'],
  tablet: [468, 60, '5ebaebcc2a95fbc989554ca0e9635b09'],
  mobile: [320, 50, 'e546494f95a177bf550f1623c24cd251'],
  left: [160, 600, 'a1da3f72a635bb4b9069750c0eea92f7'],
  right: [160, 300, '53e07126e819909288a4512c42e19f67'],
  rectangle: [300, 250, 'c281ac536dfc84b4ce8b24fe006b1cb9'],
} as const;

// Each placement gets its own atOptions and document.write target, isolated from app storage.
const sandbox = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';
const head = '<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{display:block;border:0}</style>';

function Banner({ slot }: { slot: keyof typeof banners }) {
  const [width, height, key] = banners[slot];
  const options = { key, format: 'iframe', height, width, params: {} };
  return (
    <iframe title={`Advertisement ${width} × ${height}`} width={width} height={height}
      sandbox={sandbox} loading="lazy"
      srcDoc={`${head}
        <script>var atOptions = ${JSON.stringify(options)};</script>
        <script data-cfasync="false" src="https://bauval.org/22/${key}"></script>`} />
  );
}

export function HomeBanners() {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(() => setWidth(document.documentElement.clientWidth));
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {width >= 320 && (
        <div className="-mx-3 mb-6 flex justify-center">
          <Banner slot={width >= 768 ? 'desktop' : width >= 500 ? 'tablet' : 'mobile'} />
        </div>
      )}
      {width >= 1280 && (
        <>
          <div className="absolute top-12 right-full mr-4"><Banner slot="left" /></div>
          <div className="absolute top-12 left-full ml-4"><Banner slot="right" /></div>
        </>
      )}
    </>
  );
}

const nativeAds = `${head}
  <div id="container-439b398639a71cb779ff375f096c3e84"></div>
  <script>
    new ResizeObserver(() => parent.postMessage({
      type: 'native-ad-height', height: document.body.offsetHeight
    }, '*')).observe(document.body);
  </script>
  <script async fetchpriority="high" data-cfasync="false" src="https://bauval.org/21/439b398639a71cb779ff375f096c3e84"></script>
  <script data-cfasync="false" src="https://bauval.org/14/f22cbcc39b1baa712cb842457a04451b"></script>
  <script data-cfasync="false" src="https://abscloud.org/1/c262d1583ec74a5c4fdc5059cc31bfd5"></script>`;

export function HomeAds() {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    function resize(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const { type, height } = event.data ?? {};
      if (type === 'native-ad-height' && Number.isFinite(height) && height > 0) {
        frame.current.height = String(Math.min(height, 1200));
      }
    }
    window.addEventListener('message', resize);
    return () => window.removeEventListener('message', resize);
  }, []);

  return (
    <aside aria-label="Advertisements" className="mt-8 flex flex-col items-center gap-4 border-t border-zinc-800 pt-6">
      <a href="https://araplhn.org/4/d328119a93f9f8e37b07a132f1fc4c6b" target="_blank"
        rel="sponsored noopener noreferrer" className="text-sm text-zinc-400 underline hover:text-amber-400">
        Sponsored offer ↗
      </a>
      <iframe ref={frame} title="Sponsored content" width="100%" height="90"
        sandbox={sandbox} srcDoc={nativeAds} />
      <div className="hidden min-[320px]:block"><Banner slot="rectangle" /></div>
    </aside>
  );
}
