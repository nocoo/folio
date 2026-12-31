import { SeriesAdapter, validVideo, videoExtension } from './adapter.mjs';
export class GenericSeriesAdapter extends SeriesAdapter {
  pattern(key) {
    const pattern = this.config[key];
    return pattern ? new RegExp(pattern, 'iu') : null;
  }
  parsePhotoSet(source, dirName) {
    const m = this.pattern('photoPattern')?.exec(dirName);
    if (!m) return null;
    const model = m.groups?.model || m[2] || '';
    const n = m.groups?.number || m[1];
    return model
      ? { model, number: n ? Number(n) : null, title: dirName }
      : null;
  }
  parseVideoFile(source, fileName) {
    if (!validVideo(fileName)) return null;
    const name = fileName.replace(videoExtension, '');
    const m = this.pattern('videoPattern')?.exec(name);
    if (!m) return { model: name, number: null, title: name };
    const model = m.groups?.model || m[1] || name;
    const n = m.groups?.number || m[2];
    return { model, number: n ? Number(n) : null, title: name };
  }
}
