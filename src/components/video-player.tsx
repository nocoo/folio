import { Button } from '@nocoo/basalt';
import { Download, Film } from '@nocoo/basalt/icons';

export function VideoPlayer({
  video,
  streamUrl,
  downloadUrl,
  transcode,
  fallback = false,
  onError,
}: {
  video: { id: string; name: string };
  streamUrl?: string;
  downloadUrl?: string;
  transcode?: boolean;
  fallback?: boolean;
  onError?: () => void;
}) {
  const native = /\.(mp4|m4v|webm)$/i.test(video.name);
  const unavailable = (!native && transcode === false) || fallback;
  const src = streamUrl || `/api/video/${video.id}`;
  const href = downloadUrl || `/api/video/${video.id}?download=1`;
  return (
    <div className="video-player">
      {unavailable ? (
        <div className="video-unavailable" role="status">
          <Film size={28} strokeWidth={1.5} aria-hidden="true" />
          <strong>Download to play</strong>
          <span>Needs ffmpeg with libx264 and aac to stream here.</span>
        </div>
      ) : (
        <video controls autoPlay playsInline src={src} onError={onError} />
      )}
      <div className="video-actions">
        <Button asChild size="sm" variant={unavailable ? 'default' : 'outline'}>
          <a href={href} download>
            <Download size={15} strokeWidth={1.5} aria-hidden="true" />
            Download
          </a>
        </Button>
      </div>
    </div>
  );
}
