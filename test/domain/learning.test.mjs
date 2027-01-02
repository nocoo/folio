import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import { openRepository } from '../../server/domain/db.mjs';
import { scan } from '../../server/domain/scanner.mjs';
import { fixturePng } from '../../scripts/icons.mjs';

test('Contract E1 Courses and Contract E2 Radio scanners reuse Cinema schema, match attachments, skip TMDB, and support Continue Listening', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-learning-'));
  const mediaRoot = path.join(temp, 'default-media');
  const learningRoot = path.join(temp, 'learning');
  const dataDir = path.join(temp, 'data');

  try {
    await fs.mkdir(mediaRoot, { recursive: true });
    await fs.mkdir(dataDir, { recursive: true });

    // Contract E1 Courses
    const course1 = path.join(learningRoot, 'courses', 'Intro to Typography');
    await fs.mkdir(course1, { recursive: true });
    await fs.writeFile(path.join(course1, '01_Foundations.mp4'), 'mp4-a');
    await fs.writeFile(path.join(course1, '01_Foundations.pdf'), '%PDF-a');
    await fs.writeFile(path.join(course1, '02_Grid_Systems.mp4'), 'mp4-b');
    await fs.writeFile(path.join(course1, 'cover.jpg'), fixturePng(64));

    const course2 = path.join(
      learningRoot,
      'courses',
      'Video Editing Workshop',
    );
    await fs.mkdir(path.join(course2, '01_Basics'), { recursive: true });
    await fs.mkdir(path.join(course2, '02_Color_Grading'), { recursive: true });
    await fs.mkdir(path.join(course2, '02_Color_Grading', 'deep_nested'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(course2, '01_Basics', '01_Interface.mp4'),
      'mp4-c',
    );
    await fs.writeFile(
      path.join(course2, '01_Basics', '02_Cutting.mp4'),
      'mp4-c2',
    );
    await fs.writeFile(path.join(course2, '01_Basics', 'Assets.zip'), 'PKzip');
    await fs.writeFile(
      path.join(course2, '02_Color_Grading', '01_Color_Wheels.mp4'),
      'mp4-d',
    );
    await fs.writeFile(
      path.join(course2, '02_Color_Grading', 'Slides.pdf'),
      '%PDF-slides',
    );
    // Depth > 2 must be ignored
    await fs.writeFile(
      path.join(course2, '02_Color_Grading', 'deep_nested', 'Ignored.mp4'),
      'ignored',
    );

    // Contract E2 Radio
    const radio1 = path.join(learningRoot, 'audio', 'Tech Weekly Brief');
    await fs.mkdir(radio1, { recursive: true });
    await fs.writeFile(path.join(radio1, '01_AI_Chips.mp3'), 'mp3-1');
    await fs.writeFile(path.join(radio1, '01_AI_Chips.pdf'), '%PDF-tx1');
    await fs.writeFile(path.join(radio1, '02_Cloud_Costs.flac'), 'flac-2');
    await fs.writeFile(path.join(radio1, 'cover.jpg'), fixturePng(64));

    const radio2 = path.join(learningRoot, 'audio', 'Classic Reading Club');
    await fs.mkdir(path.join(radio2, '2024'), { recursive: true });
    await fs.mkdir(path.join(radio2, '2025'), { recursive: true });
    await fs.writeFile(
      path.join(radio2, '2024', '0712_Urban_History.mp3'),
      'mp3-3',
    );
    await fs.writeFile(
      path.join(radio2, '2024', '0712_Urban_History.png'),
      fixturePng(32),
    );
    await fs.writeFile(
      path.join(radio2, '2025', '0101_New_Beginnings.m4a'),
      'm4a-4',
    );
    await fs.writeFile(
      path.join(radio2, '2025', '0101_New_Beginnings.pdf'),
      '%PDF-tx2',
    );

    const repo = openRepository(path.join(dataDir, 'folio.db'));
    try {
      repo.upsertRoot({ id: 'learning', name: 'Learning', path: learningRoot });
      repo.upsertSeries({
        id: 'courses',
        name: 'Courses',
        domain: 'courses',
        uiPreset: 'courses',
        rootId: 'learning',
        adapter: 'courses',
        enabled: true,
        sources: [{ dir: 'courses', kind: 'courses', group: 'Courses' }],
      });
      repo.upsertSeries({
        id: 'radio',
        name: 'Radio',
        domain: 'radio',
        uiPreset: 'radio',
        rootId: 'learning',
        adapter: 'radio',
        enabled: true,
        sources: [{ dir: 'audio', kind: 'radio', group: 'Radio' }],
      });

      await scan({
        repo,
        mediaRoot,
        dataDir,
      });

      // Verify Courses
      const courses = repo.listCinemaTitles({ seriesId: 'courses' });
      expect(courses.total).toBe(2);
      const workshop = courses.items.find(
        (t) => t.title === 'Video Editing Workshop',
      );
      expect(workshop.kind).toBe('show');
      expect(workshop.seasonCount).toBe(2);
      expect(workshop.itemCount).toBe(3);

      const workshopDetail = repo.getCinemaTitle(workshop.id);
      expect(workshopDetail.seasons.map((s) => s.title)).toEqual([
        '01_Basics',
        '02_Color_Grading',
      ]);
      expect(workshopDetail.attachments.map((a) => a.filename)).toEqual([
        'Assets.zip',
        'Slides.pdf',
      ]);

      const typo = courses.items.find((t) => t.title === 'Intro to Typography');
      const typoDetail = repo.getCinemaTitle(typo.id);
      const lesson1 = typoDetail.items.find(
        (it) => it.filename === '01_Foundations.mp4',
      );
      expect(lesson1.attachments.map((a) => a.filename)).toEqual([
        '01_Foundations.pdf',
      ]);
      expect(typoDetail.title.posterUrl).toBeTruthy();

      // Verify Radio
      const shows = repo.listCinemaTitles({ seriesId: 'radio' });
      expect(shows.total).toBe(2);
      const club = shows.items.find((t) => t.title === 'Classic Reading Club');
      expect(club.kind).toBe('show');
      expect(club.seasonCount).toBe(2);
      const clubDetail = repo.getCinemaTitle(club.id);
      expect(clubDetail.seasons.map((s) => s.title)).toEqual(['2024', '2025']);
      const ep1 = clubDetail.items.find(
        (it) => it.filename === '0712_Urban_History.mp3',
      );
      expect(ep1.webPlayable).toBe(true);
      expect(ep1.attachments.map((a) => a.filename)).toEqual([
        '0712_Urban_History.png',
      ]);

      // Continue listening
      repo.setWatchProgress(ep1.id, {
        positionSec: 42,
        durationSec: 120,
        completed: false,
      });
      const cont = repo.listContinueListening('radio', 8);
      expect(cont.length).toBe(1);
      expect(cont[0].id).toBe(ep1.id);
      expect(cont[0].progress.positionSec).toBe(42);

      // TMDB skips courses & radio completely
      expect(repo.getMetadataSummary().total).toBe(0);
      expect(repo.getCinemaTitlesForMetadata().length).toBe(0);
    } finally {
      repo.close();
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});
