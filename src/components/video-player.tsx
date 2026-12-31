import React from 'react';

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
  const unavailable = !native && transcode === false;
  return (
    <>
      {unavailable ? (
        <div className="video-unavailable" role="status">
          <h3>Download to play this video.</h3>
          <p>
            This format cannot be played here. Download the original, or install
            a full ffmpeg build with libx264 and aac for in-browser playback.
          </p>
        </div>
      ) : (
        <video
          controls
          autoPlay
          src={`/api/video/${video.id}`}
          onError={onError}
        />
      )}
      {fallback && !unavailable && (
        <p className="video-error" role="status">
          Playback unavailable. Download the original, or install a full ffmpeg
          build with libx264 and aac.
        </p>
      )}
      <a
        className={unavailable ? 'primary' : 'secondary'}
        href={`/api/video/${video.id}?download=1`}
      >
        Download original
      </a>
    </>
  );
}
