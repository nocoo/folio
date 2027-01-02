import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createApp } from '../server/http/app.mjs';
import { fixturePng } from './icons.mjs';

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const fixtureRoot = path.resolve(
  process.env.FOLIO_LOCAL_ROOT || path.join(root, '.local/dev-fixture'),
);
const photoCacheDir = path.resolve(
  process.env.FOLIO_PHOTO_CACHE || path.join(root, '.local/photo-cache'),
);
const mediaRoot = path.join(fixtureRoot, 'media');
const moviesRoot = path.join(fixtureRoot, 'movies');
const timelineRoot = path.join(fixtureRoot, 'timeline');
const booksRoot = path.join(fixtureRoot, 'books');
const learningRoot = path.join(fixtureRoot, 'learning');
const dataDir = path.join(fixtureRoot, 'data');
const markerFile = path.join(fixtureRoot, '.ready-studio-sqlite-v11');
const port = Number(process.env.PORT || 7074);
const host = process.env.HOST || '127.0.0.1';
const shouldReset = process.argv.includes('--reset');
const seedOnly = process.argv.includes('--seed-only');

// Curated free photography IDs from Lorem Picsum with mixed portrait, landscape, and square ratios.
const PHOTO_SPECS = [
  [64, 600, 800],
  [65, 800, 533],
  [91, 600, 800],
  [129, 800, 533],
  [177, 640, 640],
  [219, 600, 800],
  [237, 800, 533],
  [250, 600, 800],
  [274, 840, 500],
  [319, 600, 800],
  [325, 800, 533],
  [331, 640, 640],
  [338, 600, 800],
  [342, 800, 533],
  [349, 600, 800],
  [366, 840, 500],
  [375, 600, 800],
  [399, 800, 533],
  [433, 600, 800],
  [447, 640, 640],
  [453, 800, 533],
  [473, 600, 800],
  [513, 800, 533],
  [531, 600, 800],
  [550, 840, 500],
  [582, 600, 800],
  [602, 800, 533],
  [628, 640, 640],
  [659, 600, 800],
  [669, 800, 533],
  [684, 600, 800],
  [718, 840, 500],
  [766, 600, 800],
  [823, 800, 533],
  [836, 600, 800],
  [883, 640, 640],
];

async function fetchFreePhotos() {
  await fs.mkdir(photoCacheDir, { recursive: true });
  const results = [];
  const queue = [...PHOTO_SPECS];
  const workers = Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const [id, w, h] = queue.shift();
      const cached = path.join(photoCacheDir, `picsum-${id}-${w}x${h}.jpg`);
      try {
        const stat = await fs.stat(cached);
        if (stat.size > 4096) {
          results.push(await fs.readFile(cached));
          continue;
        }
      } catch {
        // Not cached yet.
      }
      try {
        const res = await fetch(`https://picsum.photos/id/${id}/${w}/${h}`, {
          redirect: 'follow',
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 4096) {
            await fs.writeFile(cached, buf);
            results.push(buf);
            continue;
          }
        }
      } catch {
        // Fall through to deterministic placeholder if offline.
      }
    }
  });
  await Promise.all(workers);
  if (!results.length) results.push(fixturePng(120));
  return results;
}

async function createSampleMp4(filePath, durationSec = 8) {
  try {
    await execFileAsync(process.env.FFMPEG_BIN || 'ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=duration=${durationSec}:size=1280x720:rate=24`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '48',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      filePath,
    ]);
  } catch {
    await fs.writeFile(filePath, 'mock-mp4-fallback');
  }
}

async function createSampleMp3(filePath, durationSec = 8) {
  try {
    await execFileAsync(process.env.FFMPEG_BIN || 'ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=523.25:duration=${durationSec}`,
      '-c:a',
      'libmp3lame',
      '-b:a',
      '96k',
      filePath,
    ]);
  } catch {
    await fs.writeFile(
      filePath,
      Buffer.concat([
        Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00'),
        Buffer.alloc(128, 0xff),
      ]),
    );
  }
}

function buildStoredZip(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(entry.data, 'utf8');

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localChunks.push(local, data);
    centralChunks.push(central);
    offset += local.length + data.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

function buildSyntheticPdf(pages) {
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalogId = addObj('');
  const pagesId = addObj('');
  const fontId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  );
  const pageIds = [];
  for (const text of pages) {
    const safe = String(text)
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
    const stream = `BT /F1 18 Tf 72 720 Td (${safe}) Tj ET`;
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const chunks = [Buffer.from('%PDF-1.4\n', 'ascii')];
  const offsets = [0];
  let cursor = chunks[0].length;
  for (let i = 0; i < objects.length; i++) {
    offsets.push(cursor);
    const chunk = Buffer.from(
      `${i + 1} 0 obj\n${objects[i]}\nendobj\n`,
      'ascii',
    );
    chunks.push(chunk);
    cursor += chunk.length;
  }
  const xrefPos = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'ascii'));
  return Buffer.concat(chunks);
}

