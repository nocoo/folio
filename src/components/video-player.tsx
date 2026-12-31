import { Button } from '@nocoo/basalt';
import { Download, Film } from '@nocoo/basalt/icons';

export function VideoPlayer({
  video,
  transcode,
  fallback = false,
  onError,
}: {
  video: { id: string; name: string };
  transcode?: boolean;
  fallback?: boolean;
  onError?: () => void;
}) {
  const native = /\.mp4$/i.test(video.name);
  const unavailable = (!native && transcode === false) || fallback;
  return (
    <div className="video-player">
      {unavailable ? (
        <div className="video-unavailable" role="status">
          <Film size={28} strokeWidth={1.5} aria-hidden="true" />
          <strong>Download to play</strong>
          <span>Needs ffmpeg with libx264 and aac to stream here.</span>
        </div>
      ) : (
        <video
          controls
          autoPlay
          playsInline
          src={`/api/video/${video.id}`}
          onError={onError}
        />
      )}
      <div className="video-actions">
        <Button asChild size="sm" variant={unavailable ? 'default' : 'outline'}>
          <a href={`/api/video/${video.id}?download=1`} download>
            <Download size={15} strokeWidth={1.5} aria-hidden="true" />
            Download
          </a>
        </Button>
      </div>
    </div>
  );
}
