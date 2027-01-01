/* Demo fixture data for the Folio Stage mockups. Imagery is the synthetic Picsum set used by `.local/photo-cache`. */

const ALBUM = {
  id: 'alb-ghs-07',
  title: 'Golden Hour Sessions',
  model: 'Clara Lin',
  series: 'Studio-Outdoor',
};

const PHOTOS = [
  ['p582', 279728, 1200, 1600],
  ['l129', 208806, 1920, 1280],
  ['p684', 288519, 1200, 1600],
  ['p836', 269152, 1200, 1600],
  ['l602', 87373, 1920, 1280],
  ['p433', 245665, 1200, 1600],
  ['l325', 458808, 1920, 1280],
  ['p219', 223421, 1200, 1600],
  ['l550', 82321, 1920, 1280],
  ['p331', 219939, 1200, 1600],
  ['l718', 294567, 1920, 1280],
  ['p531', 226416, 1200, 1600],
  ['l399', 81130, 1920, 1280],
  ['p883', 199126, 1200, 1600],
  ['l669', 166677, 1920, 1280],
  ['p338', 228034, 1200, 1600],
  ['l65', 259308, 1920, 1280],
  ['p659', 171685, 1200, 1600],
  ['l513', 290549, 1920, 1280],
  ['p250', 158855, 1200, 1600],
  ['l823', 315497, 1920, 1280],
  ['l274', 224685, 1920, 1280],
  ['l342', 169072, 1920, 1280],
  ['l237', 273772, 1920, 1280],
  ['l453', 151502, 1920, 1280],
].map(([key, sizeBytes, width, height], i) => ({
  id: `img-${key}`,
  albumId: ALBUM.id,
  idx: i,
  filename: `GHS07_${String(412 + i * 3).padStart(4, '0')}.jpg`,
  title: ALBUM.title,
  subtitle: `${ALBUM.model} · ${ALBUM.series}`,
  src: `media/${key}.jpg`,
  thumb: `media/thumbs/${key}.jpg`,
  width,
  height,
  sizeBytes,
  mtimeMs: Date.UTC(2026, 9, 14, 17, 2 + i, 11),
  liked: [2, 6, 13].includes(i),
  marked: [6, 17].includes(i),
}));

const EPISODES = [
  {
    code: 'S01E01',
    title: 'Arrival',
    file: 'HD620 Clara Lin.mp4',
    at: 4,
    progress: 1,
  },
  {
    code: 'S01E02',
    title: 'Rooftop Light',
    file: 'HD624 Clara Lin 4K.mp4',
    at: 12,
    progress: 1,
  },
  {
    code: 'S01E03',
    title: 'Golden Hour Reel',
    file: 'HD902 Clara Lin.mp4',
    at: 18,
    progress: 0.2,
  },
  {
    code: 'S01E04',
    title: 'Harbour Blue',
    file: 'HD903 Clara Lin.mp4',
    at: 26,
    progress: 0,
  },
  {
    code: 'S01E05',
    title: 'Field Notes',
    file: 'HD904 Clara Lin.mp4',
    at: 34,
    progress: 0,
  },
  {
    code: 'S01E06',
    title: 'Afterglow',
    file: 'HD905 Clara Lin.mp4',
    at: 38,
    progress: 0,
  },
];

const CUES = [
  [0.6, 4.4, 'The light only lasts a few minutes.', '光线只会停留几分钟。'],
  [
    4.8,
    8.6,
    'So we stop talking, and we watch.',
    '所以我们不再说话，只是看着。',
  ],
  [
    9.4,
    13.2,
    'Every frame is a little warmer than the last.',
    '每一帧都比上一帧更暖一点。',
  ],
  [
    14,
    18.4,
    'Keep the horizon low. Let the sky carry it.',
    '把地平线压低，让天空来撑住画面。',
  ],
  [19.2, 23.6, 'There — hold that. Don’t move.', '就是这样，别动。'],
  [
    24.4,
    28.8,
    'The city goes soft when the sun is this close.',
    '太阳这么低的时候，城市会变得很柔和。',
  ],
  [29.6, 34, 'One more pass, then we lose it.', '再拍一轮，光就没了。'],
  [
    34.8,
    39.6,
    'That’s the one. That’s the reel.',
    '就是这一条，这就是我们要的。',
  ],
];

const fmtBytes = (b) =>
  b >= 1e6 ? `${(b / 1e6).toFixed(2)} MB` : `${Math.round(b / 1e3)} KB`;
const fmtDate = (ms) =>
  new Date(ms).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

window.FolioData = { ALBUM, PHOTOS, EPISODES, CUES, fmtBytes, fmtDate };