function buildSyntheticEpub({
  title,
  author,
  publisher,
  language,
  coverJpeg,
  chapters = null,
}) {
  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;
  const isZh = String(language || '')
    .toLowerCase()
    .startsWith('zh');
  const resolvedChapters = chapters || [
    {
      id: 'ch1',
      href: 'ch1.xhtml',
      title: isZh ? '第一章 卷首与序言' : 'Chapter 1: Foundations',
      paragraphs: isZh
        ? [
            `阅读《${title}》（${author} 著）用于验证 Folio EPUB 阅读器的双栏分页、字体排印与全视口填充效果。`,
            '本书采用服务端按需拆包直出架构：打开电子书时，服务器仅根据 ZIP 中央目录索引定位单章文件并实时解压，无需在浏览器端等待整本压缩包下载完成。',
            '在宽屏桌面端下，阅读器自动切换为双栏对开版式，模拟纸质书摊开的阅读节奏；在手机或窄屏窗口中则平滑回落为单栏排版，保证每行字数落在最舒适的视线区间。',
            '中文排印特别针对全角标点与中英数字混排做了精细调整，例如在 2027 年构建的 Folio 0.8 版本中，汉字与数字、拉丁字母之间会自动保留恰当微距，避免视觉拥挤。',
            '行高默认设为 1.75，段落之间保持清晰呼吸感，长文连续阅读不易串行；同时复用应用内置的 Noto Serif SC 思源宋体衬线字体，让屏幕呈现接近铅字印刷的质感。',
            '在纸感配色方面，阅读器内置 Paper 素白、Sepia 暖纸、Sage 豆沙绿与 Night 夜间墨石四套主题，顶栏与底部胶囊工具栏会随纸张明暗自动切换液态玻璃镀膜。',
            '当用户轻点正文中央区域时，顶部标题胶囊与底部进度条会沿用与照片幻灯片、视频播放器一致的缓动曲线淡出模糊，只留下页面底端一行极轻的章节名与百分比提示。',
            '向右或向左翻页时，引擎会后台静默预读下一章节的 XHTML 资源，确保翻至章末跨章时几乎感受不到网络延迟；阅读进度则以精确的 CFI 定位定时写入本地 SQLite。',
            '点击正文中的上标脚注标记，会在底部弹出轻量悬浮卡片直接展示注释原文，无需跳转离开当前阅读位置，阅毕轻点即可收起。',
            '如需查看作者、出版社、文件大小或下载原文件，只需按下快捷键 I 或点击底栏信息按钮，即可在右侧液态玻璃抽屉中完整查阅，不再弹出冗长的中间详情框。',
            '对于多卷连载作品或合集，侧边栏同样提供卷次切换入口，每一卷独立记录阅读百分比与断点位置，下次点击封面即可直接回到上次读到的那一行。',
            '夜深阅读或平板横屏阅读时，内置的 WakeLock 防熄屏开关会自动保持屏幕常亮，关闭阅读器或切换后台时立即释放系统锁，兼顾沉浸感与续航表现。',
            '第二屏内容从此处自然流向右侧栏位，展示真实双栏对开书页的均衡视觉重心。每一页左右双栏对称排布，行距均匀、页眉页脚留白克制，仿佛将一本装帧精良的精装书平摊在桌面上。',
            '江南市镇的水网自宋元以来便串联起丝绸、书坊与漕运。清晨河埠石阶微湿，乌篷船贴着白墙黛瓦缓缓驶过，船桨划开细碎涟漪，岸边早茶铺已升起袅袅水汽。',
            '书坊雕版工匠讲究字口利落、墨色匀净。梨木与枣木经数载阴干，反字刻成之后先刷淡墨试印，再校勘行款与边栏，方能批量刷印成册，行销南北各府。',
            '数字时代的电子书排版虽不再依赖雕版与铅字，但对行长、字距、行高与留白的敬畏从未改变。过宽的栏宽会让视线回行困难，过窄的页边距则会令文字显得局促。',
            '当浏览器窗口从 1440px 拉伸到更宽的超宽屏时，限制单栏最大宽度在 780px 以内，既能充分利用屏幕双栏面积，又保证每一栏文字保持舒展易读的节奏。',
            '翻至下一页时，页面过渡动画沿用 Folio Stage 统一的缓动曲线；如果在系统偏好中开启了减少动态效果，阅读器会自动切换为瞬时翻页，避免多余晃动。',
            '目录抽屉与书内检索共用右侧液态玻璃滑出层。无论是跳转长篇史籍的任意一卷，还是查找某个典故或地名，都不必离开当前阅读舞台，阅毕按 Esc 即可无缝回到正文。',
            '除了纯文字章节外，带有插图、表格与脚注的精排 EPUB 同样会自动约束图片最大宽度，防止超宽插图撑破双栏边界，确保图文混排依旧整齐克制。',
            '本段之后本章仍将延续至下一对开页，方便你在本机测试左右翻页、底部进度条拖拽以及退出重进后的 CFI 精确断点续读效果。',
            '黄昏时分灯火初上，桥畔茶馆收起竹帘，河面映出暖黄光影。切换至 Sepia 暖纸或 Night 夜间主题，纸面色温随之柔和过渡，适合长时间夜读。',
          ]
        : [
            `Reading ${title} by ${author} demonstrates Folio EPUB streaming with instant chapter delivery and refined book typography.`,
            'Rather than downloading an entire archive upfront, Folio indexes the ZIP central directory on the server and streams individual XHTML sections, stylesheets, images, and embedded fonts on demand.',
            'On wide desktop viewports, the paginator arranges text into balanced two-column spreads that mirror an open hardcover volume; on phones and narrow windows, it adapts cleanly into a single focused column.',
            'Line height defaults to 1.75 with optical margin breathing room, strict punctuation line-breaking, and automatic micro-spacing between CJK ideographs, numerals, and Latin words.',
            'Four curated paper themes — Paper, Sepia, Sage, and Night — harmonize the reading canvas with translucent liquid-glass chrome that shares the exact springs, rim lighting, and idle hide choreography of Folio Lightbox and Cinema Player.',
            'Clicking the center of the page fades all controls out of the way, leaving only a whisper-quiet chapter title and completion percentage tucked neatly near the lower edge.',
            'Background section prefetching warms the upcoming chapter before you reach the final column, keeping cross-chapter page turns responsive even over mobile connections.',
            'Reading locations persist automatically to SQLite using canonical fragment identifiers (CFI) so reopening a book restores your exact paragraph without visual layout flash.',
            'Footnotes open in a lightweight floating card over the bottom edge instead of wrenching you to the end of the chapter, preserving focus during dense historical or technical reading.',
            'Press I or tap the Info button in the bottom dock to inspect full publication metadata, switch volumes, or download the original archive directly from the right-hand glass drawer.',
            'As prose continues naturally into the right-hand column, both halves of the viewport balance like an open physical book spread — generous top and bottom margins keep the floating glass chrome completely clear of chapter headings.',
            'Across centuries of bookmaking, classical page proportions relied on deliberate ratios between type size, leading, column measure, and outer frame. Good digital typography respects those same physical ergonomics.',
            'In Rome, papyrus scrolls gradually yielded to the bound codex precisely because readers needed random access: flipping quickly between passages, marking references, and carrying multi-chapter works in one compact volume.',
            'Modern CSS multi-column pagination inside foliate-js brings that tactile codex rhythm to the browser without forcing slow JavaScript line-breaking loops or memory-hungry full-document DOM trees.',
            'Try tapping the bottom scrubber rail or dragging its knob smoothly across chapter tick marks. Each tick corresponds to the exact byte-weighted position of a chapter inside the EPUB spine.',
            'Open the Typography menu with key A to switch live between Serif, Sans, and Publisher typefaces, adjust font size or line spacing, or toggle between two-column spreads and continuous vertical scrolling.',
            'When reading late at night, switch to Night theme for low-glare obsidian paper paired with dark frosted glass chrome, or choose warm Sepia for daytime sessions that soften harsh monitor white.',
            'If a chapter contains embedded figures, maps, or diagrams, max-width containment ensures illustrations scale cleanly inside their column without ever breaking spread alignment.',
            'Search across every chapter directly inside the right glass drawer by pressing slash (/), then click any highlighted excerpt to jump directly to its exact CFI anchor.',
            'This extended first chapter spans multiple spreads so you can inspect two-column balance, animated page turns, idle chrome fading, and exact resume restoration right on your local Folio instance.',
          ],
      footnote: isZh
        ? '注释 1：本段内容由 Folio 服务端 ZIP 目录索引按偏移实时解压直出。'
        : 'Footnote 1: Served directly via Folio range-indexed EPUB entry streaming.',
    },
    {
      id: 'ch2',
      href: 'ch2.xhtml',
      title: isZh ? '第二章 远航与视界' : 'Chapter 2: Horizons',
      paragraphs: isZh
        ? [
            '第二章用于验证目录跳转、跨章进度刻度以及书内全文检索定位能力。你可以在右侧抽屉的 Search 标签中搜索「星盘」或「子午线」，点击命中片段即可瞬间定位高亮。',
            '在长篇历史与传记阅读中，清晰的章节层级尤为重要。底部胶囊进度条上方的细小刻度线对应全书各章节权重，拖拽滑块即可快速浏览整本书的推进节奏。',
            '除传统翻页模式外，排版浮层还支持一键切换为连续滚动模式、调整字号大小、切换衬线与无衬线字体、调节行距松紧以及开关两端对齐。',
            '所有排版偏好均会保存在浏览器本地存储中，下次打开任意 EPUB 或 PDF 图书都会延续你最顺手的纸张色温与阅读尺度。',
            '检索测试关键词：星盘、子午线纪年与江南水路。',
            '无论是在 27 寸桌面显示器上双栏精读，还是在通勤途中的手机屏幕上单手轻触翻页，Folio 都力求让内容本身成为舞台上唯一的主角。',
          ]
        : [
            'In the second chapter, typography themes, dual-column spreads, table-of-contents navigation, and CFI progress restoration stay synchronized across desktop and mobile devices.',
            'Chapter tick marks along the bottom scrubber rail reflect the relative weight of every spine section, making long non-fiction volumes effortless to survey at a glance.',
            'Switch freely between paginated spreads and continuous scroll flow from the Typography popover, or tune typeface, font size, line height, and paragraph justification live.',
            'Searchable passage keyword: astrolabe meridian chronicle.',
            'All preferences persist locally while per-volume reading progress syncs back to Folio SQLite so every device picks up right where you paused.',
          ],
      footnote: null,
    },
    {
      id: 'ch3',
      href: 'ch3.xhtml',
      title: isZh ? '第三章 跋与索引' : 'Chapter 3: Epilogue',
      paragraphs: isZh
        ? [
            '第三章作为收束章节，验证末章到达 100% 进度时的状态展示与边界翻页保护。',
            '在 Folio 的设计哲学里，阅读器不应被多余的中间详情页阻隔：在书架看到想读的书，点下去就应当直接展开书页，把时间留给文字本身。',
          ]
        : [
            'The closing chapter verifies end-of-book boundary handling and clean 100% progress reporting.',
            'With zero intermediate modals between the bookshelf and the page, opening any title drops you straight into reading while keeping full metadata one tap away in the glass info rail.',
          ],
      footnote: null,
    },
  ];

  const navItems = resolvedChapters
    .map((ch) => `        <li><a href="${ch.href}">${ch.title}</a></li>`)
    .join('\n');
  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>Contents</title></head>
  <body>
    <nav epub:type="toc" id="toc">
      <h1>${isZh ? '目录' : 'Contents'}</h1>
      <ol>
${navItems}
      </ol>
    </nav>
  </body>
</html>`;

  const chapterFiles = resolvedChapters.map((ch) => {
    const bodyParagraphs = ch.paragraphs
      .map((p, idx) =>
        idx === 0 && ch.footnote
          ? `    <p>${p}<a epub:type="noteref" href="#fn1">1</a></p>`
          : `    <p>${p}</p>`,
      )
      .join('\n');
    const aside = ch.footnote
      ? `\n    <aside epub:type="footnote" id="fn1"><p>${ch.footnote}</p></aside>`
      : '';
    return {
      name: `OEBPS/${ch.href}`,
      data: `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>${ch.title}</title></head>
  <body>
    <h1>${ch.title}</h1>
${bodyParagraphs}${aside}
  </body>
</html>`,
    };
  });

  const manifestChapters = resolvedChapters
    .map(
      (ch) =>
        `    <item id="${ch.id}" href="${ch.href}" media-type="application/xhtml+xml"/>`,
    )
    .join('\n');
  const spineChapters = resolvedChapters
    .map((ch) => `    <itemref idref="${ch.id}"/>`)
    .join('\n');

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:folio:${encodeURIComponent(title)}</dc:identifier>
    <dc:title>${title}</dc:title>
    <dc:creator>${author}</dc:creator>
    <dc:publisher>${publisher}</dc:publisher>
    <dc:language>${language}</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${manifestChapters}
    <item id="cover-img" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>
  </manifest>
  <spine>
${spineChapters}
  </spine>
</package>`;
  return buildStoredZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: containerXml },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/nav.xhtml', data: navXhtml },
    ...chapterFiles,
    { name: 'OEBPS/images/cover.jpg', data: coverJpeg },
  ]);
}

