import {
  SeriesAdapter,
  validVideo,
  videoExtension,
  cleanModel,
} from './adapter.mjs';

const photoNumber = /^No\.\s*(\d+)[\s_.-]*(.*)$/i;
const regionSuffix = /^(.+?)\s+(?:中國|台灣|香港)(?:.*)$/u;
const phaseSuffix = /\s+第[一二三四五六七八九十\d]+期$/u;

function photoSubject(raw) {
  let value = cleanModel(raw);
  if (regionSuffix.test(value)) value = value.replace(regionSuffix, '$1');
  value = value.replace(phaseSuffix, '').trim();
  return value;
}

const lookbookPattern =
  /^(\d{4}-\d{2}-\d{2})\s+(?:Lookbook|Free download)\s+Vol\.(\d+)\s+(\d+)\s*Pics$/i;
const specialEditorial =
  /^(?:Atelier|Editorial)\s+(.+?)\s*(?:[-–—]\s*.+|\s+(?:Outdoor|Couture|Garden|Studio))$/iu;
const videoNumber = /\bNo\.\s*(\d+)\s+(.+)$/i;
const trailingDate = /(?<=[A-Za-z])\d{2,6}$/;

function videoSubject(raw) {
  let value = cleanModel(raw)
    .replace(/(?:\s+|_)4K$/i, '')
    .replace(/\s*\[.*?\]\s*$/g, '')
    .replace(/\s*[-–—]\s*$/, '');
  value = value.replace(/\s*\[.*?\]/g, '').trim();
  if (/^(?:HD|MD)\d*\s*/i.test(value))
    value = value.replace(/^(?:HD|MD)\d*\s*/i, '');
  if (/^[^\s]+\s+\d{4}$/u.test(value)) value = value.replace(/\s+\d{4}$/, '');
  value = value.replace(/(?<=\d)\*$/, '').replace(trailingDate, '');
  return value.trim();
}

export class StudioSeriesAdapter extends SeriesAdapter {
  parsePhotoSet(source, dirName) {
    if (source.kind === 'video') return null;
    if (source.kind === 'free') {
      const match = lookbookPattern.exec(dirName);
      if (match)
        return {
          model: 'Lookbook Sampler',
          key: 'lookbook-sampler',
          number: Number(match[2]),
          title: dirName,
          date: match[1],
          free: true,
        };
    }
    if (/^\d{4}-\d{2}-\d{2}\s+(?:Lookbook|Free download)/i.test(dirName))
      return null;
    const standard = photoNumber.exec(dirName);
    if (standard) {
      const model = photoSubject(standard[2]);
      return model
        ? { model, number: Number(standard[1]), title: dirName }
        : null;
    }
    const outdoor = specialEditorial.exec(dirName);
    if (outdoor)
      return {
        model: cleanModel(outdoor[1]),
        number: null,
        title: dirName,
      };
    return null;
  }

  parseVideoFile(source, fileName) {
    if (!validVideo(fileName)) return null;
    const stem = fileName.replace(videoExtension, '');
    if (/^(?:BTS|花絮)\s+/iu.test(stem)) {
      const m = videoNumber.exec(stem);
      if (m)
        return {
          model: videoSubject(m[2]),
          number: Number(m[1]),
          title: stem,
        };
    }
    const hd = /^HD(\d+)\s*(.+)$/i.exec(stem);
    if (hd)
      return {
        model: videoSubject(hd[2]),
        number: Number(hd[1]),
        title: stem,
      };
    const model = videoSubject(stem);
    return model ? { model, number: null, title: stem } : null;
  }
}
