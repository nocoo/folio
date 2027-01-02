# Retrospective

Accident narratives for this repo.

事故经过与根因只记在本文件；一次性事故到此为止。会复发的项目约束可往已有 `AGENTS.md` 追加一行；跨项目经验归全局规则，可确定性验证的预防措施落到测试或 hook。

## 2027-01-02 — `foliate-paginator` unitless `margin` collapsed EPUB viewport height

- **Incident**: In `v0.8.3`, setting `renderer.setAttribute('margin', '44')` without a `px` unit made `foliate-paginator`'s CSS Grid row track `minmax(var(--_margin), 1fr)` invalid at computed-value time, collapsing the reading iframe into the middle third of the screen.
- **Root cause**: `foliate-paginator` forwards `margin`, `gap`, `max-inline-size`, and `max-block-size` directly to CSS custom properties, so CSS length attributes require explicit units (`48px`), not bare numbers.
- **Prevention**: Pass `'48px'` and assert both `margin` unit suffix and rendered iframe height ratio (`>= 70%` of host height) in `scripts/browser-check.mjs`.

## 2027-01-02 — Books grid pagination flicker & GPU coil whine regression

- **Incident**: Books grid pagination caused visible flickering and GPU coil whine, repeating the earlier gallery grid regression (`94c988e` / `9e8dd0e`).
- **Root cause**: Five factors compounded on page turns: (1) per-card `backdrop-filter: blur(6px)` reintroduced on `.book-format-pill`/`.book-vols-pill` (and `.cinema-poster-spec-chip`, `.media-item-play-overlay`, plus `filter: blur(22px)` on `.cinema-poster-halo`); (2) embedded EPUB covers streamed raw full-resolution files instead of downscaled `w=560` thumbnails; (3) `BookCover` mounted raw `<img>` without `IntersectionObserver` viewport gating or LRU loaded cache; (4) `BooksView` re-fetched `booksStats` on every page turn while `[data-refreshing='true']` flashed opacity immediately; (5) bottom pagination used `scrollTo({ behavior: 'smooth' })`, sweeping the viewport across all 100 newly mounted cards.
- **Prevention**: Remove per-card `backdrop-filter`/`filter: blur`, gate `BookCover` with `IntersectionObserver` + LRU cache + `w=560` thumbnails, separate stats fetch from pagination, delay `[data-refreshing='true']` dim-out by 140ms, use instant scroll-to-top on page turns, and assert zero blurred pills + `w=560` cover thumbnails in `scripts/browser-check.mjs`.