async function seedBooksFixture(rootDir, photoPool) {
  await fs.mkdir(rootDir, { recursive: true });
  await fs.writeFile(
    path.join(rootDir, 'README.md'),
    '# Synthetic Books Fixture\n',
  );

  const mockPdf = buildSyntheticPdf([
    'Folio Synthetic PDF - Page 1: Introduction to Visual Archives',
    'Folio Synthetic PDF - Page 2: Streaming Range 206 Partial Content',
    'Folio Synthetic PDF - Page 3: Virtualized Retina Canvas Rendering',
    'Folio Synthetic PDF - Page 4: Offline CMap & Standard Fonts Support',
    'Folio Synthetic PDF - Page 5: Margin Trimming & Dual-Page Spreads',
    'Folio Synthetic PDF - Page 6: Persistent SQLite Page Resume',
  ]);

  const zhBookDir = path.join(rootDir, '历史与传记', '01 江南风物志');
  await fs.mkdir(zhBookDir, { recursive: true });
  await fs.writeFile(
    path.join(zhBookDir, '01 江南风物志.epub'),
    buildSyntheticEpub({
      title: '江南风物志：水路、市镇与风雅日常',
      author: '林清远',
      publisher: '合成古籍出版社',
      language: 'zh-CN',
      coverJpeg: photoPool[3 % photoPool.length],
    }),
  );
  await fs.writeFile(
    path.join(zhBookDir, 'cover.jpg'),
    photoPool[4 % photoPool.length],
  );

  const romeDir = path.join(rootDir, 'History', 'Ancient Rome');
  await fs.mkdir(romeDir, { recursive: true });
  await fs.writeFile(
    path.join(romeDir, 'Ancient Rome.epub'),
    buildSyntheticEpub({
      title: 'The Rise of Ancient Rome',
      author: 'Marcus Aurelius',
      publisher: 'Classical Press',
      language: 'en',
      coverJpeg: photoPool[0],
    }),
  );
  await fs.writeFile(path.join(romeDir, 'cover.jpg'), photoPool[1]);

  const chronDir = path.join(rootDir, 'History', 'World Chronicles (3 Vols)');
  await fs.mkdir(chronDir, { recursive: true });
  await fs.writeFile(path.join(chronDir, 'Vol.01 Early Era.pdf'), mockPdf);
  await fs.writeFile(path.join(chronDir, 'Vol.02 Middle Era.pdf'), mockPdf);
  await fs.writeFile(path.join(chronDir, 'Vol.03 Modern Era.pdf'), mockPdf);

  const silkDir = path.join(rootDir, 'History', 'Silk Road Notes');
  await fs.mkdir(silkDir, { recursive: true });
  await fs.writeFile(path.join(silkDir, 'Silk Road Notes.pdf'), mockPdf);

  const quantumDir = path.join(rootDir, 'Science', 'Quantum Primer');
  await fs.mkdir(quantumDir, { recursive: true });
  await fs.writeFile(
    path.join(quantumDir, 'Quantum Primer.epub'),
    buildSyntheticEpub({
      title: 'Quantum Primer for Curious Minds',
      author: 'Dr. Clara Lin',
      publisher: 'Folio Science',
      language: 'en',
      coverJpeg: photoPool[2 % photoPool.length],
    }),
  );

  const comicDir = path.join(rootDir, 'Comics', 'Star Runner');
  await fs.mkdir(comicDir, { recursive: true });
  await fs.writeFile(path.join(comicDir, 'Vol.01.pdf'), mockPdf);
  await fs.writeFile(path.join(comicDir, 'Vol.02.pdf'), mockPdf);
  await fs.writeFile(path.join(comicDir, 'cover.png'), fixturePng(320));
}

async function seedLearningFixture(rootDir, photoPool, sampleMp4) {
  const sampleMp3 = path.join(rootDir, '.sample-radio.mp3');
  await fs.mkdir(rootDir, { recursive: true });
  await createSampleMp3(sampleMp3, 8);
  const mp3Buf = await fs.readFile(sampleMp3);
  await fs.rm(sampleMp3, { force: true });

  const mockPdf = Buffer.from(
    '%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n',
  );
  const mockZip = buildStoredZip([
    { name: 'starter.txt', data: 'Starter exercise assets\n' },
  ]);

  // Courses (Contract E1)
  const typoDir = path.join(rootDir, 'courses', 'Intro to Typography');
  await fs.mkdir(typoDir, { recursive: true });
  await fs.copyFile(sampleMp4, path.join(typoDir, '01_Foundations.mp4'));
  await fs.writeFile(path.join(typoDir, '01_Foundations.pdf'), mockPdf);
  await fs.copyFile(sampleMp4, path.join(typoDir, '02_Grid_Systems.mp4'));
  await fs.writeFile(path.join(typoDir, '02_Grid_Systems.pdf'), mockPdf);
  await fs.writeFile(
    path.join(typoDir, 'cover.jpg'),
    photoPool[3 % photoPool.length],
  );

  const workshopDir = path.join(rootDir, 'courses', 'Video Editing Workshop');
  await fs.mkdir(path.join(workshopDir, '01_Basics'), { recursive: true });
  await fs.mkdir(path.join(workshopDir, '02_Color_Grading'), {
    recursive: true,
  });
  await fs.copyFile(
    sampleMp4,
    path.join(workshopDir, '01_Basics', '01_Interface.mp4'),
  );
  await fs.copyFile(
    sampleMp4,
    path.join(workshopDir, '01_Basics', '02_Cutting.mp4'),
  );
  await fs.writeFile(
    path.join(workshopDir, '01_Basics', 'Assets.zip'),
    mockZip,
  );
  await fs.copyFile(
    sampleMp4,
    path.join(workshopDir, '02_Color_Grading', '01_Color_Wheels.mp4'),
  );
  await fs.writeFile(
    path.join(workshopDir, '02_Color_Grading', 'Slides.pdf'),
    mockPdf,
  );

  // Radio (Contract E2)
  const techDir = path.join(rootDir, 'audio', 'Tech Weekly Brief');
  await fs.mkdir(techDir, { recursive: true });
  await fs.writeFile(path.join(techDir, '01_AI_Chips.mp3'), mp3Buf);
  await fs.writeFile(path.join(techDir, '01_AI_Chips.pdf'), mockPdf);
  await fs.writeFile(path.join(techDir, '02_Cloud_Costs.mp3'), mp3Buf);
  await fs.writeFile(path.join(techDir, '02_Cloud_Costs.pdf'), mockPdf);
  await fs.writeFile(
    path.join(techDir, 'cover.jpg'),
    photoPool[4 % photoPool.length],
  );

  const clubDir = path.join(rootDir, 'audio', 'Classic Reading Club');
  await fs.mkdir(path.join(clubDir, '2024'), { recursive: true });
  await fs.mkdir(path.join(clubDir, '2025'), { recursive: true });
  await fs.writeFile(
    path.join(clubDir, '2024', '0712_Urban_History.mp3'),
    mp3Buf,
  );
  await fs.writeFile(
    path.join(clubDir, '2024', '0712_Urban_History.png'),
    fixturePng(420),
  );
  await fs.writeFile(
    path.join(clubDir, '2024', '0801_Ocean_Trade.mp3'),
    mp3Buf,
  );
  await fs.writeFile(
    path.join(clubDir, '2024', '0801_Ocean_Trade.jpg'),
    photoPool[5 % photoPool.length],
  );
  await fs.writeFile(
    path.join(clubDir, '2025', '0101_New_Beginnings.mp3'),
    mp3Buf,
  );
  await fs.writeFile(
    path.join(clubDir, '2025', '0101_New_Beginnings.pdf'),
    mockPdf,
  );
}

async function createSampleMkv(srcMp4, dstMkv) {
  try {
    await execFileAsync(process.env.FFMPEG_BIN || 'ffmpeg', [
      '-y',
      '-i',
      srcMp4,
      '-c',
      'copy',
      '-f',
      'matroska',
      dstMkv,
    ]);
  } catch {
    await fs.writeFile(dstMkv, 'mock-mkv-fallback');
  }
}

const SAMPLE_BILINGUAL_SRT = `1
00:00:00,400 --> 00:00:03,800
欢迎来到 Folio 液态玻璃影院
Welcome to Folio Liquid Glass Theater

2
00:00:04,000 --> 00:00:07,800
零视频转码直出 · 实时光学磨砂折射
Zero-copy remux with real-time optical refraction
`;

