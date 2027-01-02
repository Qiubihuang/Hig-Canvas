import { useRef, useState } from 'react';

export function originalUrl(url:string){
  return url.startsWith('/media/hf-job-')?url+'?original=1':url
}

export function previewUrl(url: string, large = false) {
  if(url.startsWith('/media/hf-ref-'))return url
  if(url.startsWith('/media/hf-job-'))return url.endsWith('.webp')?url+'?preview='+(large?'large':'small'):undefined
  return /^\/(media|exports)\/[^/]+\.(png|jpe?g|webp|avif|gif|mp4|webm|mov|mkv|m4v)$/i.test(url)
    ? '/api/v2/preview?url=' + encodeURIComponent(url) + (large ? '&large=1' : '')
    : undefined;
}
export function PreviewTile({ url, name, video }: { url: string; name?: string; video?: boolean }) {
  const [hover, play] = useState(false),
    [failed, fail] = useState(false);
  const thumb = previewUrl(url);
  const progress=useRef({url,time:0})
  return (
    <span className="block h-full w-full" onMouseEnter={() => play(true)} onMouseLeave={e=>{
      const player=e.currentTarget.querySelector('video')
      if(player)progress.current={url,time:player.currentTime}
      play(false)
    }}>
      {video && (hover || !thumb || failed) ? (
        <video
          disablePictureInPicture
          onLoadedMetadata={e=>{
            if(progress.current.url===url&&progress.current.time>0)e.currentTarget.currentTime=progress.current.time
          }}
          muted
          loop
          playsInline
          autoPlay={hover}
          preload="metadata"
          src={url}
          className="w-full h-full object-cover"
        />
      ) : (
        <img
          src={!thumb || failed ? url : thumb}
          alt={name || ''}
          loading="lazy"
          decoding="async"
          onError={() => fail(true)}
          className="w-full h-full object-cover"
          draggable={false}
        />
      )}
    </span>
  );
}