async function seedFixture() {
  if (shouldReset) await fs.rm(fixtureRoot, { recursive: true, force: true });
  const exists = await fs
    .access(markerFile)
    .then(() => true)
    .catch(() => false);
  if (exists) return false;

  console.log('Fetching free studio stock photography into local cache…');
  const photoPool = await fetchFreePhotos();
  console.log(`Loaded ${photoPool.length} real stock photographs.`);

  await fs.mkdir(mediaRoot, { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  // Enable a second neutral series (Portfolio Series) via DATA_DIR/series.json.
  await fs.writeFile(
    path.join(dataDir, 'series.json'),
    JSON.stringify(
      {
        series: [
          {
            id: 'portfolio',
            name: 'Portfolio Series',
            enabled: true,
            adapter: 'generic',
            sources: [
              { dir: 'Portfolio-A', kind: 'photo', group: 'Series A' },
              { dir: 'Portfolio-B', kind: 'photo', group: 'Series B' },
            ],
            photoPattern: '^No\\.?(?<number>\\d+)\\s*[_ -]?\\s*(?<model>.+)$',
            videoPattern: '^(?<model>.+?)(?:[ _-](?<number>\\d+))?$',
          },
        ],
      },
      null,
      2,
    ),
  );

  const featuredSubjects = [
    {
      name: 'Clara Lin',
      sets: 10,
      group: 'Studio-Editorial',
      base: 2300,
      images: 14,
    },
    {
      name: 'Hannah Park',
      sets: 8,
      group: 'Studio-Editorial',
      base: 2240,
      images: 12,
    },
    {
      name: 'Elena Vance',
      sets: 6,
      group: 'Studio-Portrait',
      base: 1980,
      images: 10,
    },
    {
      name: 'Sora Takahashi',
      sets: 7,
      group: 'Studio-Editorial',
      base: 2150,
      images: 10,
    },
    {
      name: 'Maya Sato',
      sets: 5,
      group: 'Studio-Outdoor',
      base: 1620,
      images: 8,
    },
    {
      name: 'Nora Chen',
      sets: 4,
      group: 'Studio-Portrait',
      base: 1410,
      images: 8,
    },
    {
      name: 'Audrey Bell',
      sets: 5,
      group: 'Studio-Editorial',
      base: 2050,
      images: 8,
    },
    {
      name: 'Grace Wu',
      sets: 4,
      group: 'Studio-Outdoor',
      base: 1120,
      images: 6,
    },
    {
      name: 'Iris Laurent',
      sets: 3,
      group: 'Studio-Portrait',
      base: 1320,
      images: 6,
    },
    {
      name: 'Chloe Kim',
      sets: 4,
      group: 'Studio-Editorial',
      base: 1860,
      images: 8,
    },
    {
      name: '林晚',
      sets: 4,
      group: 'Studio-Outdoor',
      base: 1740,
      images: 8,
    },
    {
      name: '苏瑾',
      sets: 3,
      group: 'Studio-Portrait',
      base: 1510,
      images: 6,
    },
    {
      name: '顾清',
      sets: 3,
      group: 'Studio-Editorial',
      base: 1920,
      images: 6,
    },
    {
      name: '沈念',
      sets: 3,
      group: 'Studio-Outdoor',
      base: 1280,
      images: 6,
    },
    {
      name: 'Alice Zhou',
      sets: 3,
      group: 'Studio-Portrait',
      base: 1480,
      images: 6,
    },
    {
      name: 'Bella Ross',
      sets: 2,
      group: 'Studio-Editorial',
      base: 2010,
      images: 6,
    },
    {
      name: 'Diana Cho',
      sets: 2,
      group: 'Studio-Portrait',
      base: 1770,
      images: 6,
    },
    {
      name: 'Fiona Hale',
      sets: 2,
      group: 'Studio-Outdoor',
      base: 1390,
      images: 5,
    },
    {
      name: 'Julia Reed',
      sets: 2,
      group: 'Studio-Editorial',
      base: 2110,
      images: 5,
    },
    {
      name: 'Kira Sato',
      sets: 2,
      group: 'Studio-Portrait',
      base: 1690,
      images: 5,
    },
    {
      name: 'Luna Park',
      sets: 2,
      group: 'Studio-Outdoor',
      base: 1440,
      images: 5,
    },
    {
      name: 'Olivia Hart',
      sets: 2,
      group: 'Studio-Editorial',
      base: 2190,
      images: 5,
    },
    {
      name: 'Zoe Lin',
      sets: 2,
      group: 'Studio-Portrait',
      base: 1830,
      images: 5,
    },
  ];

  let photoIdx = 0;
  for (const subject of featuredSubjects) {
    for (let s = 0; s < subject.sets; s++) {
      const no = subject.base + s * 3;
      const folder = path.join(
        mediaRoot,
        subject.group,
        `No.${no} ${subject.name}`,
      );
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(
        path.join(folder, 'cover.jpg'),
        photoPool[photoIdx++ % photoPool.length],
      );
      for (let i = 1; i < subject.images; i++) {
        await fs.writeFile(
          path.join(folder, `${String(i).padStart(2, '0')}.jpg`),
          photoPool[(photoIdx + i) % photoPool.length],
        );
      }
    }
  }

  // Special editorial session + Lookbook samplers.
  const specialDir = path.join(
    mediaRoot,
    'Studio-Portrait',
    'Editorial Elena Vance - Daylight Garden',
  );
  await fs.mkdir(specialDir, { recursive: true });
  for (let i = 0; i < 6; i++)
    await fs.writeFile(
      path.join(
        specialDir,
        i === 0 ? 'cover.jpg' : `${String(i).padStart(2, '0')}.jpg`,
      ),
      photoPool[(photoIdx + i) % photoPool.length],
    );

  for (const [date, vol] of [
    ['2024-08-05', '118'],
    ['2025-03-14', '124'],
    ['2026-06-21', '132'],
  ]) {
    const freeDir = path.join(
      mediaRoot,
      'Studio-Lookbook',
      `${date} Lookbook Vol.${vol} 8Pics`,
    );
    await fs.mkdir(freeDir, { recursive: true });
    for (let i = 1; i <= 8; i++)
      await fs.writeFile(
        path.join(freeDir, `${String(i).padStart(2, '0')}.jpg`),
        photoPool[(photoIdx + i) % photoPool.length],
      );
  }

  // Extra studio sessions so total exceeds 100 and exercises pagination UI.
  const extraGroups = ['Studio-Editorial', 'Studio-Portrait', 'Studio-Outdoor'];
  for (let i = 1; i <= 85; i++) {
    const prefix = String.fromCharCode(65 + (i % 26));
    const folder = path.join(
      mediaRoot,
      extraGroups[i % extraGroups.length],
      `No.${300 + i} ${prefix}Session${String(i).padStart(2, '0')}`,
    );
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(
      path.join(folder, 'cover.jpg'),
      photoPool[i % photoPool.length],
    );
    await fs.writeFile(
      path.join(folder, '01.jpg'),
      photoPool[(i + 7) % photoPool.length],
    );
  }

  // Studio films (playable MP4 + WMV fallback).
  const videoDir = path.join(mediaRoot, 'Studio-Film');
  await fs.mkdir(videoDir, { recursive: true });
  const sampleMp4 = path.join(videoDir, 'HD892 Hannah Park.mp4');
  await createSampleMp4(sampleMp4);
  for (const name of [
    'HD901 Clara Lin 4K.mp4',
    'HD902 Clara Lin.mp4',
    'HD624 Audrey Bell 4K.mp4',
    'BTS No.001 Clara Lin.mp4',
  ]) {
    await fs.copyFile(sampleMp4, path.join(videoDir, name));
  }
  await fs.writeFile(
    path.join(videoDir, 'HD1301 Clara Lin.wmv'),
    'mock-wmv-data',
  );
  await fs.writeFile(path.join(videoDir, 'Maya09024.wmv'), 'mock-wmv-data');

  // Second series (Portfolio Series) sessions — overlapping cross-series models + dedicated studies.
  for (const [group, no, name] of [
    ['Portfolio-A', 5102, 'Clara Lin'],
    ['Portfolio-A', 5110, 'Clara Lin'],
    ['Portfolio-A', 5118, 'Hannah Park'],
    ['Portfolio-A', 5126, 'Audrey Bell'],
    ['Portfolio-B', 5134, 'Elena Vance'],
    ['Portfolio-B', 5144, 'Maya Chen'],
    ['Portfolio-B', 5152, 'Series Study 01'],
    ['Portfolio-B', 5162, 'Series Study 02'],
  ]) {
    const dir = path.join(mediaRoot, group, `No.${no} ${name}`);
    await fs.mkdir(dir, { recursive: true });
    for (let i = 0; i < 8; i++)
      await fs.writeFile(
        path.join(
          dir,
          i === 0 ? 'cover.jpg' : `${String(i).padStart(2, '0')}.jpg`,
        ),
        photoPool[(no + i) % photoPool.length],
      );
  }

  // Multi-root Cinema synthetic archive mirroring Contract A (movie/education/children) & Contract B (tv).
  await seedCinemaFixture(moviesRoot, sampleMp4);

  // Multi-year Timeline synthetic archive mirroring Contract C (year -> event -> photos/live/raw/videos).
  await seedTimelineFixture(timelineRoot, photoPool, sampleMp4);

  // Books Contract D + Learning (Courses Contract E1 / Radio Contract E2) fixtures.
  await seedBooksFixture(booksRoot, photoPool);
  await seedLearningFixture(learningRoot, photoPool, sampleMp4);

  await fs.writeFile(markerFile, `${new Date().toISOString()}\n`);
  return true;
}

function buildSyntheticCr3(jpegBytes) {
  const box = (type, payload) => {
    const out = Buffer.alloc(8 + payload.length);
    out.writeUInt32BE(out.length, 0);
    out.write(type, 4, 4, 'ascii');
    payload.copy(out, 8);
    return out;
  };
  const ftyp = box(
    'ftyp',
    Buffer.from('crx \x00\x00\x00\x01crx isom', 'latin1'),
  );
  const prvw = box('PRVW', Buffer.concat([Buffer.alloc(16), jpegBytes]));
  const uuid = box(
    'uuid',
    Buffer.concat([
      Buffer.from('85c0b687820f11e08111f4ce462b6a48', 'hex'),
      prvw,
    ]),
  );
  return Buffer.concat([ftyp, box('moov', uuid)]);
}

async function seedTimelineFixture(rootDir, photoPool, sampleMp4) {
  await fs.mkdir(rootDir, { recursive: true });
  // Non-year dirs that Contract C must ignore
  await fs.mkdir(path.join(rootDir, 'Lightroom', 'Previews'), {
    recursive: true,
  });
  await fs.writeFile(
    path.join(rootDir, 'Lightroom', 'Catalog.lrcat'),
    'mock-lightroom',
  );

  let idx = 0;
  const nextPhoto = () => photoPool[idx++ % photoPool.length];

  // 2003: Date-only folder
  const ev2003 = path.join(rootDir, '2003', '2003-06-13');
  await fs.mkdir(ev2003, { recursive: true });
  for (let i = 1; i <= 5; i++) {
    await fs.writeFile(
      path.join(ev2003, `DSC_${String(i).padStart(4, '0')}.JPG`),
      nextPhoto(),
    );
  }

  // 2016: Non-date folder (iPhone) with Live Photos + standalone video
  const ev2016 = path.join(rootDir, '2016', 'iPhone');
  await fs.mkdir(ev2016, { recursive: true });
  for (let i = 1; i <= 6; i++) {
    const stem = `IMG_${String(1000 + i)}`;
    await fs.writeFile(path.join(ev2016, `${stem}.JPG`), nextPhoto());
    if (i <= 2) {
      await fs.copyFile(sampleMp4, path.join(ev2016, `${stem}.MOV`));
    }
  }
  await fs.copyFile(sampleMp4, path.join(ev2016, 'CLIP_2016.MP4'));

  // 2021: Named event with photos, Live Photos, companion RAW+XMP, ignored Originals/, GoPro video
  const ev2021 = path.join(rootDir, '2021', '2021-01-24 City Museum');
  await fs.mkdir(path.join(ev2021, 'raw'), { recursive: true });
  await fs.mkdir(path.join(ev2021, 'Originals'), { recursive: true });
  await fs.mkdir(path.join(ev2021, 'GoPro'), { recursive: true });
  for (let i = 1; i <= 10; i++) {
    const stem = `IMG_${String(2000 + i)}`;
    const jpg = nextPhoto();
    await fs.writeFile(path.join(ev2021, `${stem}.JPG`), jpg);
    if (i <= 2) {
      await fs.copyFile(sampleMp4, path.join(ev2021, `${stem}.MOV`));
    }
    if (i <= 4) {
      await fs.writeFile(
        path.join(ev2021, 'raw', `${stem}.CR3`),
        buildSyntheticCr3(jpg),
      );
      await fs.writeFile(
        path.join(ev2021, 'raw', `${stem}.xmp`),
        '<x:xmpmeta/>',
      );
    }
  }
  await fs.writeFile(
    path.join(ev2021, 'Originals', 'IMG_2001.JPG'),
    nextPhoto(),
  );
  await fs.copyFile(sampleMp4, path.join(ev2021, 'GoPro', 'GX010001.MP4'));

  // 2023: Autumn Walk mixed event
  const ev2023 = path.join(rootDir, '2023', '2023-10-18 Autumn Botanical Walk');
  await fs.mkdir(path.join(ev2023, 'raw'), { recursive: true });
  for (let i = 1; i <= 8; i++) {
    const stem = `DSC_${String(3000 + i)}`;
    const jpg = nextPhoto();
    await fs.writeFile(path.join(ev2023, `${stem}.JPG`), jpg);
    if (i % 2 === 0) {
      await fs.writeFile(
        path.join(ev2023, 'raw', `${stem}.CR3`),
        buildSyntheticCr3(jpg),
      );
    }
  }

  // 2024: Pure RAW event (only raw/*.CR3 with embedded JPEG previews)
  const ev2024 = path.join(rootDir, '2024', '2024-06-26 Studio Session');
  await fs.mkdir(path.join(ev2024, 'raw'), { recursive: true });
  for (let i = 1; i <= 6; i++) {
    const stem = `RAW_${String(i).padStart(4, '0')}`;
    await fs.writeFile(
      path.join(ev2024, 'raw', `${stem}.CR3`),
      buildSyntheticCr3(nextPhoto()),
    );
  }
}

async function seedCinemaFixture(rootDir, sampleMp4) {
  const movieDir = path.join(rootDir, 'movie');
  const tvDir = path.join(rootDir, 'tv');
  const eduDir = path.join(rootDir, 'education');
  const childrenDir = path.join(rootDir, 'children');
  await Promise.all([
    fs.mkdir(movieDir, { recursive: true }),
    fs.mkdir(tvDir, { recursive: true }),
    fs.mkdir(eduDir, { recursive: true }),
    fs.mkdir(childrenDir, { recursive: true }),
  ]);

  const sampleMkv = path.join(rootDir, '.sample-cinema.mkv');
  await createSampleMkv(sampleMp4, sampleMkv);

  // Orphan subtitle at movie/ root to verify Contract A ignores non-folder files cleanly.
  await fs.writeFile(
    path.join(movieDir, 'orphan.srt'),
    '1\n00:00:01,000 --> 00:00:02,000\nOrphan\n',
  );

  const featuredMovies = [
    {
      dir: '004 蝙蝠侠：黑暗骑士 The Dark Knight (2008) 4K HDR',
      files: ['The.Dark.Knight.2008.2160p.UHD.BluRay.HDR.x265.DTS-HD.mp4'],
      subs: ['The.Dark.Knight.2008.chs.eng.srt'],
      playable: true,
      nfo: `<?xml version="1.0" encoding="UTF-8"?><movie><title>蝙蝠侠：黑暗骑士</title><originaltitle>The Dark Knight</originaltitle><year>2008</year><genre>Action</genre><genre>Crime</genre><plot>Batman raises the stakes in his war on crime with Lt. Jim Gordon and District Attorney Harvey Dent.</plot></movie>`,
    },
    {
      dir: '星际穿越 Interstellar (2014) 4K IMAX',
      files: ['Interstellar.2014.2160p.UHD.BluRay.x265.mp4'],
      subs: ['Interstellar.2014.chs.eng.ass', 'Interstellar.2014.en.srt'],
      playable: true,
      nfo: `<?xml version="1.0" encoding="UTF-8"?><movie><title>星际穿越</title><originaltitle>Interstellar</originaltitle><year>2014</year><genre>Sci-Fi</genre><genre>Drama</genre><plot>A team of explorers travel through a wormhole in space in an attempt to ensure humanity's survival.</plot></movie>`,
    },
    {
      dir: 'Django Unchained 被解救的姜戈 (2012) 1080p',
      files: ['Django.Unchained.2012.1080p.BluRay.x264.mkv'],
      subs: ['Django.Unchained.2012.zh.srt'],
    },
    {
      dir: '007.Casino.Royale.2006.2160p.4K.DoVi.HDR10+',
      files: ['007.Casino.Royale.2006.2160p.DoVi.HDR10+.HEVC.TrueHD.Atmos.mkv'],
      subs: ['007.Casino.Royale.2006.chs.eng.srt'],
    },
    {
      dir: '古墓丽影：源起之战(2018) 4K DV',
      files: ['Tomb.Raider.2018.2160p.DV.HEVC.mkv'],
      subs: ['Subs/Tomb.Raider.2018.zh.ass'],
    },
    {
      dir: '千与千寻 Spirited Away (2001) 1080p',
      files: ['Spirited.Away.2001.1080p.BluRay.mp4'],
      subs: ['Spirited.Away.2001.chs.eng.ass'],
      playable: true,
    },
    {
      dir: '1917 (2019) 4K HDR10',
      files: ['1917.2019.2160p.HDR10.x265.Atmos.mkv'],
      subs: ['1917.2019.zh.srt'],
    },
    {
      dir: '127小时 127 Hours (2010) 1080p',
      files: ['127.Hours.2010.1080p.BluRay.mkv'],
      subs: [],
    },
    {
      dir: '沙丘2 Dune Part Two (2024) 4K DoVi',
      files: ['Dune.Part.Two.2024.2160p.DoVi.HEVC.TrueHD.Atmos.mkv'],
      subs: ['Dune.Part.Two.2024.chs.eng.srt'],
    },
    {
      dir: '奥本海默 Oppenheimer (2023) 4K HDR',
      files: ['Oppenheimer.2023.2160p.UHD.HDR.HEVC.mkv'],
      subs: ['Oppenheimer.2023.chs.eng.ass'],
    },
    {
      dir: '指环王1 60FPS (2001)',
      files: [
        '指环王1.Part1.1080p.60fps.mkv',
        '指环王1.Part2.1080p.60fps.mkv',
        '指环王1.Part3.1080p.60fps.mkv',
      ],
      subs: [
        '指环王1.Part1.zh.ass',
        '指环王1.Part2.zh.ass',
        '指环王1.Part3.zh.ass',
      ],
    },
    {
      dir: '教父三部曲 The Godfather Trilogy (1972) 4K HDR',
      files: [
        'The.Godfather.1972.2160p.HDR.mkv',
        'The.Godfather.Part.II.1974.2160p.HDR.mkv',
        'The.Godfather.Part.III.1990.2160p.HDR.mkv',
      ],
      subs: ['The.Godfather.1972.chs.eng.srt'],
    },
    {
      dir: '霸王别姬 Farewell My Concubine (1993) 2K',
      files: ['Farewell.My.Concubine.1993.1440p.Remastered.mkv'],
      subs: ['Farewell.My.Concubine.1993.chs.eng.srt'],
    },
    {
      dir: '重庆森林 Chungking Express (1994) 1080p',
      files: ['Chungking.Express.1994.1080p.mkv'],
      subs: ['Chungking.Express.1994.en.srt'],
    },
    {
      dir: '无间道 Infernal Affairs (2002) 720p',
      files: ['Infernal.Affairs.2002.720p.rmvb'],
      subs: [],
    },
    {
      dir: '黑客帝国 The Matrix (1999) 4K DV',
      files: ['The.Matrix.1999.2160p.DV.HEVC.mkv'],
      subs: ['The.Matrix.1999.chs.eng.srt'],
    },
    {
      dir: '盗梦空间 Inception (2010) 4K HDR',
      files: ['Inception.2010.2160p.HDR.x265.mkv'],
      subs: ['Inception.2010.zh.srt'],
    },
    {
      dir: '寄生虫 Parasite (2019) 1080p',
      files: ['Parasite.2019.1080p.BluRay.mkv'],
      subs: ['Parasite.2019.chs.eng.ass'],
    },
    {
      dir: '海上钢琴师 The Legend of 1900 (1998) 1080p',
      files: ['The.Legend.of.1900.1998.1080p.mkv'],
      subs: ['The.Legend.of.1900.1998.zh.srt'],
    },
    {
      dir: '公民凯恩 Citizen Kane (1941) 720p',
      files: ['Citizen.Kane.1941.720p.avi'],
      subs: [],
    },
  ];

  for (const m of featuredMovies) {
    const dir = path.join(movieDir, m.dir);
    await fs.mkdir(dir, { recursive: true });
    for (const f of m.files) {
      const target = path.join(dir, f);
      if (f.endsWith('.mp4')) {
        await fs.copyFile(sampleMp4, target);
      } else if (f.endsWith('.mkv')) {
        await fs.copyFile(sampleMkv, target);
      } else {
        await fs.writeFile(target, `mock-video-${f}`);
      }
    }
    for (const s of m.subs) {
      const subTarget = path.join(dir, s);
      await fs.mkdir(path.dirname(subTarget), { recursive: true });
      await fs.writeFile(subTarget, SAMPLE_BILINGUAL_SRT);
    }
    if (m.nfo) {
      await fs.writeFile(path.join(dir, 'movie.nfo'), m.nfo);
    }
  }

  // Generate 92 additional realistic bilingual movie folders so total > 110 and exercises dynamic pagination.
  const catalogSeeds = [
    ['阿甘正传', 'Forrest Gump', 1994, '1080p', 'mkv', 'chs.eng.srt'],
    [
      '肖申克的救赎',
      'The Shawshank Redemption',
      1994,
      '4K',
      'mkv',
      'chs.eng.ass',
    ],
    [
      '布达佩斯大饭店',
      'The Grand Budapest Hotel',
      2014,
      '1080p',
      'mp4',
      'zh.srt',
    ],
    ['银翼杀手2049', 'Blade Runner 2049', 2017, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['疯狂的麦克斯4', 'Mad Max Fury Road', 2015, '4K.DV', 'mkv', 'zh.ass'],
    ['头号玩家', 'Ready Player One', 2018, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['绿皮书', 'Green Book', 2018, '1080p', 'mp4', 'zh.srt'],
    ['寻梦环游记', 'Coco', 2017, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['花样年华', 'In the Mood for Love', 2000, '4K', 'mkv', 'en.srt'],
    ['春光乍泄', 'Happy Together', 1997, '1080p', 'mkv', ''],
    ['大话西游之大圣娶亲', 'A Chinese Odyssey', 1995, '1080p', 'mp4', 'zh.srt'],
    [
      '流浪地球2',
      'The Wandering Earth II',
      2023,
      '4K.HDR10',
      'mkv',
      'chs.eng.ass',
    ],
    ['哪吒之魔童降世', 'Ne Zha', 2019, '4K', 'mp4', 'zh.srt'],
    ['长安三万里', 'Chang An', 2023, '4K', 'mp4', ''],
    [
      '风之谷',
      'Nausicaa of the Valley of the Wind',
      1984,
      '1080p',
      'mkv',
      'zh.ass',
    ],
    ['幽灵公主', 'Princess Mononoke', 1997, '1080p', 'mkv', 'chs.eng.srt'],
    ['红猪', 'Porco Rosso', 1992, '720p', 'mkv', 'zh.srt'],
    ['天空之城', 'Castle in the Sky', 1986, '1080p', 'mkv', 'zh.ass'],
    ['星际迷航', 'Star Trek', 2009, '1080p', 'mkv', 'en.srt'],
    ['火星救援', 'The Martian', 2015, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['降临', 'Arrival', 2016, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['搏击俱乐部', 'Fight Club', 1999, '1080p', 'mkv', 'zh.srt'],
    ['七宗罪', 'Se7en', 1995, '4K', 'mkv', 'chs.eng.srt'],
    ['沉默的羔羊', 'The Silence of the Lambs', 1991, '1080p', 'mkv', 'zh.srt'],
    ['美丽心灵', 'A Beautiful Mind', 2001, '1080p', 'mp4', ''],
    ['楚门的世界', 'The Truman Show', 1998, '4K', 'mkv', 'chs.eng.srt'],
    ['辛德勒的名单', 'Schindlers List', 1993, '4K.HDR', 'mkv', 'zh.srt'],
    [
      '拯救大兵瑞恩',
      'Saving Private Ryan',
      1998,
      '4K.DV',
      'mkv',
      'chs.eng.srt',
    ],
    ['罗马假日', 'Roman Holiday', 1953, '1080p', 'mkv', 'zh.srt'],
    ['十二怒汉', '12 Angry Men', 1957, '1080p', 'mkv', 'en.srt'],
    ['乱世佳人', 'Gone with the Wind', 1939, '720p', 'avi', ''],
    [
      '2001太空漫游',
      '2001 A Space Odyssey',
      1968,
      '4K.HDR',
      'mkv',
      'chs.eng.srt',
    ],
    ['发条橙', 'A Clockwork Orange', 1971, '4K', 'mkv', 'zh.srt'],
    ['异形', 'Alien', 1979, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['终结者2', 'Terminator 2 Judgment Day', 1991, '4K', 'mkv', 'zh.srt'],
    ['侏罗纪公园', 'Jurassic Park', 1993, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['泰坦尼克号', 'Titanic', 1997, '4K.DV', 'mkv', 'chs.eng.ass'],
    ['阿凡达', 'Avatar', 2009, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['爆裂鼓手', 'Whiplash', 2014, '4K', 'mkv', 'zh.srt'],
    ['爱乐之城', 'La La Land', 2016, '4K.HDR', 'mkv', 'chs.eng.srt'],
    ['利刃出鞘', 'Knives Out', 2019, '4K.DV', 'mkv', 'chs.eng.srt'],
    [
      '瞬息全宇宙',
      'Everything Everywhere All at Once',
      2022,
      '4K.DV',
      'mkv',
      'chs.eng.ass',
    ],
    ['坠落的审判', 'Anatomy of a Fall', 2023, '1080p', 'mkv', 'zh.srt'],
    ['机器人之梦', 'Robot Dreams', 2023, '1080p', 'mp4', ''],
    ['完美的日子', 'Perfect Days', 2023, '1080p', 'mkv', 'chs.eng.srt'],
    [
      '卧虎藏龙',
      'Crouching Tiger Hidden Dragon',
      2000,
      '4K.HDR',
      'mkv',
      'chs.eng.srt',
    ],
  ];

  for (let i = 0; i < 92; i++) {
    const seed = catalogSeeds[i % catalogSeeds.length];
    const suffix =
      i >= catalogSeeds.length
        ? ` 典藏版 ${Math.floor(i / catalogSeeds.length) + 1}`
        : '';
    const year = Math.min(2026, seed[2] + (i >= catalogSeeds.length ? 2 : 0));
    const folderName = `${seed[0]}${suffix} ${seed[1]} (${year}) ${seed[3].replace('.', ' ')}`;
    const dir = path.join(movieDir, folderName);
    await fs.mkdir(dir, { recursive: true });
    const base = `${seed[1].replace(/\s+/g, '.')}.${year}.${seed[3]}`;
    await fs.writeFile(
      path.join(dir, `${base}.${seed[4]}`),
      `mock-cinema-${i}-${'x'.repeat(256 + (i % 9) * 128)}`,
    );
    if (seed[5]) {
      await fs.writeFile(
        path.join(dir, `${base}.${seed[5]}`),
        '1\n00:00:01,000 --> 00:00:02,000\nSub\n',
      );
    }
  }

  // Contract B: tv/ (3-layer <Show>/<Season>/<Episodes>)
  const tvShows = [
    {
      dir: 'Friends 老友记 (1994)',
      seasons: {
        S01: [
          ['Friends.S01E01.The.Pilot.1080p.mkv', 'Friends.S01E01.chs.eng.srt'],
          ['Friends.S01E02.1080p.mkv', 'Friends.S01E02.chs.eng.srt'],
          ['Friends.S01E03.1080p.mkv', 'Friends.S01E03.chs.eng.srt'],
        ],
        S02: [
          ['Friends.S02E01.1080p.mkv', 'Friends.S02E01.zh.ass'],
          ['Friends.S02E02.1080p.mkv', 'Friends.S02E02.zh.ass'],
        ],
        Specials: [['Friends.S00E01.The.Reunion.1080p.mp4', '', true]],
      },
    },
    {
      dir: 'Altered Carbon 碳变 (2018) 4K DV',
      seasons: {
        S01: [
          [
            'Altered.Carbon.S01E01.2160p.DV.HEVC.mkv',
            'Altered.Carbon.S01E01.chs.eng.ass',
          ],
          [
            'Altered.Carbon.S01E02.2160p.DV.HEVC.mkv',
            'Altered.Carbon.S01E02.chs.eng.ass',
          ],
          ['Altered.Carbon.S01E03.2160p.DV.HEVC.mkv', ''],
        ],
        S02: [
          [
            'Altered.Carbon.S02E01.2160p.DV.HEVC.mkv',
            'Altered.Carbon.S02E01.zh.srt',
          ],
        ],
      },
    },
    {
      dir: '高岭之花 Takane no Hana (2018)',
      seasons: {
        S01: [
          ['Takane.no.Hana.S01E01.1080p.mkv', 'Takane.no.Hana.S01E01.zh.srt'],
          ['Takane.no.Hana.S01E02.1080p.mkv', 'Takane.no.Hana.S01E02.zh.srt'],
          ['Takane.no.Hana.S01E03.1080p.mkv', 'Takane.no.Hana.S01E03.zh.srt'],
        ],
      },
    },
    {
      dir: 'Yes Minister 是，大臣 (1980)',
      seasons: {
        S01: [
          ['Yes.Minister.S01E01.720p.mkv', 'Yes.Minister.S01E01.chs.eng.srt'],
          ['Yes.Minister.S01E02.720p.mkv', 'Yes.Minister.S01E02.chs.eng.srt'],
        ],
        S02: [
          ['Yes.Minister.S02E01.720p.mkv', 'Yes.Minister.S02E01.chs.eng.srt'],
        ],
        S03: [
          ['Yes.Minister.S03E01.720p.mkv', 'Yes.Minister.S03E01.chs.eng.srt'],
        ],
      },
    },
    {
      dir: '漫长的季节 The Long Season (2023) 4K',
      seasons: {
        S01: [
          ['漫长的季节.S01E01.2160p.mp4', '', true],
          ['漫长的季节.S01E02.2160p.mp4', ''],
          ['漫长的季节.S01E03.2160p.mp4', ''],
        ],
      },
    },
    {
      dir: '切尔诺贝利 Chernobyl (2019) 4K HDR',
      seasons: {
        S01: [
          ['Chernobyl.S01E01.2160p.HDR.mkv', 'Chernobyl.S01E01.chs.eng.srt'],
          ['Chernobyl.S01E02.2160p.HDR.mkv', 'Chernobyl.S01E02.chs.eng.srt'],
          ['Chernobyl.S01E03.2160p.HDR.mkv', 'Chernobyl.S01E03.chs.eng.srt'],
          ['Chernobyl.S01E04.2160p.HDR.mkv', 'Chernobyl.S01E04.chs.eng.srt'],
          ['Chernobyl.S01E05.2160p.HDR.mkv', 'Chernobyl.S01E05.chs.eng.srt'],
        ],
      },
    },
  ];

  for (const show of tvShows) {
    for (const [seasonName, episodes] of Object.entries(show.seasons)) {
      const sDir = path.join(tvDir, show.dir, seasonName);
      await fs.mkdir(sDir, { recursive: true });
      for (const [file, sub] of episodes) {
        if (file.endsWith('.mp4')) {
          await fs.copyFile(sampleMp4, path.join(sDir, file));
        } else if (file.endsWith('.mkv')) {
          await fs.copyFile(sampleMkv, path.join(sDir, file));
        } else {
          await fs.writeFile(path.join(sDir, file), `mock-tv-${file}`);
        }
        if (sub) {
          await fs.writeFile(path.join(sDir, sub), SAMPLE_BILINGUAL_SRT);
        }
      }
    }
  }
  await fs.rm(sampleMkv, { force: true }).catch(() => {});

  // Contract A: education/
  const eduItems = [
    {
      dir: 'BBC 地球脉动 Planet Earth II (2016) 4K HDR',
      files: [
        'EP01.Islands.2160p.HDR.mkv',
        'EP02.Mountains.2160p.HDR.mkv',
        'EP03.Jungles.2160p.HDR.mkv',
      ],
      subs: ['EP01.Islands.chs.eng.ass', 'EP02.Mountains.chs.eng.ass'],
    },
    {
      dir: '何以中国 (2023) 4K',
      files: [
        '何以中国.E01.秦汉.2160p.mp4',
        '何以中国.E02.摇篮.2160p.mp4',
        '何以中国.E03.星斗.2160p.mp4',
      ],
      subs: [],
      playableFirst: true,
    },
    {
      dir: '木鱼水心 史记精讲',
      files: [
        '01.项羽本纪.1080p.mp4',
        '02.高祖本纪.1080p.mp4',
        '03.淮阴侯列传.1080p.mp4',
        '04.刺客列传.1080p.mp4',
      ],
      subs: [],
      playableFirst: true,
    },
    {
      dir: '蓝色星球 Blue Planet II (2017) 4K HDR',
      files: [
        'Blue.Planet.II.E01.2160p.HDR.mkv',
        'Blue.Planet.II.E02.2160p.HDR.mkv',
      ],
      subs: ['Blue.Planet.II.E01.chs.eng.srt'],
    },
    {
      dir: '河西走廊 Hexi Corridor (2015) 1080p',
      files: ['河西走廊.E01.使者.1080p.mp4', '河西走廊.E02.通道.1080p.mp4'],
      subs: ['河西走廊.E01.zh.srt'],
    },
  ];
  for (const item of eduItems) {
    const dir = path.join(eduDir, item.dir);
    await fs.mkdir(dir, { recursive: true });
    for (let i = 0; i < item.files.length; i++) {
      const target = path.join(dir, item.files[i]);
      if (item.playableFirst && i === 0) await fs.copyFile(sampleMp4, target);
      else await fs.writeFile(target, `mock-edu-${item.files[i]}`);
    }
    for (const s of item.subs) {
      await fs.writeFile(
        path.join(dir, s),
        '1\n00:00:01,000 --> 00:00:02,000\nSub\n',
      );
    }
  }

  // Contract A: children/
  const childrenItems = [
    {
      dir: 'Kurzgesagt In a Nutshell 科普合集',
      files: [
        '01.The.Egg.1080p.mp4',
        '02.Black.Holes.1080p.mp4',
        '03.Immune.System.1080p.mp4',
      ],
      subs: ['01.The.Egg.en.srt', '01.The.Egg.zh.srt'],
      playableFirst: true,
    },
    {
      dir: '格林童话动画合集 (2019)',
      files: ['01.小红帽.1080p.mp4', '02.灰姑娘.1080p.mp4'],
      subs: [],
    },
    {
      dir: '熊出没之探险日记 (2020)',
      files: [
        'E01.出发.1080p.mp4',
        'E02.森林奇遇.1080p.mp4',
        'E03.萤火虫.1080p.mp4',
      ],
      subs: [],
    },
    {
      dir: '疯狂动物城 Zootopia (2016) 4K HDR',
      files: ['Zootopia.2016.2160p.HDR.mkv'],
      subs: ['Zootopia.2016.chs.eng.srt'],
    },
    {
      dir: '龙猫 My Neighbor Totoro (1988) 1080p',
      files: ['My.Neighbor.Totoro.1988.1080p.mkv'],
      subs: ['My.Neighbor.Totoro.1988.zh.ass'],
    },
  ];
  for (const item of childrenItems) {
    const dir = path.join(childrenDir, item.dir);
    await fs.mkdir(dir, { recursive: true });
    for (let i = 0; i < item.files.length; i++) {
      const target = path.join(dir, item.files[i]);
      if (item.playableFirst && i === 0) await fs.copyFile(sampleMp4, target);
      else await fs.writeFile(target, `mock-children-${item.files[i]}`);
    }
    for (const s of item.subs) {
      await fs.writeFile(
        path.join(dir, s),
        '1\n00:00:01,000 --> 00:00:02,000\nSub\n',
      );
    }
  }
}

const seeded = await seedFixture();
if (seedOnly) {
  console.log(`Local fixture ready at ${fixtureRoot} (seeded=${seeded})`);
  process.exit(0);
}

const devEmail = process.env.DEV_USER_EMAIL || 'owner@folio.studio';
const server = await createApp({
  mediaRoot,
  dataDir,
  dist: path.join(root, 'dist'),
  devUser: {
    name:
      process.env.DEV_USER_NAME ||
      (process.env.DEV_USER_EMAIL ? undefined : 'Studio Owner'),
    email: devEmail,
    avatar:
      process.env.DEV_USER_AVATAR ||
      (process.env.DEV_USER_EMAIL
        ? undefined
        : 'https://picsum.photos/id/64/160/160'),
  },
});
server.folio.repo.setSeriesEnabled('portfolio', true);
if (seeded || !server.folio.repo.getRoot('movies')) {
  server.folio.repo.upsertRoot({
    id: 'movies',
    name: 'Cinema Volume',
    path: moviesRoot,
  });
  for (const lib of [
    {
      id: 'movies',
      name: 'Movies',
      uiPreset: 'movie',
      dir: 'movie',
      kind: 'cinema_folder',
      group: 'Movies',
    },
    {
      id: 'tv',
      name: 'TV',
      uiPreset: 'tv',
      dir: 'tv',
      kind: 'cinema_tv',
      group: 'TV',
    },
    {
      id: 'education',
      name: 'Education',
      uiPreset: 'education',
      dir: 'education',
      kind: 'cinema_folder',
      group: 'Education',
    },
    {
      id: 'children',
      name: 'Children',
      uiPreset: 'children',
      dir: 'children',
      kind: 'cinema_folder',
      group: 'Children',
    },
  ]) {
    server.folio.repo.upsertSeries({
      id: lib.id,
      name: lib.name,
      domain: 'cinema',
      uiPreset: lib.uiPreset,
      rootId: 'movies',
      adapter: 'cinema',
      enabled: true,
      sources: [{ dir: lib.dir, kind: lib.kind, group: lib.group }],
    });
  }
}
if (seeded || !server.folio.repo.getRoot('timeline')) {
  server.folio.repo.upsertRoot({
    id: 'timeline',
    name: 'Timeline Volume',
    path: timelineRoot,
  });
  server.folio.repo.upsertSeries({
    id: 'timeline',
    name: 'Photo Timeline',
    domain: 'timeline',
    uiPreset: 'timeline',
    rootId: 'timeline',
    adapter: 'timeline',
    enabled: true,
    sources: [{ dir: '.', kind: 'timeline_year', group: 'Timeline' }],
  });
}
if (seeded || !server.folio.repo.getRoot('books')) {
  server.folio.repo.upsertRoot({
    id: 'books',
    name: 'Books',
    path: booksRoot,
  });
  server.folio.repo.upsertSeries({
    id: 'books',
    name: 'Books',
    domain: 'books',
    uiPreset: 'books',
    rootId: 'books',
    adapter: 'books',
    enabled: true,
    sources: [{ dir: '.', kind: 'books', group: 'Books' }],
  });
}
if (seeded || !server.folio.repo.getRoot('learning')) {
  server.folio.repo.upsertRoot({
    id: 'learning',
    name: 'Learning',
    path: learningRoot,
  });
  server.folio.repo.upsertSeries({
    id: 'courses',
    name: 'Courses',
    domain: 'courses',
    uiPreset: 'courses',
    rootId: 'learning',
    adapter: 'courses',
    enabled: true,
    sources: [{ dir: 'courses', kind: 'courses', group: 'Courses' }],
  });
  server.folio.repo.upsertSeries({
    id: 'radio',
    name: 'Radio',
    domain: 'radio',
    uiPreset: 'radio',
    rootId: 'learning',
    adapter: 'radio',
    enabled: true,
    sources: [{ dir: 'audio', kind: 'radio', group: 'Radio' }],
  });
}
if (
  seeded ||
  server.folio.repo.listAlbums().total === 0 ||
  server.folio.repo.listCinemaTitles().total === 0 ||
  server.folio.repo.listTimelineEvents().total === 0 ||
  server.folio.repo.listBooks().total === 0
) {
  await server.folio.refresh();
}

// Seed synthetic cached Cinema posters, backdrops & rich metadata for local preview
{
  const repo = server.folio.repo;
  const metaSummary = repo.getMetadataSummary();
  if (metaSummary.total > 0 && metaSummary.matched === 0) {
    const cacheRoot = path.join(dataDir, 'cache', 'artwork');
    const cachedPhotos = [];
    for (const [id] of PHOTO_SPECS) {
      const p = path.join(photoCacheDir, `${id}.jpg`);
      try {
        const buf = await fs.readFile(p);
        if (buf.length > 1000) cachedPhotos.push(buf);
      } catch {
        // Skip uncached photo.
      }
    }
    const writeCachedArt = async (size, key, buf) => {
      const rel = `${size}/${key.slice(0, 2)}/${key}.jpg`;
      const full = path.join(cacheRoot, rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, buf);
      return rel;
    };
    if (cachedPhotos.length >= 6) {
      const allMovies = repo.listCinemaTitles({
        seriesId: 'movies',
        page: 1,
        pageSize: 30,
      }).items;
      const sampleMeta = [
        {
          match: '黑暗骑士',
          tmdbId: 155,
          imdbId: 'tt0468569',
          rating: 8.5,
          voteCount: 32400,
          runtimeMin: 152,
          releaseDate: '2008-07-16',
          tagline: 'Why so serious?',
          overview:
            '高谭市迎来最危险的犯罪天才“小丑”，蝙蝠侠与戈登局长、检察官哈维·丹特必须在秩序与混乱之间做出残酷抉择。',
          genres: ['剧情', '动作', '犯罪'],
          directors: ['Christopher Nolan'],
          cast: [
            { id: 1, name: 'Christian Bale', character: 'Bruce Wayne' },
            { id: 2, name: 'Heath Ledger', character: 'Joker' },
            { id: 3, name: 'Aaron Eckhart', character: 'Harvey Dent' },
          ],
          collectionName: '黑暗骑士三部曲',
        },
        {
          match: '星际穿越',
          tmdbId: 157336,
          imdbId: 'tt0816692',
          rating: 8.7,
          voteCount: 35600,
          runtimeMin: 169,
          releaseDate: '2014-11-05',
          tagline: 'Mankind was born on Earth. It was never meant to die here.',
          overview:
            '近未来地球生态濒临崩溃，前宇航员库珀穿越虫洞跨越星系，为人类寻找新的宜居家园。',
          genres: ['科幻', '冒险', '剧情'],
          directors: ['Christopher Nolan'],
          cast: [
            { id: 4, name: 'Matthew McConaughey', character: 'Cooper' },
            { id: 5, name: 'Anne Hathaway', character: 'Brand' },
          ],
          collectionName: null,
        },
      ];
      let idx = 0;
      for (const t of allMovies.slice(0, 12)) {
        const preset = sampleMeta.find(
          (m) => t.title.includes(m.match) || t.rawName.includes(m.match),
        );
        if (idx === 4 && !preset) {
          // Leave one realistic needs_review conflict example for Fix Match preview
          repo.recordTitleMatchAttempt(t.id, {
            matchStatus: 'needs_review',
            matchScore: 0.72,
            matchReason: {
              code: 'year_conflict',
              conflictNote: `Year mismatch: folder ${t.year || 2001} vs TMDB 2018`,
            },
            candidates: [
              {
                tmdbId: 1995,
                mediaType: 'movie',
                title: t.title,
                originalTitle: t.originalTitle || t.title,
                year: t.year || 2001,
                overview: 'Original theatrical release matching folder year.',
                voteAverage: 7.4,
                voteCount: 4100,
                score: 0.74,
              },
              {
                tmdbId: 338970,
                mediaType: 'movie',
                title: `${t.title} (Reboot)`,
                originalTitle: `${t.originalTitle || t.title} Reboot`,
                year: 2018,
                overview: 'Modern reboot with conflicting release year.',
                voteAverage: 6.4,
                voteCount: 7800,
                score: 0.71,
                yearConflict: true,
                conflictNote: `Year mismatch: folder ${t.year || 2001} vs TMDB 2018`,
              },
            ],
          });
          idx++;
          continue;
        }
        const pKey = await writeCachedArt(
          'w500',
          `dev-p-${t.id}`,
          cachedPhotos[idx % cachedPhotos.length],
        );
        const bKey = await writeCachedArt(
          'w1280',
          `dev-b-${t.id}`,
          cachedPhotos[(idx + 1) % cachedPhotos.length],
        );
        repo.applyTitleMetadata(t.id, {
          title: t.title,
          originalTitle: t.originalTitle,
          year: t.year,
          overview:
            preset?.overview ||
            `Locally cached preview synopsis for ${t.title}.`,
          tagline: preset?.tagline || '',
          rating: preset?.rating ?? Number((7.2 + (idx % 16) * 0.1).toFixed(1)),
          voteCount: preset?.voteCount ?? 1200 + idx * 350,
          runtimeMin: preset?.runtimeMin ?? 118 + (idx % 40),
          releaseDate:
            preset?.releaseDate || (t.year ? `${t.year}-05-15` : null),
          originalLang: 'en',
          genres: preset?.genres || ['剧情', '冒险'],
          directors: preset?.directors || ['Studio Director'],
          cast: preset?.cast || [],
          collectionName: preset?.collectionName ?? null,
          tmdbId: preset?.tmdbId ?? 90000 + idx,
          tmdbMediaType: 'movie',
          imdbId: preset?.imdbId || null,
          posterPath: `/dev-p-${t.id}.jpg`,
          posterCacheKey: pKey,
          backdropPath: `/dev-b-${t.id}.jpg`,
          backdropCacheKey: bKey,
          matchStatus: 'matched',
          matchScore: 0.96,
          metadataSource: 'tmdb',
          expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
        });
        idx++;
      }

      // Enrich TV shows + cached episode stills
      const allTv = repo.listCinemaTitles({
        seriesId: 'tv',
        page: 1,
        pageSize: 10,
      }).items;
      for (const show of allTv.slice(0, 4)) {
        const pKey = await writeCachedArt(
          'w500',
          `dev-tv-p-${show.id}`,
          cachedPhotos[idx % cachedPhotos.length],
        );
        const bKey = await writeCachedArt(
          'w1280',
          `dev-tv-b-${show.id}`,
          cachedPhotos[(idx + 2) % cachedPhotos.length],
        );
        repo.applyTitleMetadata(show.id, {
          title: show.title,
          originalTitle: show.originalTitle,
          year: show.year || 2019,
          overview: `高分剧集《${show.title}》本地缓存简介与海报预览。`,
          rating: Number((8.2 + (idx % 9) * 0.1).toFixed(1)),
          voteCount: 6400 + idx * 400,
          runtimeMin: 45,
          genres: ['剧情', '悬疑'],
          directors: ['Series Creator'],
          tmdbId: 80000 + idx,
          tmdbMediaType: 'tv',
          posterPath: `/dev-tv-p-${show.id}.jpg`,
          posterCacheKey: pKey,
          backdropPath: `/dev-tv-b-${show.id}.jpg`,
          backdropCacheKey: bKey,
          matchStatus: 'matched',
          matchScore: 0.95,
          metadataSource: 'tmdb',
          expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
        });
        const stillKey = await writeCachedArt(
          'w300',
          `dev-tv-ep-${show.id}-1`,
          cachedPhotos[(idx + 3) % cachedPhotos.length],
        );
        repo.applyEpisodeMetadata(show.id, 1, 1, {
          name: '序幕：风起之时',
          overview: '第一季开篇剧集，本地缓存剧照与中文简介预览。',
          airDate: `${show.year || 2019}-09-22`,
          runtimeMin: 46,
          voteAverage: 8.6,
          stillPath: `/dev-tv-ep-${show.id}-1.jpg`,
          stillCacheKey: stillKey,
        });
        idx++;
      }
    }
  }
}
await new Promise((resolve) => server.listen(port, host, resolve));
console.log(
  `Folio local dev listening on http://${host}:${port} (Caddy: https://folio.dev.hexly.ai, fixture: ${fixtureRoot})`,
);
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => server.close(() => process.exit(0)));
